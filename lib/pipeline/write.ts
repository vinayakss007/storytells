import { getProject, setProjectStatus, type CreateProjectInput } from '@/lib/db/projects';
import {
  createChapterVersion,
  getChapterById,
  getChapterByNumber,
  getNextIncompleteChapter,
  listCompletedChapters,
  updateChapter,
  type ChapterPatch,
} from '@/lib/db/chapters';
import { appendJobEvent, recordUsage } from '@/lib/db/jobs';
import { callJSON, callText, type LLMUsage } from '@/lib/llm';
import { auditSchema, revisionSchema, type AuditParsed } from '@/lib/llm/schemas';
import { demoAudit, demoRevision, generateDemoChapter } from '@/lib/llm/demo';
import { INTERRUPTED_DRAFT_LABEL, normalizeChapterProse, wordCount as countWords } from '@/lib/utils';
import {
  auditSystemPrompt,
  auditUserPrompt,
  capMaxTokens,
  expansionSystemPrompt,
  expansionUserPrompt,
  maxTokensForChapter,
  modelForStage,
  revisionSystemPrompt,
  revisionUserPrompt,
  writingSystemPrompt,
  writingTemperature,
  writingUserPrompt,
} from './prompts';
import { buildChapterContext } from './context';
import { ensurePreviousWorkReady } from './preflight';
import { describeResearch, gatherChapterResearch, renderResearchNotes } from '@/lib/research/auto';
import {
  allChaptersCompleted,
  captureMemoryState,
  extractChapterMemory,
  finalizeChapterWithMemory,
  replayMemoryRange,
  restoreMemoryState,
  rollbackToBeforeChapter,
} from './memory';
import type {
  Chapter,
  ChapterContext,
  ContinuityIssue,
  ContinuityReport,
  MemoryState,
  Project,
  SSEEvent,
} from '@/lib/types';

export interface WritePipelineOptions {
  mode: 'write' | 'regenerate';
  instructions?: string;
  versionLabel?: string;
  jobId?: string | null;
  signal?: AbortSignal;
  onEvent?: (event: SSEEvent) => void;
}

export interface WritePipelineResult {
  chapter: Chapter;
  warning?: string;
}

interface AuditOutcome {
  passed: boolean;
  issues: ContinuityIssue[];
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function chapterBackupPatch(chapter: Chapter): ChapterPatch {
  return {
    title: chapter.title,
    povCharacterId: chapter.povCharacterId,
    beatSheet: chapter.beatSheet,
    content: chapter.content,
    wordCount: chapter.wordCount,
    summary150Words: chapter.summary150Words,
    timelineMarker: chapter.timelineMarker,
    status: chapter.status,
    continuityReport: chapter.continuityReport,
    auditPassed: chapter.auditPassed,
    contextSnapshot: chapter.contextSnapshot,
    memoryDiff: chapter.memoryDiff,
    memoryBefore: chapter.memoryBefore,
    memoryAfter: chapter.memoryAfter,
    memoryStale: chapter.memoryStale,
  };
}

async function performAudit(args: {
  project: Project;
  context: ChapterContext;
  prose: string;
  jobId?: string | null;
  signal?: AbortSignal;
}): Promise<AuditOutcome> {
  const { project, context, prose } = args;
  const model = modelForStage(project.modelConfig, 'audit');
  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId: project.id,
      jobId: args.jobId ?? null,
      chapterNumber: context.chapter.number,
      stage: 'audit',
      provider: project.modelConfig.provider,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
    });
  };

  const result = await callJSON({
    config: project.modelConfig,
    model,
    system: auditSystemPrompt(context.chapter.number),
    user: auditUserPrompt(context, prose),
    schema: auditSchema,
    temperature: 0.2,
    maxTokens: capMaxTokens(project.modelConfig, 4000),
    stage: 'audit',
    signal: args.signal,
    onUsage,
    demo: () =>
      demoAudit({
        content: prose,
        povCharacter: context.chapter.povCharacter,
        povMode: project.pov,
        targetWords: project.wordsPerChapter,
      }),
  });

  const parsed: AuditParsed = result.data;
  const critical = parsed.issues.filter((issue) => issue.severity === 'critical');
  return {
    passed: critical.length === 0,
    issues: parsed.issues.map((issue) => ({
      severity: issue.severity,
      category: issue.category,
      quote: issue.quote || '',
      explanation: issue.explanation,
      suggested_fix: issue.suggested_fix,
    })),
  };
}

