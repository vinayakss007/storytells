import { getDb, nowIso } from '@/lib/db/index';
import { getProject, setProjectStatus } from '@/lib/db/projects';
import type { ProjectStatus } from '@/lib/types';
import { getFirstStaleChapter, listChapters, listCompletedChapters, getNextIncompleteChapter } from '@/lib/db/chapters';
import { getJob, getNextRunningJob, updateJob } from '@/lib/db/jobs';
import { runChapterPipeline } from '@/lib/pipeline/write';
import { allChaptersCompleted, replayMemoryRange } from '@/lib/pipeline/memory';
import type { Job } from '@/lib/types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round(Math.min(100, Math.max(0, (done / total) * 100)) * 10) / 10;
}

/** Let the HTTP response and UI controls run between chapters instead of starving the event loop. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * In-process background job runner. Jobs are persisted in SQLite, so the queue
 * survives hot reloads (this instance lives on globalThis) and paused jobs can
 * be resumed after a server restart.
 */
export class JobRunner {
  private activeProjects = new Set<string>();
  private controllers = new Map<string, AbortController>();

  /** True while a job for this project is executing (including during stop/abort cleanup). */
  isActive(projectId: string): boolean {
    return this.activeProjects.has(projectId);
  }

  /** Abort the in-flight model call for a job (used by Stop). */
  abortJob(jobId: string): void {
    this.controllers.get(jobId)?.abort();
  }

  schedule(projectId: string): void {
    if (this.activeProjects.has(projectId)) return;
    this.activeProjects.add(projectId);
    void this.drain(projectId).catch((error) => {
      console.error('[jobs] runner crashed:', error);
    });
  }

