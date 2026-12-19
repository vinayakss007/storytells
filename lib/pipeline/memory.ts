import { getDb, nowIso, transaction } from '@/lib/db/index';
import {
  getChapterByNumber,
  getChapterById,
  listChapters,
  listCompletedChapters,
  markChaptersStaleFrom,
  updateChapter,
  createChapterVersion,
  type ChapterPatch,
} from '@/lib/db/chapters';
import {
  findCharacterByName,
  getCharacter,
  insertLoreEntry,
  insertPlotThread,
  listCharacters,
  listLoreEntries,
  listPlotThreads,
  updateCharacter,
  updatePlotThread,
  getStoryBible,
  type CharacterPatch,
} from '@/lib/db/story';
import { getProject } from '@/lib/db/projects';
import { recordUsage } from '@/lib/db/jobs';
import { callJSON, type LLMUsage } from '@/lib/llm';
import { demoMemoryExtraction } from '@/lib/llm/demo';
import { memoryExtractionSchema } from '@/lib/llm/schemas';
import { memorySystemPrompt, memoryUserPrompt, modelForStage, capMaxTokens } from './prompts';
import { clampWords } from '@/lib/utils';
import type {
  Chapter,
  Character,
  CharacterSnapshot,
  LoreEntry,
  MemoryExtraction,
  MemoryState,
  PlotThread,
  Project,
} from '@/lib/types';

// ---------------------------------------------------------------------------
// Snapshots, rollback, and restore
// ---------------------------------------------------------------------------

export function captureMemoryState(projectId: string): MemoryState {
  const characters: CharacterSnapshot[] = listCharacters(projectId).map((c) => ({
    id: c.id,
    currentLocation: c.currentLocation,
    currentPhysicalState: c.currentPhysicalState,
    currentEmotionalState: c.currentEmotionalState,
    currentKnowledge: c.currentKnowledge,
    inventory: c.inventory,
    relationships: c.relationships,
    isAlive: c.isAlive,
  }));
  return {
    characters,
    plotThreads: listPlotThreads(projectId),
    loreEntries: listLoreEntries(projectId),
  };
}

/**
 * Replace all mutable story memory with a snapshot. Character rows not present
 * in the snapshot (for example, characters added manually later) are left as-is.
 */
