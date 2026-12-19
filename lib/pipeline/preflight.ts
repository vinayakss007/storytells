import { getChapterByNumber, listChapters, listCompletedChapters } from '@/lib/db/chapters';
import { appendJobEvent } from '@/lib/db/jobs';
import { replayMemoryRange, restoreMemoryState } from './memory';

export type PreviousWorkIssueKind =
  | 'missing'
  | 'incomplete'
  | 'missing_content'
  | 'missing_summary'
  | 'missing_memory'
  | 'stale_memory';

export interface PreviousWorkIssue {
  chapterNumber: number;
  kind: PreviousWorkIssueKind;
  message: string;
  repairable: boolean;
}

export interface PreviousWorkReport {
  chapterNumber: number;
  checkedChapters: number[];
  issues: PreviousWorkIssue[];
  repairable: boolean;
  ok: boolean;
}

export class PreviousWorkError extends Error {
  report: PreviousWorkReport;

  constructor(message: string, report: PreviousWorkReport) {
    super(message);
    this.name = 'PreviousWorkError';
    this.report = report;
  }
}

/** Inspect every chapter before `chapterNumber` without changing any state. */
export function inspectPreviousWork(projectId: string, chapterNumber: number): PreviousWorkReport {
  const issues: PreviousWorkIssue[] = [];
  const checked: number[] = [];
  if (chapterNumber <= 1) {
    return { chapterNumber, checkedChapters: [], issues: [], repairable: false, ok: true };
  }

  const byNumber = new Map(listChapters(projectId).map((chapter) => [chapter.chapterNumber, chapter]));
  for (let n = 1; n < chapterNumber; n++) {
    checked.push(n);
    const chapter = byNumber.get(n);
    if (!chapter) {
      issues.push({
        chapterNumber: n,
        kind: 'missing',
        message: `Chapter ${n} is missing from the blueprint.`,
        repairable: false,
      });
      continue;
    }
    if (chapter.status !== 'completed') {
      issues.push({
        chapterNumber: n,
        kind: 'incomplete',
        message: `Chapter ${n} is ${chapter.status}, not completed.`,
        repairable: false,
      });
      continue;
    }
    if (!chapter.content.trim() || chapter.wordCount <= 0) {
      issues.push({
        chapterNumber: n,
        kind: 'missing_content',
        message: `Chapter ${n} has no saved prose.`,
        repairable: false,
      });
      continue;
    }
    if (!chapter.summary150Words || !chapter.memoryAfter) {
      issues.push({
        chapterNumber: n,
        kind: 'missing_memory',
        message: `Chapter ${n} is missing its story-memory summary.`,
        repairable: true,
      });
      continue;
    }
    if (chapter.memoryStale) {
      issues.push({
        chapterNumber: n,
        kind: 'stale_memory',
        message: `Chapter ${n} was edited or restored and its story memory is stale.`,
        repairable: true,
      });
    }
  }

  const repairable = issues.length > 0 && issues.every((issue) => issue.repairable);
  return {
    chapterNumber,
    checkedChapters: checked,
    issues,
    repairable,
    ok: issues.length === 0,
  };
}

function summarizeIssues(report: PreviousWorkReport): string {
  const shown = report.issues.slice(0, 4).map((issue) => issue.message);
  const extra = report.issues.length > shown.length ? ` (+${report.issues.length - shown.length} more)` : '';
  return `${shown.join(' ')}${extra}`;
}

export interface EnsurePreviousWorkOptions {
  /** When true, automatically repair stale/missing memory before writing. */
  repair: boolean;
  jobId?: string | null;
  signal?: AbortSignal;
  shouldContinue?: () => boolean;
  /** Called once when a repair pass starts. */
  onRepair?: (fromChapter: number, toChapter: number, chapters: number[]) => void;
}

/**
 * Verify previously written chapters are complete and their story memory is
 * current. Auto-write calls this with `repair: true` before each chapter so a
 * resumed job never continues from stale or missing previous work.
 */
