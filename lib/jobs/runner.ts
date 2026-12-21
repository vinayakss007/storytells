import { randomUUID } from 'node:crypto';
import { getDb, nowIso, recoverProjectInterruptedChapters, WORKER_LEASE_MS } from '@/lib/db/index';
import { getProject, setProjectStatus } from '@/lib/db/projects';
import { getStoryBible } from '@/lib/db/story';
import type { ProjectStatus } from '@/lib/types';
import {
  getChapterByNumber,
  getFirstStaleChapter,
  getNextIncompleteChapter,
  listChapters,
  listCompletedChapters,
} from '@/lib/db/chapters';
import {
  appendJobEvent,
  claimJob,
  getJob,
  getNextRunningJob,
  heartbeatJob,
  pauseRunningJobsForWorker,
  transitionJob,
  updateJob,
  writeWorkerHeartbeat,
} from '@/lib/db/jobs';
import {
  acquireProjectLock,
  heartbeatProjectLock,
  ownsProjectLock,
  releaseProjectLock,
} from './project-lock';
import { runChapterPipeline } from '@/lib/pipeline/write';
import { ensurePreviousWorkReady } from '@/lib/pipeline/preflight';
import { allChaptersCompleted, replayMemoryRange, restoreMemoryState } from '@/lib/pipeline/memory';
import { approveBlueprint, generateBlueprint } from '@/lib/pipeline/blueprint';
import { LLMError } from '@/lib/llm';
import type { Job } from '@/lib/types';

const WORKER_TICK_MS = 5_000;
const AUTO_RETRY_COOLDOWN_MS = 30_000;
const MAX_AUTO_RETRIES = 5;

/**
 * The inline worker is enabled by default so `npm run dev` / `npm run start` works
 * on its own. For an always-on deployment run the web server with
 * STORYLOOM_INLINE_WORKER=0 and run the dedicated `npm run worker` process instead.
 * Build-time prerendering never starts a worker.
 */
function inlineWorkerEnabled(): boolean {
  if (process.env.NEXT_PHASE === 'phase-production-build') return false;
  return process.env.STORYLOOM_ROLE === 'worker' || process.env.STORYLOOM_INLINE_WORKER !== '0';
}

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

/** Retry delay that stops immediately when Stop aborts the job. */
function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * In-process background job runner. Jobs are persisted in SQLite, so the queue
 * survives hot reloads (this instance lives on globalThis) and paused jobs can
 * be resumed after a server restart.
 */
export class JobRunner {
  private activeProjects = new Set<string>();
  private controllers = new Map<string, AbortController>();
  /** Jobs whose project lock was stolen; their run must exit without touching job state. */
  private lostLocks = new Set<string>();
  private supervisorTimer: ReturnType<typeof setInterval> | null = null;
  private maintaining = false;
  private shuttingDown = false;
  private readonly enabled = inlineWorkerEnabled();
  private readonly workerId = `${process.pid}-${randomUUID().slice(0, 8)}`;
  private readonly startedAt = nowIso();

  /** True while a job for this project is executing (including during stop/abort cleanup). */
  isActive(projectId: string): boolean {
    return this.activeProjects.has(projectId);
  }

  /** Abort the in-flight model call for a job (used by Stop). */
  abortJob(jobId: string): void {
    this.controllers.get(jobId)?.abort();
  }

  /** Persist worker liveness so the Tasks page can tell whether the background worker is online. */
  private tick(): void {
    writeWorkerHeartbeat({
      workerId: this.workerId,
      pid: process.pid,
      startedAt: this.startedAt,
      activeProjects: this.activeProjects.size,
    });
    this.maintainJobs();
  }

  /**
   * Graceful shutdown: pause this worker's running jobs, clear their lease so another
   * or restarted worker resumes immediately, and abort in-flight model calls. The
   * pipeline rolls back its current chapter as it unwinds; the draft is preserved too.
   */
  shutdown(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    if (this.supervisorTimer) {
      clearInterval(this.supervisorTimer);
      this.supervisorTimer = null;
    }
    try {
      const projects = pauseRunningJobsForWorker(this.workerId);
      for (const projectId of projects) {
        if (!allChaptersCompleted(projectId)) setProjectStatus(projectId, 'paused');
      }
    } catch (error) {
      console.error('[jobs] graceful shutdown could not pause active jobs:', error);
    }
    for (const controller of this.controllers.values()) controller.abort();
  }