async function performTargetedRewrite(args: {
  project: Project;
  context: ChapterContext;
  prose: string;
  criticalIssues: ContinuityIssue[];
  jobId?: string | null;
  signal?: AbortSignal;
}): Promise<string> {
  const { project, context, prose, criticalIssues } = args;
  const model = modelForStage(project.modelConfig, 'writing');
  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId: project.id,
      jobId: args.jobId ?? null,
      chapterNumber: context.chapter.number,
      stage: 'rewrite',
      provider: project.modelConfig.provider,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
    });
  };

  const result = await callJSON({
    config: project.modelConfig,
    model,
    system: revisionSystemPrompt(),
    user: revisionUserPrompt(context, prose, criticalIssues),
    schema: revisionSchema,
    temperature: 0.3,
    maxTokens: maxTokensForChapter(project),
    stage: 'rewrite',
    signal: args.signal,
    onUsage,
    demo: () => demoRevision({ content: prose, issues: criticalIssues }),
  });

  let revised = prose;
  for (const passage of result.data.revised_passages) {
    const quote = passage.quote;
    if (!quote || !revised.includes(quote)) continue;
    if (passage.replacement.trim() === quote.trim()) continue;
    revised = revised.replace(quote, passage.replacement);
  }
  return normalizeChapterProse(revised);
}

/**
 * Run Stages 2 → 3 → 4 for one chapter. Used by both the streaming API route
 * and the background auto-write job.
 */