export function restoreMemoryState(projectId: string, state: MemoryState): void {
  const db = getDb();
  const now = nowIso();
  transaction(db, () => {
    for (const c of state.characters || []) {
      db.prepare(
        `UPDATE characters SET current_location = ?, current_physical_state = ?, current_emotional_state = ?,
          current_knowledge = ?, inventory = ?, relationships = ?, is_alive = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
      ).run(
        c.currentLocation || '',
        c.currentPhysicalState || '',
        c.currentEmotionalState || '',
        JSON.stringify(c.currentKnowledge || []),
        JSON.stringify(c.inventory || []),
        JSON.stringify(c.relationships || []),
        c.isAlive ? 1 : 0,
        now,
        c.id,
        projectId,
      );
    }
    db.prepare('DELETE FROM plot_threads WHERE project_id = ?').run(projectId);
    for (const t of state.plotThreads || []) {
      db.prepare(
        `INSERT INTO plot_threads (id, project_id, title, description, introduced_in_chapter, target_resolution_chapter, resolved_in_chapter, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        t.id,
        projectId,
        t.title,
        t.description,
        t.introducedInChapter,
        t.targetResolutionChapter ?? null,
        t.resolvedInChapter ?? null,
        t.status,
        t.createdAt || now,
        t.updatedAt || now,
      );
    }
    db.prepare('DELETE FROM lore_entries WHERE project_id = ?').run(projectId);
    for (const l of state.loreEntries || []) {
      db.prepare(
        `INSERT INTO lore_entries (id, project_id, category, title, details, first_introduced_chapter, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        l.id,
        projectId,
        l.category,
        l.title,
        l.details,
        l.firstIntroducedChapter ?? null,
        l.createdAt || now,
        l.updatedAt || now,
      );
    }
  });
}

/** Restore the exact memory state that existed immediately before Chapter N was written. */
export function rollbackToBeforeChapter(projectId: string, chapterNumber: number): MemoryState {
  const chapter = getChapterByNumber(projectId, chapterNumber);
  if (!chapter) throw new Error(`Chapter ${chapterNumber} not found.`);
  if (!chapter.memoryBefore) {
    throw new Error(
      `Chapter ${chapterNumber} has no memory snapshot to roll back to. Re-generate the chapter from its beat sheet instead.`,
    );
  }
  restoreMemoryState(projectId, chapter.memoryBefore);
  return chapter.memoryBefore;
}

// ---------------------------------------------------------------------------
// Applying an extraction
// ---------------------------------------------------------------------------

export interface AppliedMemorySummary {
  charactersUpdated: number;
  loreAdded: number;
  threadsOpened: number;
  threadsEscalated: number;
  threadsResolved: number;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Apply character/thread/lore deltas. MUST be called inside an open transaction.
 */
function applyMemoryExtractionTx(
  projectId: string,
  chapterNumber: number,
  extraction: MemoryExtraction,
  targetChapters: number,
): AppliedMemorySummary {
  const summary: AppliedMemorySummary = {
    charactersUpdated: 0,
    loreAdded: 0,
    threadsOpened: 0,
    threadsEscalated: 0,
    threadsResolved: 0,
  };

  // 1. Character deltas.
  for (const update of extraction.character_updates || []) {
    let character: Character | null = null;
    if (update.character_id) {
      const byId = getCharacter(update.character_id);
      if (byId && byId.projectId === projectId) character = byId;
    }
    if (!character && update.name) character = findCharacterByName(projectId, update.name);
    if (!character) continue;

    const patch: CharacterPatch = {};
    if (update.location) patch.currentLocation = update.location.trim();
    if (update.physical_state) patch.currentPhysicalState = update.physical_state.trim();
    if (update.emotional_state) patch.currentEmotionalState = update.emotional_state.trim();

    if (update.inventory) {
      const removeSet = new Set((update.inventory.remove || []).map(normalizeText).filter(Boolean));
      const items = character.inventory.filter((item) => !removeSet.has(normalizeText(item)));
      const present = new Set(items.map(normalizeText));
      for (const add of update.inventory.add || []) {
        const clean = (add || '').trim();
        if (!clean) continue;
        if (!present.has(normalizeText(clean))) {
          items.push(clean);
          present.add(normalizeText(clean));
        }
      }
      patch.inventory = items;
    }

    if (update.relationships && update.relationships.length > 0) {
      const map = new Map<string, { name: string; relationship: string }>();
      for (const rel of character.relationships || []) {
        map.set(normalizeText(rel.name), rel);
      }
      for (const rel of update.relationships) {
        const cleanName = (rel.name || '').trim();
        const cleanRelationship = (rel.relationship || '').trim();
        if (!cleanName || !cleanRelationship) continue;
        map.set(normalizeText(cleanName), { name: cleanName, relationship: cleanRelationship });
      }
      patch.relationships = Array.from(map.values());
    }

    if (update.new_knowledge_gained && update.new_knowledge_gained.length > 0) {
      const knowledge = [...character.currentKnowledge];
      const seen = new Set(knowledge.map(normalizeText));
      for (const fact of update.new_knowledge_gained) {
        const clean = (fact || '').trim();
        if (!clean) continue;
        if (!seen.has(normalizeText(clean))) {
          knowledge.push(clean);
          seen.add(normalizeText(clean));
        }
      }
      patch.currentKnowledge = knowledge;
    }

    if (typeof update.is_alive === 'boolean') patch.isAlive = update.is_alive;

    if (Object.keys(patch).length > 0) {
      updateCharacter(character.id, patch);
      summary.charactersUpdated += 1;
    }
  }

  // 2. New lore.
  const loreKeys = new Set(listLoreEntries(projectId).map((l) => normalizeText(l.title)));
  for (const lore of extraction.new_lore || []) {
    const key = normalizeText(lore.title);
    if (!key || loreKeys.has(key)) continue;
    loreKeys.add(key);
    insertLoreEntry(projectId, {
      category: lore.category,
      title: lore.title,
      details: lore.details,
      firstIntroducedChapter: chapterNumber,
    });
    summary.loreAdded += 1;
  }

  // 3. Newly opened plot threads.
  const threadTitles = new Set(listPlotThreads(projectId).map((t) => normalizeText(t.title)));
  for (const opened of extraction.plot_threads_opened || []) {
    const key = normalizeText(opened.title);
    if (!key || threadTitles.has(key)) continue;
    threadTitles.add(key);
    let target = opened.target_resolution_chapter ?? null;
    if (target !== null && (target < chapterNumber || target > targetChapters)) target = null;
    insertPlotThread(projectId, {
      title: opened.title,
      description: opened.description,
      introducedInChapter: chapterNumber,
      targetResolutionChapter: target,
    });
    summary.threadsOpened += 1;
  }

  const allThreads = listPlotThreads(projectId);
  const findThread = (reference: string): PlotThread | null => {
    const ref = (reference || '').trim();
    if (!ref) return null;
    return (
      allThreads.find((t) => t.id === ref) ||
      allThreads.find((t) => normalizeText(t.title) === normalizeText(ref)) ||
      null
    );
  };

  // 4. Threads advanced by the chapter's beat sheet become "escalating".
  const chapter = getChapterByNumber(projectId, chapterNumber);
  const advancedRefs = chapter?.beatSheet?.plot_threads_advanced || [];
  const resolvedRefs = new Set(
    (extraction.plot_threads_resolved || []).map((ref) => {
      const t = findThread(ref);
      return t ? t.id : ref;
    }),
  );
  for (const ref of advancedRefs) {
    const thread = findThread(ref);
    if (!thread) continue;
    if (thread.status === 'resolved') continue;
    if (thread.introducedInChapter > chapterNumber) continue;
    if (resolvedRefs.has(thread.id)) continue;
    if (thread.status !== 'escalating') {
      updatePlotThread(thread.id, { status: 'escalating' });
      summary.threadsEscalated += 1;
    }
  }

  // 5. Resolved threads.
  for (const ref of extraction.plot_threads_resolved || []) {
    const thread = findThread(ref);
    if (!thread) continue;
    if (thread.status === 'resolved') continue;
    if (thread.introducedInChapter > chapterNumber) continue;
    updatePlotThread(thread.id, { status: 'resolved', resolvedInChapter: chapterNumber });
    summary.threadsResolved += 1;
  }

  return summary;
}

export function applyMemoryExtraction(
  projectId: string,
  chapterNumber: number,
  extraction: MemoryExtraction,
): AppliedMemorySummary {
  const project = getProject(projectId);
  if (!project) throw new Error('Project not found.');
  const db = getDb();
  return transaction(db, () => applyMemoryExtractionTx(projectId, chapterNumber, extraction, project.targetChapters));
}

/**
 * Atomically apply Stage 4 deltas, store the new chapter row, and archive a version.
 * The memory snapshot is captured inside the same transaction.
 */
export function finalizeChapterWithMemory(args: {
  projectId: string;
  chapterId: string;
  chapterNumber: number;
  extraction: MemoryExtraction;
  patch: ChapterPatch;
  versionLabel: string;
  /** True when Stage 4 failed and the chapter was saved with placeholder memory. */
  memoryStale?: boolean;
}): Chapter {
  const project = getProject(args.projectId);
  if (!project) throw new Error('Project not found.');
  const db = getDb();
  return transaction(db, () => {
    const before = captureMemoryState(args.projectId);
    applyMemoryExtractionTx(args.projectId, args.chapterNumber, args.extraction, project.targetChapters);
    const after = captureMemoryState(args.projectId);
    const summary = clampWords(args.extraction.chapter_summary, 150);
    updateChapter(args.chapterId, {
      ...args.patch,
      summary150Words: summary,
      timelineMarker: args.extraction.timeline_marker || args.patch.timelineMarker || null,
      memoryDiff: args.extraction,
      memoryBefore: before,
      memoryAfter: after,
      memoryStale: args.memoryStale === true,
    });
    createChapterVersion(args.chapterId, args.versionLabel);
    return getChapterById(args.chapterId)!;
  });
}

// ---------------------------------------------------------------------------
// Stage 4 — extraction call
// ---------------------------------------------------------------------------

export interface ExtractMemoryOptions {
  project: Project;
  chapter: Chapter;
  content?: string;
  jobId?: string | null;
  signal?: AbortSignal;
}

export async function extractChapterMemory(options: ExtractMemoryOptions): Promise<MemoryExtraction> {
  const { project, chapter } = options;
  const content = options.content ?? chapter.content;
  const characters = listCharacters(project.id);
  const openThreads = listPlotThreads(project.id).filter(
    (t) => t.status !== 'resolved' && t.introducedInChapter <= chapter.chapterNumber,
  );
  const loreTitles = listLoreEntries(project.id).map((l) => l.title);
  const bible = getStoryBible(project.id);
  const nextChapter = getChapterByNumber(project.id, chapter.chapterNumber + 1);
  const model = modelForStage(project.modelConfig, 'memory');

  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId: project.id,
      jobId: options.jobId ?? null,
      chapterNumber: chapter.chapterNumber,
      stage: 'memory',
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
    system: memorySystemPrompt(chapter.chapterNumber),
    user: memoryUserPrompt({
      chapterNumber: chapter.chapterNumber,
      project,
      chapterTitle: chapter.title,
      chapterText: content,
      characters: characters.map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        currentLocation: c.currentLocation,
        currentPhysicalState: c.currentPhysicalState,
        currentEmotionalState: c.currentEmotionalState,
        currentKnowledge: c.currentKnowledge,
        inventory: c.inventory,
        relationships: c.relationships,
        isAlive: c.isAlive,
      })),
      openThreads: openThreads.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        introducedInChapter: t.introducedInChapter,
        targetResolutionChapter: t.targetResolutionChapter,
        status: t.status,
      })),
      loreTitles,
      beatSheet: chapter.beatSheet,
      nextChapterBeatSheet: nextChapter?.beatSheet ?? null,
    }),
    schema: memoryExtractionSchema,
    temperature: 0.2,
    maxTokens: capMaxTokens(project.modelConfig, 6000),
    stage: 'memory',
    signal: options.signal,
    onUsage,
    demo: () =>
      demoMemoryExtraction({
        project: {
          title: project.title,
          genre: project.genre,
          subGenre: project.subGenre,
          tone: project.tone,
          pov: project.pov,
          tense: project.tense,
        },
        storyBible: { geographyAndLocations: bible?.geographyAndLocations || '' },
        beatSheet: chapter.beatSheet!,
        chapterNumber: chapter.chapterNumber,
        totalChapters: project.targetChapters,
        characters,
        threads: openThreads,
        loreTitles,
        content,
        nextBeatSheet: nextChapter?.beatSheet ?? null,
      }),
  });

  const extraction: MemoryExtraction = {
    ...result.data,
    chapter_summary: clampWords(result.data.chapter_summary, 150),
    timeline_marker:
      result.data.timeline_marker?.trim() ||
      chapter.timelineMarker ||
      chapter.beatSheet?.timeline_marker ||
      'Unspecified',
    character_updates: result.data.character_updates || [],
    new_lore: result.data.new_lore || [],
    plot_threads_opened: result.data.plot_threads_opened || [],
    plot_threads_resolved: result.data.plot_threads_resolved || [],
    guide_additions: (result.data.guide_additions || []).slice(0, 5),
    next_chapter_seed:
      chapter.chapterNumber >= project.targetChapters ? '' : result.data.next_chapter_seed?.trim() || '',
  };
  return extraction;
}

// ---------------------------------------------------------------------------
// Replay / re-sync
// ---------------------------------------------------------------------------

export interface ReplayMemoryOptions {
  projectId: string;
  fromChapter: number;
  toChapter: number;
  /** True for a resync job (state is rolled back first). False when memory for earlier chapters is already current. */
  rollbackToStart: boolean;
  jobId?: string | null;
  signal?: AbortSignal;
  onChapterDone?: (chapterNumber: number, completed: number, total: number) => void | Promise<void>;
  /** Checked before each chapter so a resync job can pause or stop between chapters. */
  shouldContinue?: () => boolean;
}

/**
 * Re-extract and apply memory for completed chapters in [fromChapter, toChapter].
 * Used after a chapter is regenerated or manually edited so downstream memory
 * (summaries, character states, threads, lore) matches the new prose.
 */
export async function replayMemoryRange(
  options: ReplayMemoryOptions,
): Promise<{ chapters: number; stopped?: boolean }> {
  const { projectId, fromChapter, toChapter } = options;
  const project = getProject(projectId);
  if (!project) throw new Error('Project not found.');
  if (fromChapter > toChapter) return { chapters: 0 };

  if (options.rollbackToStart) {
    rollbackToBeforeChapter(projectId, fromChapter);
  }

  const chapters = listCompletedChapters(projectId).filter(
    (c) => c.chapterNumber >= fromChapter && c.chapterNumber <= toChapter,
  );
  const total = chapters.length;
  if (total === 0) return { chapters: 0 };

  let done = 0;
  for (let index = 0; index < chapters.length; index++) {
    const original = chapters[index];
    // Let pause/stop requests and the UI poll run between chapters.
    if (index > 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (options.shouldContinue && !options.shouldContinue()) {
      // Paused/stopped between chapters. Anchor the next chapter to the newly replayed
      // state so a later resume rolls back to the right point.
      updateChapter(original.id, { memoryBefore: captureMemoryState(projectId) });
      markChaptersStaleFrom(projectId, original.chapterNumber);
      return { chapters: done, stopped: true };
    }
    const current = getChapterByNumber(projectId, original.chapterNumber);
    if (!current) continue;
    // Anchor the rollback point BEFORE extraction; a failed chapter can then be retried safely.
    const before = captureMemoryState(projectId);
    updateChapter(current.id, { memoryBefore: before });

    let extraction: MemoryExtraction;
    try {
      extraction = await extractChapterMemory({
        project,
        chapter: current,
        content: current.content,
        jobId: options.jobId,
        signal: options.signal,
      });
    } catch (error) {
      markChaptersStaleFrom(projectId, current.chapterNumber);
      throw error;
    }

    try {
      const db = getDb();
      transaction(db, () => {
        applyMemoryExtractionTx(projectId, current.chapterNumber, extraction, project.targetChapters);
        const after = captureMemoryState(projectId);
        updateChapter(current.id, {
          summary150Words: clampWords(extraction.chapter_summary, 150),
          timelineMarker: extraction.timeline_marker || current.timelineMarker,
          memoryDiff: extraction,
          memoryBefore: before,
          memoryAfter: after,
          memoryStale: false,
        });
      });
    } catch (error) {
      markChaptersStaleFrom(projectId, current.chapterNumber);
      throw error;
    }

    done += 1;
    if (options.onChapterDone) await options.onChapterDone(current.chapterNumber, done, total);
  }

  return { chapters: done };
}

/** First and last completed chapter numbers, or null when the novel has none. */
export function completedRange(projectId: string): { first: number; last: number; count: number } | null {
  const completed = listCompletedChapters(projectId);
  if (!completed.length) return null;
  return {
    first: completed[0].chapterNumber,
    last: completed[completed.length - 1].chapterNumber,
    count: completed.length,
  };
}

/** True when every planned chapter is completed. */
export function allChaptersCompleted(projectId: string): boolean {
  const chapters = listChapters(projectId);
  return chapters.length > 0 && chapters.every((c) => c.status === 'completed');
}