  private installShutdownHandlers(): void {
    if (globalThis.__storyloomShutdownHooked) return;
    globalThis.__storyloomShutdownHooked = true;
    const onSignal = () => this.shutdown();
    process.once('SIGTERM', onSignal);
    process.once('SIGINT', onSignal);
  }

  /** Start the supervisor loop once per server/worker process. */
  startSupervisor(): void {
    if (!this.enabled) {
      if (!this.shuttingDown && process.env.STORYLOOM_ROLE !== 'worker' && !globalThis.__storyloomInlineNoticeShown) {
        globalThis.__storyloomInlineNoticeShown = true;
        console.log('[jobs] inline worker disabled; run `npm run worker` to process jobs.');
      }
      return;
    }
    if (this.supervisorTimer) return;
    this.installShutdownHandlers();
    console.log(`[jobs] background supervisor started (worker ${this.workerId}, pid ${process.pid}).`);
    this.tick();
    this.supervisorTimer = setInterval(() => this.tick(), WORKER_TICK_MS);
    this.supervisorTimer.unref?.();
  }

  /**
   * The supervisor keeps background work moving with no user action:
   * - running jobs that lost their worker (for example after a hot reload) get a worker again;
   * - autopilot jobs paused by a server restart resume automatically;
   * - failed autopilot jobs are restarted a few times with a pause in between.
   * Explicit Pause and Stop set auto_resume = 0, so the supervisor never overrides the user.
   */
  private maintainJobs(): void {
    if (this.maintaining || !this.enabled || this.shuttingDown) return;
    this.maintaining = true;
    try {
      const db = getDb();

      const running = db
        .prepare(`SELECT id, project_id, worker_id, heartbeat_at FROM jobs WHERE status = 'running'`)
        .all() as unknown as Array<{ id: string; project_id: string; worker_id: string | null; heartbeat_at: string | null }>;
      const leaseCutoff = new Date(Date.now() - WORKER_LEASE_MS).toISOString();
      for (const row of running) {
        if (this.activeProjects.has(row.project_id)) continue;
        // Another live worker keeps its lease. Claiming happens in drain(), after
        // the project lock is held, so an interrupted chapter is never reset
        // while an interactive write is still running. Our own job is retried,
        // for example when it was waiting for an interactive write to finish.
        if (row.worker_id && row.worker_id !== this.workerId && row.heartbeat_at && row.heartbeat_at >= leaseCutoff) {
          continue;
        }
        this.schedule(row.project_id);
      }

      const paused = db
        .prepare(`SELECT id, project_id FROM jobs WHERE status = 'paused' AND auto_resume = 1`)
        .all() as unknown as Array<{ id: string; project_id: string }>;
      for (const row of paused) {
        if (this.activeProjects.has(row.project_id)) continue;
        // Nothing is executing a paused job, so drop any old lease and resume right away.
        // The conditional update cannot override a Pause/Stop that arrived meanwhile.
        const resumed = transitionJob(
          row.id,
          ['paused'],
          { status: 'running', workerId: null, heartbeatAt: null },
          { autoResume: true },
        );
        if (!resumed) continue;
        appendJobEvent(row.id, row.project_id, 'auto_resumed', 'Resumed automatically by the background supervisor after a server restart.');
        this.schedule(row.project_id);
      }

      const cutoff = new Date(Date.now() - AUTO_RETRY_COOLDOWN_MS).toISOString();
      // Only retry jobs that are still marked auto_resume = 1. Failed jobs retired
      // when a newer task starts must stay failed and never wake up again.
      const failed = db
        .prepare(
          `SELECT id, project_id, auto_retries FROM jobs
           WHERE status = 'failed' AND auto_resume = 1 AND updated_at <= ?`,
        )
        .all(cutoff) as unknown as Array<{ id: string; project_id: string; auto_retries: number }>;
      for (const row of failed) {
        if (Number(row.auto_retries) >= MAX_AUTO_RETRIES) {
          // Give up automatic retries; leave the failed job for the user.
          const retired = transitionJob(row.id, ['failed'], { autoResume: false }, { autoResume: true });
          if (retired) {
            appendJobEvent(
              row.id,
              row.project_id,
              'retry_exhausted',
              `Automatic retry limit reached (${MAX_AUTO_RETRIES}). The task is waiting for a manual restart.`,
            );
          }
          continue;
        }
        const active = db
          .prepare(`SELECT 1 AS found FROM jobs WHERE project_id = ? AND status IN ('pending', 'running', 'paused') LIMIT 1`)
          .get(row.project_id);
        if (active) continue;
        const nextAttempt = Number(row.auto_retries) + 1;
        // Conditional retry: two workers ticking together cannot both revive the job,
        // and a Stop that arrived meanwhile wins.
        const retried = transitionJob(
          row.id,
          ['failed'],
          {
            status: 'running',
            autoRetries: nextAttempt,
            error: null,
            finishedAt: null,
            phase: 'queued',
            // The failed execution ended, so the old heartbeat is not a live lease.
            workerId: null,
            heartbeatAt: null,
          },
          { autoResume: true },
        );
        if (!retried) continue;
        appendJobEvent(
          row.id,
          row.project_id,
          'retrying',
          `Automatic retry ${nextAttempt} of ${MAX_AUTO_RETRIES} started by the background supervisor.`,
        );
        this.schedule(row.project_id);
      }
    } catch (error) {
      console.error('[jobs] supervisor tick failed:', error);
    } finally {
      this.maintaining = false;
    }
  }