export async function runChapterPipeline(
  projectId: string,
  chapterNumber: number,
  options: WritePipelineOptions,
): Promise<WritePipelineResult> {
  const emit = (event: SSEEvent) => {
    try {
      options.onEvent?.(event);
    } catch (error) {
      console.error('[pipeline] event listener failed:', error);
    }
  };

  const project = getProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = getChapterByNumber(projectId, chapterNumber);
  if (!chapter) throw new Error(`Chapter ${chapterNumber} not found.`);
  if (!chapter.beatSheet) throw new Error(`Chapter ${chapterNumber} has no beat sheet.`);

  const regenerate = options.mode === 'regenerate';
  if (regenerate) {
    if (chapter.status !== 'completed') {
      throw new Error('Only a completed chapter can be regenerated. Use Write Next Chapter for drafts.');
    }
  } else {
    if (project.status === 'draft' || project.status === 'planned') {
      throw new Error('Approve the blueprint before writing chapters.');
    }
    if (chapter.status === 'completed') {
      throw new Error(`Chapter ${chapterNumber} is already complete. Use Regenerate to create a new version.`);
    }
    const next = getNextIncompleteChapter(projectId);
    if (next && next.chapterNumber !== chapterNumber) {
      throw new Error(`Chapters must be written in order. The next chapter to write is Chapter ${next.chapterNumber}.`);
    }
  }

  // Check previous chapters before calling a model. Auto-write repairs stale
  // memory inside the background job; interactive writes require it to be clean.
  await ensurePreviousWorkReady(projectId, chapterNumber, { repair: false, jobId: options.jobId ?? null, signal: options.signal });

  const priorStatus = project.status;
  const jobId = options.jobId ?? null;
  const manual = !jobId;

  // ---- Regeneration: back up the old chapter and old chain state, then roll back memory. ----
  let backup: Chapter | null = null;
  let oldChainFinalState: MemoryState | null = null;
  let lastCompletedBefore = chapterNumber;
  if (regenerate) {
    backup = chapter;
    const completed = listCompletedChapters(projectId);
    const last = completed[completed.length - 1];
    lastCompletedBefore = last?.chapterNumber ?? chapterNumber;
    oldChainFinalState = last?.memoryAfter ?? null;
    rollbackToBeforeChapter(projectId, chapterNumber);
  }

  const initialState = captureMemoryState(projectId);
  if (manual) setProjectStatus(projectId, 'writing');

  let finalized = false;
  let finalChapter: Chapter | null = null;
  let memoryExtractionFailed = false;
  let warning: string | undefined;

  try {
    // ---- Stage 2: deterministic context injection ----
    emit({ type: 'status', stage: 'context', message: `Assembling memory for Chapter ${chapterNumber}…`, chapter: chapterNumber });
    const context = buildChapterContext(projectId, chapterNumber, { instructions: options.instructions });
    emit({ type: 'context', context });

    updateChapter(chapter.id, {
      status: 'writing',
      content: '',
      wordCount: 0,
      summary150Words: null,
      timelineMarker: context.chapter.beatSheet?.timeline_marker || null,
      continuityReport: null,
      auditPassed: null,
      contextSnapshot: context,
      memoryDiff: null,
      memoryBefore: initialState,
      memoryAfter: null,
      memoryStale: false,
    });

    // ---- Stage 2: optional web research for real-world accuracy ----
    // Best-effort: a search failure never blocks the chapter.
    const researchNotes = await gatherChapterResearch({
      project,
      context,
      chapterNumber,
      jobId,
      signal: options.signal,
    });
    const researchText = renderResearchNotes(researchNotes);
    if (researchNotes.length > 0) {
      const message = describeResearch(researchNotes);
      emit({ type: 'status', stage: 'context', message, chapter: chapterNumber });
      if (jobId) appendJobEvent(jobId, projectId, 'research', message);
    }

    // ---- Stage 2: streaming prose generation ----
    emit({
      type: 'status',
      stage: 'writing',
      message: `Writing Chapter ${chapterNumber} — “${chapter.beatSheet.title}”…`,
      chapter: chapterNumber,
    });
    const writingModel = modelForStage(project.modelConfig, 'writing');
    const onWritingUsage = (usage: LLMUsage) => {
      recordUsage({
        projectId,
        jobId,
        chapterNumber,
        stage: 'writing',
        provider: project.modelConfig.provider,
        model: writingModel,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: usage.costUsd,
      });
    };

    const streamToClient = Boolean(options.onEvent);
    // Persist streamed prose periodically so closing the tab mid-write does not lose it.
    // The interrupted-draft recovery below turns this into a restorable version.
    let streamedText = '';
    let lastCheckpointAt = 0;
    const checkpointStream = (text: string) => {
      streamedText += text;
      const now = Date.now();
      if (now - lastCheckpointAt < 2_000) return;
      lastCheckpointAt = now;
      try {
        updateChapter(chapter.id, { content: streamedText, wordCount: countWords(streamedText) });
      } catch (error) {
        console.error('[pipeline] stream checkpoint failed:', error);
      }
    };
    const writingResult = await callText({
      config: project.modelConfig,
      model: writingModel,
      system: writingSystemPrompt(project, chapterNumber),
      user: writingUserPrompt(context, researchText),
      temperature: writingTemperature(project.modelConfig),
      maxTokens: maxTokensForChapter(project),
      stage: 'writing',
      stream: streamToClient,
      onToken: streamToClient
        ? (text) => {
            checkpointStream(text);
            emit({ type: 'token', text });
          }
        : undefined,
      signal: options.signal,
      onUsage: onWritingUsage,
      demo: () => generateDemoChapter(context),
    });

    let currentProse = normalizeChapterProse(writingResult.text);
    if (!currentProse) throw new Error('The model returned an empty chapter. Nothing was saved.');
    let currentWords = countWords(currentProse);
    const initialProse = currentProse;

    // ---- Stage 2b: automatic length top-up (live providers only) ----
    // Models sometimes return a complete chapter that is under the planned word count.
    // Expand it automatically so one-prompt runs reach the target without user action.
    // The offline Demo writer is exempt because its prose is intentionally short.
    const targetWords = project.wordsPerChapter;
    // Only pay for a full-chapter expansion pass when the draft is clearly short.
    // A pass re-sends the whole chapter, so small shortfalls are not worth it.
    const expansionThreshold = Math.max(50, Math.round(targetWords * 0.15));
    if (project.modelConfig.provider !== 'demo' && targetWords - currentWords >= expansionThreshold) {
      const onExpandUsage = (usage: LLMUsage) => {
        recordUsage({
          projectId,
          jobId,
          chapterNumber,
          stage: 'expand',
          provider: project.modelConfig.provider,
          model: writingModel,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costUsd: usage.costUsd,
        });
      };
      for (let pass = 1; pass <= 2; pass++) {
        if (targetWords - currentWords < expansionThreshold) break;
        emit({
          type: 'status',
          stage: 'writing',
          message: `Chapter ${chapterNumber} is ${currentWords} words. Expanding toward the ${targetWords}-word target (pass ${pass} of 2)…`,
          chapter: chapterNumber,
        });
        try {
          const expandedResult = await callText({
            config: project.modelConfig,
            model: writingModel,
            system: expansionSystemPrompt(project, chapterNumber),
            user: expansionUserPrompt(context, currentProse, currentWords, researchText),
            temperature: writingTemperature(project.modelConfig),
            maxTokens: maxTokensForChapter(project),
            stage: 'expand',
            signal: options.signal,
            onUsage: onExpandUsage,
            demo: () => currentProse,
          });
          const expandedProse = normalizeChapterProse(expandedResult.text);
          const expandedWords = countWords(expandedProse);
          if (!expandedProse || expandedWords <= currentWords) break;
          currentProse = expandedProse;
          currentWords = expandedWords;
          updateChapter(chapter.id, { content: currentProse, wordCount: currentWords });
        } catch (error) {
          if ((error as Error)?.name === 'AbortError' || options.signal?.aborted) throw error;
          warning = [
            warning,
            `Chapter ${chapterNumber} length expansion failed: ${errorMessage(error)}. The draft was kept at ${currentWords} words.`,
          ]
            .filter(Boolean)
            .join(' ');
          break;
        }
      }
    }

    updateChapter(chapter.id, { content: currentProse, wordCount: currentWords, status: 'auditing' });
    emit({ type: 'draft', content: currentProse, wordCount: currentWords });

    // ---- Stage 3: continuity audit + targeted auto-fix ----
    let rewriteAttempts = 0;
    let auditPasses = 0;
    let initialPassed = false;
    let lastAudit: AuditOutcome | null = null;
    let auditError: string | null = null;
    let rewriteFailed: string | null = null;

    for (let pass = 0; pass < 2; pass++) {
      auditPasses += 1;
      emit({
        type: 'status',
        stage: 'auditing',
        message: pass === 0 ? 'Running continuity audit…' : 'Re-auditing after automatic fixes…',
        chapter: chapterNumber,
      });
      let audit: AuditOutcome;
      try {
        audit = await performAudit({ project, context, prose: currentProse, jobId, signal: options.signal });
      } catch (error) {
        if ((error as Error)?.name === 'AbortError' || options.signal?.aborted) throw error;
        // If the auditor cannot be reached, keep the drafted chapter and surface a warning.
        // The report must not claim the chapter passed: no audit verdict exists.
        auditError = errorMessage(error);
        warning = [warning, `Continuity audit could not complete: ${auditError}`].filter(Boolean).join(' ');
        lastAudit = { passed: false, issues: [] };
        if (pass === 0) initialPassed = false;
        break;
      }
      lastAudit = audit;
      if (pass === 0) initialPassed = audit.passed;

      const critical = audit.issues.filter((issue) => issue.severity === 'critical');
      if (critical.length === 0) break;
      if (pass === 1) break; // Only one automatic rewrite pass; remaining issues are reported.

      rewriteAttempts += 1;
      emit({
        type: 'status',
        stage: 'audit',
        message: `Found ${critical.length} critical continuity issue${critical.length === 1 ? '' : 's'}. Applying a targeted rewrite…`,
        chapter: chapterNumber,
      });
      try {
        const revised = await performTargetedRewrite({
          project,
          context,
          prose: currentProse,
          criticalIssues: critical,
          jobId,
          signal: options.signal,
        });
        if (!revised || revised.trim() === currentProse.trim()) {
          rewriteFailed = 'The auto-fix pass returned no applicable changes.';
          break;
        }
        currentProse = revised;
        currentWords = countWords(currentProse);
        updateChapter(chapter.id, { content: currentProse, wordCount: currentWords });
        emit({ type: 'rewrite', content: currentProse, wordCount: currentWords, attempts: rewriteAttempts });
      } catch (error) {
        if ((error as Error)?.name === 'AbortError' || options.signal?.aborted) throw error;
        rewriteFailed = `The auto-fix pass failed: ${errorMessage(error)}`;
        break;
      }
    }

    const issues = lastAudit?.issues || [];
    const criticalRemaining = issues.filter((issue) => issue.severity === 'critical').length;
    const report: ContinuityReport = {
      passed: !auditError && criticalRemaining === 0,
      issues,
      initial_passed: initialPassed,
      rewrite_attempts: rewriteAttempts,
      audit_passes: auditPasses,
      unresolved_critical: criticalRemaining,
      rewritten: currentProse !== initialProse,
      ...(auditError ? { audit_error: auditError } : {}),
    };
    if (rewriteFailed) {
      warning = [warning, rewriteFailed].filter(Boolean).join(' ');
      emit({ type: 'status', stage: 'audit-warning', message: rewriteFailed, chapter: chapterNumber });
    }
    if (criticalRemaining > 0 && !warning) {
      warning = `Chapter ${chapterNumber} was saved with ${criticalRemaining} unresolved critical continuity issue${criticalRemaining === 1 ? '' : 's'}. Review the audit report and consider regenerating.`;
    }

    updateChapter(chapter.id, {
      content: currentProse,
      wordCount: currentWords,
      continuityReport: report,
      auditPassed: report.passed,
      status: 'auditing',
    });
    emit({ type: 'audit', report });

    // ---- Stage 4: memory extraction + atomic commit ----
    emit({ type: 'status', stage: 'memory', message: 'Updating characters, plot threads, and story memory…', chapter: chapterNumber });
    let extraction;
    try {
      extraction = await extractChapterMemory({
        project,
        chapter: { ...chapter, content: currentProse, wordCount: currentWords },
        content: currentProse,
        jobId,
        signal: options.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError' || options.signal?.aborted) throw error;
      // Do not lose a finished chapter because the archivist call failed.
      // Mark its memory stale so the previous-work preflight repairs it before
      // the next chapter reads story memory.
      memoryExtractionFailed = true;
      warning = [warning, `Memory extraction failed: ${errorMessage(error)}`].filter(Boolean).join(' ');
      extraction = {
        chapter_summary: `Chapter ${chapterNumber}, "${chapter.beatSheet.title}", was written but its memory update did not complete. Re-sync memory to fix this.`,
        timeline_marker: context.chapter.beatSheet?.timeline_marker || chapter.timelineMarker || 'Unspecified',
        character_updates: [],
        new_lore: [],
        plot_threads_opened: [],
        plot_threads_resolved: [],
        guide_additions: [],
        next_chapter_seed: '',
      };
    }

    finalChapter = finalizeChapterWithMemory({
      projectId,
      chapterId: chapter.id,
      chapterNumber,
      extraction,
      patch: {
        content: currentProse,
        wordCount: currentWords,
        status: 'completed',
        continuityReport: report,
        auditPassed: report.passed,
        contextSnapshot: context,
      },
      versionLabel: options.versionLabel || (regenerate ? 'Regenerated' : 'Generated'),
      memoryStale: memoryExtractionFailed,
    });
    finalized = true;
    emit({ type: 'memory', diff: extraction, summary: finalChapter.summary150Words });
  } catch (error) {
    // ---- Recovery: never leave half-written chapters or rolled-back memory behind ----
    try {
      if (regenerate && backup) {
        updateChapter(backup.id, chapterBackupPatch(backup));
        if (oldChainFinalState) {
          restoreMemoryState(projectId, oldChainFinalState);
        } else {
          // Fallback: re-extract the old chapter chain from the backup prose.
          try {
            await replayMemoryRange({
              projectId,
              fromChapter: chapterNumber,
              toChapter: lastCompletedBefore,
              rollbackToStart: false,
              jobId,
            });
          } catch (replayError) {
            console.error('[pipeline] fallback memory replay after failure also failed:', replayError);
          }
        }
      } else {
        restoreMemoryState(projectId, initialState);
        // Keep the interrupted draft (Stop during audit/memory, tab closed mid-stream,
        // or a crash) as a restorable version instead of discarding the prose.
        const interrupted = getChapterById(chapter.id);
        if (interrupted?.content.trim()) {
          try {
            createChapterVersion(chapter.id, INTERRUPTED_DRAFT_LABEL, undefined, false);
          } catch (versionError) {
            console.error('[pipeline] could not preserve interrupted draft:', versionError);
          }
        }
        updateChapter(chapter.id, {
          status: 'planned',
          content: '',
          wordCount: 0,
          summary150Words: null,
          timelineMarker: null,
          continuityReport: null,
          auditPassed: null,
          contextSnapshot: null,
          memoryDiff: null,
          memoryBefore: null,
          memoryAfter: null,
          memoryStale: false,
        });
      }
    } catch (recoveryError) {
      console.error('[pipeline] recovery failed:', recoveryError);
    }
    if (manual) setProjectStatus(projectId, priorStatus);
    throw error instanceof Error ? error : new Error(String(error));
  }

  // ---- Optional downstream re-sync after regenerating an earlier chapter ----
  if (finalized && regenerate) {
    const completed = listCompletedChapters(projectId);
    const lastCompleted = completed[completed.length - 1]?.chapterNumber ?? chapterNumber;
    if (lastCompleted > chapterNumber) {
      const totalDownstream = lastCompleted - chapterNumber;
      emit({
        type: 'status',
        stage: 'resync',
        message: `Rolling memory forward through Chapters ${chapterNumber + 1}–${lastCompleted}…`,
        chapter: chapterNumber,
      });
      try {
        await replayMemoryRange({
          projectId,
          fromChapter: chapterNumber + 1,
          toChapter: lastCompleted,
          rollbackToStart: false,
          jobId,
          signal: options.signal,
          onChapterDone: (ch, completedCount, total) => {
            emit({ type: 'resync', chapter: ch, completed: completedCount, total });
          },
        });
      } catch (error) {
        warning = [
          warning,
          `Downstream memory re-sync stopped: ${errorMessage(error)}. Later chapters are marked for re-sync; use Re-sync memory to retry.`,
        ]
          .filter(Boolean)
          .join(' ');
        void totalDownstream;
      }
    }
  }

  if (finalChapter) {
    // ---- Project status bookkeeping ----
    if (regenerate) {
      if (manual) {
        const nextStatus = allChaptersCompleted(projectId)
          ? 'completed'
          : priorStatus === 'paused' || priorStatus === 'planned' || priorStatus === 'draft'
            ? 'ready'
            : priorStatus;
        setProjectStatus(projectId, nextStatus);
      }
    } else if (allChaptersCompleted(projectId)) {
      setProjectStatus(projectId, 'completed');
    } else if (manual) {
      setProjectStatus(projectId, 'ready');
    }
    emit({ type: 'done', chapterNumber, warning });
  }

  if (!finalChapter) throw new Error('The chapter pipeline ended without a finalized chapter.');
  return { chapter: finalChapter, warning };
}

/** Convenience helper used by the supporting-test/demo tooling. */
export function projectForDemo(input: CreateProjectInput): CreateProjectInput {
  return input;
}
