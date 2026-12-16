import { getProject, setProjectStatus } from '@/lib/db/projects';
import {
  getFirstStaleChapter,
  getNextIncompleteChapter,
  listChapters,
  listCompletedChapters,
} from '@/lib/db/chapters';
import { createJob, getActiveJob, getJob, hasActiveJob, updateJob } from '@/lib/db/jobs';
import { nowIso } from '@/lib/db/index';
import { ApiError } from '@/lib/api/helpers';
import { getJobRunner, scheduleProjectJobs } from './runner';
import { allChaptersCompleted } from '@/lib/pipeline/memory';
import type { Job } from '@/lib/types';

function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round(Math.min(100, Math.max(0, (done / total) * 100)) * 10) / 10;
}

function conflictFrom(error: unknown): never {
  const raw = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint failed/i.test(raw)) {
    throw new ApiError(409, 'Another job is already active for this project.');
  }
  throw error;
}

function assertNoActiveWork(projectId: string): void {
  if (hasActiveJob(projectId) || getJobRunner().isActive(projectId)) {
    throw new ApiError(
      409,
      'A job is already active or still finishing. Pause or stop it, wait a moment, then try again.',
    );
  }
}

export function startAutoWriteJob(projectId: string): Job {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  assertNoActiveWork(projectId);
  if (project.status === 'draft' || project.status === 'planned') {
    throw new ApiError(409, 'Approve the blueprint before starting auto-write.');
  }
  const chapters = listChapters(projectId);
  if (chapters.length === 0) throw new ApiError(409, 'This project has no planned chapters. Generate a blueprint first.');
  if (chapters.some((c) => !c.beatSheet)) throw new ApiError(409, 'Every chapter needs a beat sheet before auto-write.');
  if (allChaptersCompleted(projectId)) {
    throw new ApiError(409, 'Every planned chapter is already complete. Export the manuscript or regenerate a chapter instead.');
  }
  const next = getNextIncompleteChapter(projectId);
  if (!next) throw new ApiError(409, 'No chapters are left to write.');
  const completed = listCompletedChapters(projectId).length;
  const total = chapters.length;

  let job: Job;
  try {
    job = createJob({
      projectId,
      type: 'auto_write',
      status: 'running',
      currentChapter: next.chapterNumber,
      totalChapters: total,
      progress: progressPercent(completed, total),
    });
  } catch (error) {
    conflictFrom(error);
  }
  setProjectStatus(projectId, 'writing');
  scheduleProjectJobs(projectId);
  return job;
}

export function startResyncJob(projectId: string): Job | null {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  assertNoActiveWork(projectId);
  const first = getFirstStaleChapter(projectId);
  if (!first) return null;
  const completed = listCompletedChapters(projectId).filter((c) => c.chapterNumber >= first.chapterNumber);
  if (completed.length === 0) return null;

  let job: Job;
  try {
    job = createJob({
      projectId,
      type: 'resync',
      status: 'running',
      currentChapter: first.chapterNumber,
      totalChapters: completed.length,
      progress: 0,
    });
  } catch (error) {
    conflictFrom(error);
  }
  scheduleProjectJobs(projectId);
  return job;
}

export type JobAction = 'pause' | 'resume' | 'stop';

export function controlJob(projectId: string, action: JobAction): Job {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  const active = getActiveJob(projectId);
  if (!active) throw new ApiError(409, `There is no active job to ${action}.`);

  if (action === 'pause') {
    if (active.status === 'running') {
      updateJob(active.id, { status: 'paused' });
      if (active.type === 'auto_write' && !allChaptersCompleted(projectId)) {
        setProjectStatus(projectId, 'paused');
      }
    }
    return getJob(active.id)!;
  }

  if (action === 'resume') {
    if (active.status === 'paused') {
      if (active.type === 'auto_write' && (project.status === 'draft' || project.status === 'planned')) {
        throw new ApiError(409, 'Approve the blueprint before resuming auto-write.');
      }
      updateJob(active.id, { status: 'running' });
      if (active.type === 'auto_write') setProjectStatus(projectId, 'writing');
      scheduleProjectJobs(projectId);
    }
    return getJob(active.id)!;
  }

  // stop
  if (active.status === 'running' || active.status === 'paused') {
    updateJob(active.id, { status: 'stopped', finishedAt: nowIso() });
    // Abort an in-flight model call so the runner releases the project quickly.
    getJobRunner().abortJob(active.id);
    if (active.type === 'auto_write') {
      if (allChaptersCompleted(projectId)) setProjectStatus(projectId, 'completed');
      else setProjectStatus(projectId, 'paused');
    }
  }
  return getJob(active.id)!;
}