  private async drain(projectId: string): Promise<void> {
    try {
      // Return control to the caller first so the API response is sent before work starts.
      await yieldToEventLoop();
      // Only one job per project can be active (enforced by a unique partial index).
      // Paused or stopped jobs are skipped; resuming sets them back to "running" and re-schedules.
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const job = getNextRunningJob(projectId);
        if (!job) break;
        await this.execute(job);
      }
    } finally {
      this.activeProjects.delete(projectId);
      // If a job was scheduled in the narrow window before deletion, pick it up.
      const pending = getNextRunningJob(projectId);
      if (pending) setTimeout(() => this.schedule(projectId), 0);
    }
  }

  private async execute(job: Job): Promise<void> {
    try {
      if (job.type === 'auto_write') {
        await this.executeAutoWrite(job);
      } else {
        await this.executeResync(job);
      }
    } catch (error) {
      const latest = getJob(job.id);
      const wasStopped = latest?.status === 'stopped' || (error as Error)?.name === 'AbortError';
      if (wasStopped) {
        // Stop was requested. The pipeline has already restored a consistent chapter state.
        if (latest && latest.status !== 'stopped' && latest.status !== 'failed') {
          updateJob(job.id, { status: 'stopped', finishedAt: nowIso() });
        }
        if (job.type === 'auto_write') {
          if (allChaptersCompleted(job.projectId)) setProjectStatus(job.projectId, 'completed');
          else setProjectStatus(job.projectId, 'paused');
        }
        return;
      }
      const message = errorMessage(error).slice(0, 2000);
      console.error(`[jobs] ${job.type} job ${job.id} failed:`, error);
      updateJob(job.id, { status: 'failed', error: message, finishedAt: nowIso() });
      if (job.type === 'auto_write') {
        // Keep the project resumable, and never mark a completed novel as paused.
        if (allChaptersCompleted(job.projectId)) setProjectStatus(job.projectId, 'completed');
        else setProjectStatus(job.projectId, 'paused');
      }
    }
  }

  private markAutoWriteComplete(job: Job): void {
    const chapters = listChapters(job.projectId);
    updateJob(job.id, {
      status: 'completed',
      progress: 100,
      currentChapter: chapters.length ? chapters[chapters.length - 1].chapterNumber : job.currentChapter,
      totalChapters: chapters.length || job.totalChapters,
      finishedAt: nowIso(),
      error: null,
    });
    setProjectStatus(job.projectId, 'completed');
  }

  private async executeAutoWrite(job: Job): Promise<void> {
    const projectId = job.projectId;
    const project = getProject(projectId);
    if (!project) throw new Error('Project not found.');

    const chapters = listChapters(projectId);
    const total = chapters.length || project.targetChapters;
    if (chapters.length === 0) throw new Error('This project has no planned chapters. Generate a blueprint first.');
    updateJob(job.id, { totalChapters: total });

    setProjectStatus(projectId, 'writing');
    const controller = new AbortController();
    this.controllers.set(job.id, controller);

    try {
      // eslint-disable-next-line no-constant-condition
      while (true) {
      const currentJob = getJob(job.id);
      if (!currentJob || currentJob.status !== 'running') {
        // A pause or stop was requested. If the last chapter finished in the meantime, close the job.
        if (allChaptersCompleted(projectId)) this.markAutoWriteComplete(job);
        break;
      }

      const next = getNextIncompleteChapter(projectId);
      if (!next) {
        this.markAutoWriteComplete(job);
        break;
      }

      const completedBefore = listCompletedChapters(projectId).length;
      setProjectStatus(projectId, 'writing');
      updateJob(job.id, {
        currentChapter: next.chapterNumber,
        totalChapters: total,
        progress: progressPercent(completedBefore, total),
      });

      await runChapterPipeline(projectId, next.chapterNumber, {
        mode: 'write',
        jobId: job.id,
        versionLabel: 'Auto-written draft',
        signal: controller.signal,
      });

      const completedAfter = listCompletedChapters(projectId).length;
      updateJob(job.id, {
        currentChapter: next.chapterNumber,
        progress: progressPercent(completedAfter, total),
      });

      if (allChaptersCompleted(projectId)) {
        this.markAutoWriteComplete(job);
        break;
      }

      // Pause, resume, and stop requests arrive between chapters.
      await yieldToEventLoop();
      }
    } finally {
      this.controllers.delete(job.id);
    }
  }

  private async executeResync(job: Job): Promise<void> {
    const projectId = job.projectId;
    const project = getProject(projectId);
    if (!project) throw new Error('Project not found.');

    const firstStale = getFirstStaleChapter(projectId);
    if (!firstStale) {
      // Nothing left to re-sync (for example after a resume finished the work).
      const status = allChaptersCompleted(projectId) ? 'completed' : project.status === 'paused' ? 'paused' : 'ready';
      updateJob(job.id, { status: 'completed', progress: 100, finishedAt: nowIso(), error: null });
      setProjectStatus(projectId, status);
      return;
    }

    const completedAll = listCompletedChapters(projectId);
    const last = completedAll[completedAll.length - 1];
    const rangeStart = firstStale.chapterNumber;
    const rangeEnd = last.chapterNumber;
    const totalInRange = completedAll.filter((c) => c.chapterNumber >= rangeStart && c.chapterNumber <= rangeEnd).length;
    updateJob(job.id, {
      currentChapter: rangeStart,
      totalChapters: totalInRange,
      progress: 0,
    });

    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    let result;
    try {
      result = await replayMemoryRange({
        projectId,
        fromChapter: rangeStart,
        toChapter: rangeEnd,
        rollbackToStart: true,
        jobId: job.id,
        signal: controller.signal,
        shouldContinue: () => {
          const latest = getJob(job.id);
          return Boolean(latest && latest.status === 'running');
        },
        onChapterDone: async (chapterNumber, done, total) => {
          updateJob(job.id, {
            currentChapter: chapterNumber,
            totalChapters: total,
            progress: progressPercent(done, total),
          });
          await yieldToEventLoop();
        },
      });
    } finally {
      this.controllers.delete(job.id);
    }

    const latest = getJob(job.id);
    if (!latest) return;
    if (result.stopped || latest.status !== 'running') {
      // Pause/stop was requested between chapters. Leave the job status as requested.
      return;
    }

    const remaining = listChapters(projectId).filter((c) => c.status === 'completed' && c.memoryStale);
    if (remaining.length > 0) {
      throw new Error(`Memory re-sync ended with ${remaining.length} chapter(s) still stale.`);
    }

    updateJob(job.id, { status: 'completed', progress: 100, finishedAt: nowIso(), error: null });
    const finalStatus: ProjectStatus = allChaptersCompleted(projectId)
      ? 'completed'
      : project.status === 'paused'
        ? 'paused'
        : 'ready';
    setProjectStatus(projectId, finalStatus);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __storyloomRunner: JobRunner | undefined;
}

export function getJobRunner(): JobRunner {
  if (!globalThis.__storyloomRunner) globalThis.__storyloomRunner = new JobRunner();
  return globalThis.__storyloomRunner;
}

export function scheduleProjectJobs(projectId: string): void {
  // Touch the DB first so schema migrations and restart recovery have run.
  getDb();
  getJobRunner().schedule(projectId);
}