  schedule(projectId: string): void {
    if (!this.enabled || this.shuttingDown) return;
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
        if (this.shuttingDown) break;
        const job = getNextRunningJob(projectId);
        if (!job) break;
        // Claim atomically before executing so two processes can never write the same
        // project at once. If another live worker owns the lease, retry on a later tick.
        const previousWorker = job.workerId;
        if (!claimJob(job.id, this.workerId)) break;
        // The project lock also excludes interactive writes and blueprint generation.
        // When another pipeline owns it, leave the job running and retry on the next tick.
        const lockOwner = `job:${job.id}:${this.workerId}`;
        if (!acquireProjectLock(projectId, lockOwner, 'job')) break;
        try {
          if (previousWorker && previousWorker !== this.workerId) {
            // The previous worker vanished mid-chapter, and no interactive write holds
            // the project now. Preserve the draft and reset the chapter before resuming.
            recoverProjectInterruptedChapters(projectId);
            appendJobEvent(job.id, projectId, 'recovered', 'Background supervisor re-attached a worker to this running task.');
          }
          await this.execute(job, lockOwner);
        } finally {
          releaseProjectLock(projectId, lockOwner);
        }
      }
    } finally {
      this.activeProjects.delete(projectId);
      // A job created in the narrow window before deletion is picked up by the
      // supervisor tick, which also re-checks the cross-process lease.
    }
  }

  private async execute(job: Job, lockOwner: string): Promise<void> {
    const heartbeat = setInterval(() => {
      heartbeatJob(job.id, this.workerId);
      if (!heartbeatProjectLock(job.projectId, lockOwner)) {
        // Another process took over after this worker stalled. Abort and leave the
        // job state to the new owner instead of marking it stopped/failed.
        this.lostLocks.add(job.id);
        this.abortJob(job.id);
      }
    }, 10_000);
    heartbeat.unref?.();
    heartbeatJob(job.id, this.workerId);
    updateJob(job.id, { workerId: this.workerId, heartbeatAt: nowIso() });
    appendJobEvent(
      job.id,
      job.projectId,
      'started',
      `Background worker started ${job.type === 'auto_write' ? 'book creation' : 'memory re-sync'}.`,
    );
    try {
      if (job.type === 'auto_write') {
        await this.executeAutoWrite(job, lockOwner);
      } else {
        await this.executeResync(job, lockOwner);
      }
    } catch (error) {
      if (this.lostLocks.has(job.id)) {
        console.warn(`[jobs] worker lost the project lock for job ${job.id}; another worker owns it now.`);
        return;
      }
      const latest = getJob(job.id);
      if (latest?.status === 'paused') {
        // Graceful shutdown or Pause interrupted this step; leave it resumable.
        if (job.type === 'auto_write') {
          if (allChaptersCompleted(job.projectId)) this.markAutoWriteComplete(job);
          else setProjectStatus(job.projectId, 'paused');
        }
        return;
      }
      const wasStopped = latest?.status === 'stopped' || (error as Error)?.name === 'AbortError';
      if (wasStopped) {
        // Stop was requested. The pipeline has already restored a consistent chapter state.
        if (latest && latest.status !== 'stopped' && latest.status !== 'failed' && latest.status !== 'completed') {
          transitionJob(job.id, ['running'], { status: 'stopped', autoResume: false, finishedAt: nowIso(), phase: 'stopped' });
        }
        if (job.type === 'auto_write') {
          if (allChaptersCompleted(job.projectId)) setProjectStatus(job.projectId, 'completed');
          else setProjectStatus(job.projectId, 'paused');
        }
        return;
      }
      if (!latest || latest.status !== 'running') {
        // The job was completed, stopped, or taken over while this run unwound.
        return;
      }
      const message = errorMessage(error).slice(0, 2000);
      console.error(`[jobs] ${job.type} job ${job.id} failed:`, error);
      // Do not let the supervisor revive jobs that failed for a reason retrying
      // cannot fix (missing key, rejected model, reasoning-only output).
      const nonRetryable = error instanceof LLMError && !error.retryable;
      const failed = transitionJob(job.id, ['running'], {
        status: 'failed',
        error: message,
        finishedAt: nowIso(),
        phase: 'failed',
        ...(nonRetryable ? { autoResume: false } : {}),
      });
      if (!failed) return;
      appendJobEvent(
        job.id,
        job.projectId,
        'failed',
        `Task failed: ${message}${nonRetryable ? ' It will not be retried automatically; fix the model settings and restart it.' : ''}`,
      );
      if (job.type === 'auto_write') {
        // Keep the project resumable, and never mark a completed novel as paused.
        if (allChaptersCompleted(job.projectId)) setProjectStatus(job.projectId, 'completed');
        else setProjectStatus(job.projectId, 'paused');
      }
    } finally {
      clearInterval(heartbeat);
      this.lostLocks.delete(job.id);
    }
  }

  /**
   * Stop may be clicked in the web process while the dedicated worker is handling
   * the job. Poll the persisted status so an in-flight model call is aborted there too.
   */
  private watchForRemoteStop(jobId: string, controller: AbortController): ReturnType<typeof setInterval> {
    const timer = setInterval(() => {
      const latest = getJob(jobId);
      if (!latest || latest.status === 'stopped' || latest.status === 'failed') controller.abort();
    }, 5_000);
    timer.unref?.();
    return timer;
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
      autoResume: false,
      phase: 'completed',
    });
    appendJobEvent(
      job.id,
      job.projectId,
      'completed',
      `Book creation completed: all ${chapters.length} chapter${chapters.length === 1 ? '' : 's'} are written, audited, and saved.`,
    );
    setProjectStatus(job.projectId, 'completed');
  }

  private async executeAutoWrite(job: Job, lockOwner: string): Promise<void> {
    const projectId = job.projectId;
    const project = getProject(projectId);
    if (!project) throw new Error('Project not found.');
    if (getJob(job.id)?.status !== 'running') return;
    // Fencing: another process may have taken over after this worker stalled.
    if (!ownsProjectLock(projectId, lockOwner)) return;

    setProjectStatus(projectId, 'writing');
    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    const stopWatcher = this.watchForRemoteStop(job.id, controller);

    try {
      // ---- Planning phase: build and approve the blueprint in the background ----
      if (!this.hasCompleteBlueprint(projectId, project.targetChapters)) {
        updateJob(job.id, { currentChapter: 1, totalChapters: project.targetChapters, progress: 0, phase: 'planning' });
        appendJobEvent(
          job.id,
          projectId,
          'phase',
          `Stage 1: building the Story Bible, cast, plot threads, and ${project.targetChapters} chapter beats.`,
        );
        await this.planBlueprintWithRetries(job.id, projectId, controller.signal);
        appendJobEvent(job.id, projectId, 'blueprint', 'Blueprint ready and auto-approved for continuous writing.');
      }

      const afterPlan = getJob(job.id);
      if (!afterPlan || afterPlan.status !== 'running') {
        // Pause or Stop arrived during planning. Keep the saved blueprint (if any) and stop here.
        if (allChaptersCompleted(projectId)) this.markAutoWriteComplete(job);
        else setProjectStatus(projectId, 'paused');
        return;
      }

      const chapters = listChapters(projectId);
      const total = chapters.length || project.targetChapters;
      if (chapters.length === 0) throw new Error('This project has no planned chapters. Generate a blueprint first.');
      updateJob(job.id, { totalChapters: total, phase: 'writing' });

      // A complete blueprint draft (for example after a pause) is approved automatically by this job.
      const refreshed = getProject(projectId);
      if (refreshed && (refreshed.status === 'draft' || refreshed.status === 'planned')) {
        approveBlueprint(projectId);
      }

      // eslint-disable-next-line no-constant-condition
      while (true) {
        if (!ownsProjectLock(projectId, lockOwner)) return;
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

        // ---- Previous-work check: verify every earlier chapter and its memory ----
        const completedBefore = listCompletedChapters(projectId).length;
        updateJob(job.id, { phase: 'checking_previous' });
        if (next.chapterNumber > 1) {
          await ensurePreviousWorkReady(projectId, next.chapterNumber, {
            repair: true,
            jobId: job.id,
            signal: controller.signal,
            shouldContinue: () => getJob(job.id)?.status === 'running',
            onRepair: () => {
              updateJob(job.id, { phase: 'repairing_memory' });
            },
          });
          if (getJob(job.id)?.status !== 'running') {
            if (allChaptersCompleted(projectId)) this.markAutoWriteComplete(job);
            break;
          }
          const checkedCount = next.chapterNumber - 1;
          appendJobEvent(
            job.id,
            projectId,
            'preflight',
            `Previous work check passed for ${checkedCount === 1 ? 'Chapter 1' : `Chapters 1–${checkedCount}`}: all complete and story memory is current.`,
          );
        } else {
          appendJobEvent(
            job.id,
            projectId,
            'preflight',
            'Previous work check passed: this is Chapter 1, so there are no earlier chapters to verify.',
          );
        }

        setProjectStatus(projectId, 'writing');
        updateJob(job.id, {
          currentChapter: next.chapterNumber,
          totalChapters: total,
          progress: progressPercent(completedBefore, total),
          phase: 'writing_chapter',
        });
        appendJobEvent(
          job.id,
          projectId,
          'writing',
          `Writing Chapter ${next.chapterNumber} of ${total}: “${next.title}”.`,
        );

        await this.writeChapterWithRetries(job.id, projectId, next.chapterNumber, controller.signal);

        const completedAfter = listCompletedChapters(projectId).length;
        const chapter = getChapterByNumber(projectId, next.chapterNumber);
        const postWriteJob = getJob(job.id);
        updateJob(job.id, {
          currentChapter: next.chapterNumber,
          progress: progressPercent(completedAfter, total),
          // Pause/Stop may have arrived while the chapter was being written.
          // Keep the phase those controls set instead of flipping it back to "writing".
          ...(postWriteJob?.status === 'running' ? { phase: 'writing' } : {}),
        });
        appendJobEvent(
          job.id,
          projectId,
          'chapter_done',
          `Chapter ${next.chapterNumber} completed${chapter ? ` (${chapter.wordCount} words)` : ''}. ${completedAfter} of ${total} chapters done.`,
        );

        if (allChaptersCompleted(projectId)) {
          this.markAutoWriteComplete(job);
          break;
        }

        // Pause, resume, and stop requests arrive between chapters.
        await yieldToEventLoop();
      }
    } finally {
      clearInterval(stopWatcher);
      this.controllers.delete(job.id);
    }
  }

  private hasCompleteBlueprint(projectId: string, targetChapters: number): boolean {
    if (!getStoryBible(projectId)) return false;
    const chapters = listChapters(projectId);
    return chapters.length === targetChapters && chapters.every((chapter) => Boolean(chapter.beatSheet));
  }

  /** Build the blueprint and approve it, retrying transient failures while the job stays running. */
  private async planBlueprintWithRetries(jobId: string, projectId: string, signal: AbortSignal): Promise<void> {
    const maxAttempts = 3;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const latest = getJob(jobId);
      if (!latest || latest.status !== 'running') return;
      try {
        await generateBlueprint(projectId, { signal, jobId });
        const afterGenerate = getJob(jobId);
        if (!afterGenerate || afterGenerate.status !== 'running' || signal.aborted) return;
        approveBlueprint(projectId);
        return;
      } catch (error) {
        if ((error as Error)?.name === 'AbortError' || signal.aborted) throw error;
        // A configuration/model error (for example a model that only reasons)
        // will not fix itself on retry; fail fast instead of burning more tokens.
        if (error instanceof LLMError && !error.retryable) throw error;
        lastError = error;
        const jobNow = getJob(jobId);
        console.error(`[jobs] blueprint job ${jobId} attempt ${attempt}/${maxAttempts} failed:`, error);
        appendJobEvent(
          jobId,
          projectId,
          'retry',
          `Blueprint attempt ${attempt}/${maxAttempts} failed: ${errorMessage(error).slice(0, 300)}`,
        );
        if (!jobNow || jobNow.status !== 'running') return;
        if (attempt >= maxAttempts) break;
        await waitForRetry(4000 * attempt, signal);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /**
   * Write one chapter and retry transient failures (provider errors, malformed output,
   * network drops) up to 3 attempts with a short pause. This keeps an auto-write run
   * moving without user action; Pause and Stop take effect between attempts.
   */
  private async writeChapterWithRetries(
    jobId: string,
    projectId: string,
    chapterNumber: number,
    signal: AbortSignal,
  ): Promise<void> {
    const maxAttempts = 3;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const latest = getJob(jobId);
      if (!latest || latest.status !== 'running') return;
      try {
        await runChapterPipeline(projectId, chapterNumber, {
          mode: 'write',
          jobId,
          versionLabel: 'Auto-written draft',
          signal,
        });
        return;
      } catch (error) {
        if ((error as Error)?.name === 'AbortError' || signal.aborted) throw error;
        // Non-retryable LLM errors (bad model config, reasoning-only output)
        // repeat on every attempt; let the job fail and report the reason.
        if (error instanceof LLMError && !error.retryable) throw error;
        lastError = error;
        const jobNow = getJob(jobId);
        console.error(
          `[jobs] auto_write job ${jobId} chapter ${chapterNumber} attempt ${attempt}/${maxAttempts} failed:`,
          error,
        );
        appendJobEvent(
          jobId,
          projectId,
          'retry',
          `Chapter ${chapterNumber} attempt ${attempt}/${maxAttempts} failed: ${errorMessage(error).slice(0, 300)}`,
        );
        if (!jobNow || jobNow.status !== 'running') return;
        if (attempt >= maxAttempts) break;
        await waitForRetry(4000 * attempt, signal);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async executeResync(job: Job, lockOwner: string): Promise<void> {
    const projectId = job.projectId;
    const project = getProject(projectId);
    if (!project) throw new Error('Project not found.');
    if (getJob(job.id)?.status !== 'running') return;
    // Fencing: another process may have taken over after this worker stalled.
    if (!ownsProjectLock(projectId, lockOwner)) return;

    const firstStale = getFirstStaleChapter(projectId);
    if (!firstStale) {
      // Nothing left to re-sync (for example after a resume finished the work).
      const status = allChaptersCompleted(projectId) ? 'completed' : project.status === 'paused' ? 'paused' : 'ready';
      updateJob(job.id, { status: 'completed', progress: 100, finishedAt: nowIso(), error: null, autoResume: false, phase: 'completed' });
      appendJobEvent(job.id, projectId, 'completed', 'Memory re-sync found nothing left to process.');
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
      phase: 'resyncing',
    });
    appendJobEvent(
      job.id,
      projectId,
      'phase',
      `Re-extracting story memory for Chapters ${rangeStart}–${rangeEnd}.`,
    );

    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    const stopWatcher = this.watchForRemoteStop(job.id, controller);

    // Prefer the snapshot captured before the first stale chapter. Older or
    // migrated data without one falls back to the previous chapter's saved state.
    const startChapter = getChapterByNumber(projectId, rangeStart);
    const previousChapter = rangeStart > 1 ? getChapterByNumber(projectId, rangeStart - 1) : null;
    const rollbackToStart = Boolean(startChapter?.memoryBefore);
    if (!rollbackToStart && previousChapter?.memoryAfter) {
      restoreMemoryState(projectId, previousChapter.memoryAfter);
    } else if (!rollbackToStart) {
      console.warn(
        `[jobs] resync job ${job.id} starts at Chapter ${rangeStart} without a rollback snapshot.`,
      );
    }

    let result;
    try {
      result = await replayMemoryRange({
        projectId,
        fromChapter: rangeStart,
        toChapter: rangeEnd,
        rollbackToStart,
        jobId: job.id,
        signal: controller.signal,
        shouldContinue: () => {
          const latest = getJob(job.id);
          return Boolean(latest && latest.status === 'running') && ownsProjectLock(projectId, lockOwner);
        },
        onChapterDone: async (chapterNumber, done, total) => {
          updateJob(job.id, {
            currentChapter: chapterNumber,
            totalChapters: total,
            progress: progressPercent(done, total),
          });
          appendJobEvent(
            job.id,
            projectId,
            'memory_resynced',
            `Memory re-extracted for Chapter ${chapterNumber} (${done}/${total}).`,
          );
          await yieldToEventLoop();
        },
      });
    } finally {
      clearInterval(stopWatcher);
      this.controllers.delete(job.id);
    }

    const latest = getJob(job.id);
    if (!latest) return;
    if (result.stopped || latest.status !== 'running') {
      // Pause/stop was requested between chapters. Leave the job status as requested.
      return;
    }
    if (!ownsProjectLock(projectId, lockOwner)) return;

    const remaining = listChapters(projectId).filter((c) => c.status === 'completed' && c.memoryStale);
    if (remaining.length > 0) {
      throw new Error(`Memory re-sync ended with ${remaining.length} chapter(s) still stale.`);
    }

    updateJob(job.id, { status: 'completed', progress: 100, finishedAt: nowIso(), error: null, autoResume: false, phase: 'completed' });
    appendJobEvent(job.id, projectId, 'completed', 'Memory re-sync completed.');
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
  // eslint-disable-next-line no-var
  var __storyloomShutdownHooked: boolean | undefined;
  // eslint-disable-next-line no-var
  var __storyloomInlineNoticeShown: boolean | undefined;
}

export function getJobRunner(): JobRunner {
  if (!globalThis.__storyloomRunner) {
    globalThis.__storyloomRunner = new JobRunner();
    globalThis.__storyloomRunner.startSupervisor();
  }
  return globalThis.__storyloomRunner;
}

/** Called from instrumentation.ts when a server instance starts. */
export function startJobSupervisor(): void {
  getJobRunner().startSupervisor();
}

export function scheduleProjectJobs(projectId: string): void {
  // Touch the DB first so schema migrations and restart recovery have run.
  getDb();
  getJobRunner().schedule(projectId);
}