export async function ensurePreviousWorkReady(
  projectId: string,
  chapterNumber: number,
  options: EnsurePreviousWorkOptions,
): Promise<PreviousWorkReport> {
  let report = inspectPreviousWork(projectId, chapterNumber);
  if (report.ok) return report;

  const blocking = report.issues.filter((issue) => !issue.repairable);
  if (blocking.length > 0) {
    if (options.jobId) {
      appendJobEvent(
        options.jobId,
        projectId,
        'preflight',
        `Previous work check failed: ${summarizeIssues(report)}`,
      );
    }
    throw new PreviousWorkError(
      `Previous work check failed before Chapter ${chapterNumber}: ${summarizeIssues(report)}`,
      report,
    );
  }

  if (!options.repair) {
    const message = `Previous work check found incomplete or stale story memory before Chapter ${chapterNumber}: ${summarizeIssues(report)} Re-sync memory first.`;
    if (options.jobId) appendJobEvent(options.jobId, projectId, 'preflight', message);
    throw new PreviousWorkError(message, report);
  }

  const completedBefore = listCompletedChapters(projectId).filter((c) => c.chapterNumber < chapterNumber);
  if (completedBefore.length === 0) {
    throw new PreviousWorkError(`Previous work check failed before Chapter ${chapterNumber}.`, report);
  }
  const firstIssueChapter = Math.min(
    ...report.issues.filter((issue) => issue.repairable).map((issue) => issue.chapterNumber),
  );
  const lastCompleted = completedBefore[completedBefore.length - 1].chapterNumber;
  const repairChapters = report.issues
    .filter((issue) => issue.repairable)
    .map((issue) => issue.chapterNumber)
    .sort((a, b) => a - b);
  const message = `Previous work check needs to repair incomplete or stale story memory in Chapter${repairChapters.length === 1 ? '' : 's'} ${repairChapters.join(', ')}. Re-extracting memory before continuing.`;
  if (options.jobId) appendJobEvent(options.jobId, projectId, 'preflight', message);
  options.onRepair?.(firstIssueChapter, lastCompleted, repairChapters);

  const firstChapter = getChapterByNumber(projectId, firstIssueChapter);
  const previousChapter = firstIssueChapter > 1 ? getChapterByNumber(projectId, firstIssueChapter - 1) : null;
  let rollbackToStart = Boolean(firstChapter?.memoryBefore);

  if (!rollbackToStart && previousChapter?.memoryAfter) {
    // Rebuild the baseline from the last healthy chapter snapshot instead of
    // replaying on top of possibly stale mutable rows.
    restoreMemoryState(projectId, previousChapter.memoryAfter);
  } else if (!rollbackToStart) {
    console.warn(
      `[pipeline] previous work repair for project ${projectId} starts at Chapter ${firstIssueChapter} without a rollback snapshot.`,
    );
  }

  await replayMemoryRange({
    projectId,
    fromChapter: firstIssueChapter,
    toChapter: lastCompleted,
    rollbackToStart,
    jobId: options.jobId ?? null,
    signal: options.signal,
    shouldContinue: options.shouldContinue,
    onChapterDone: (ch, done, total) => {
      if (options.jobId) {
        appendJobEvent(
          options.jobId,
          projectId,
          'preflight',
          `Previous work check re-extracted memory for Chapter ${ch} (${done}/${total}).`,
        );
      }
    },
  });

  // Pause/stop arrived between repair chapters; the background loop checks the
  // job status immediately after this returns and exits without failing.
  if (options.shouldContinue && !options.shouldContinue()) {
    return inspectPreviousWork(projectId, chapterNumber);
  }

  report = inspectPreviousWork(projectId, chapterNumber);
  if (report.ok) {
    if (options.jobId) {
      appendJobEvent(
        options.jobId,
        projectId,
        'preflight',
        `Previous-work repair finished; ${chapterNumber === 2 ? 'Chapter 1 is' : `Chapters 1–${chapterNumber - 1} are`} complete and story memory is current.`,
      );
    }
    return report;
  }

  const messageAfter = `Previous work check is still incomplete before Chapter ${chapterNumber}: ${summarizeIssues(report)}`;
  if (options.jobId) appendJobEvent(options.jobId, projectId, 'preflight', messageAfter);
  throw new PreviousWorkError(messageAfter, report);
}
