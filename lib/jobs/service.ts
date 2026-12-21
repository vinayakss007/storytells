import { getProject, setProjectStatus } from '@/lib/db/projects';
import {
  getFirstStaleChapter,
  getNextIncompleteChapter,
  listChapters,
  listCompletedChapters,
} from '@/lib/db/chapters';
import {
  appendJobEvent,
  createJob,
  getActiveJob,
  getJob,
  hasActiveJob,
  retireAutoResumeJobs,
  transitionJob,
} from '@/lib/db/jobs';
import { getStoryBible } from '@/lib/db/story';
import { nowIso } from '@/lib/db/index';
import { ApiError } from '@/lib/api/helpers';
import { getJobRunner, scheduleProjectJobs } from './runner';
import { isProjectLocked } from './project-lock';
import { allChaptersCompleted } from '@/lib/pipeline/memory';
import type { Job, JobSource } from '@/lib/types';

export interface TaskActor {
  userId: string | null;
  displayName: string;
}

const ACTOR_LABEL: Record<JobSource, string> = {
  quick_start: 'one-prompt quick start',
  workspace: 'workspace',
  resync: 'memory re-sync',
  system: 'background supervisor',
  retry: 'automatic retry',
};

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
  if (isProjectLocked(projectId)) {
    throw new ApiError(
      409,
      'A chapter write or blueprint generation is still in progress. Wait for it to finish, then try again.',
    );
  }
}

export function startAutoWriteJob(
  projectId: string,
  options: { actor?: TaskActor; source?: JobSource } = {},
): Job {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  assertNoActiveWork(projectId);
  const chapters = listChapters(projectId);
  const hasBlueprint =
    Boolean(getStoryBible(projectId)) &&
    chapters.length === project.targetChapters &&
    chapters.every((c) => Boolean(c.beatSheet));

  let nextChapterNumber = 1;
  let total = project.targetChapters;
  let completed = 0;

  if (hasBlueprint) {
    if (project.status === 'draft' || project.status === 'planned') {
      throw new ApiError(409, 'Approve the blueprint before starting auto-write.');
    }
    if (allChaptersCompleted(projectId)) {
      throw new ApiError(409, 'Every planned chapter is already complete. Export the manuscript or regenerate a chapter instead.');
    }
    const next = getNextIncompleteChapter(projectId);
    if (!next) throw new ApiError(409, 'No chapters are left to write.');
    nextChapterNumber = next.chapterNumber;
    total = chapters.length;
    completed = listCompletedChapters(projectId).length;
  }
  // Without a complete blueprint the background job plans first (Stage 1), then writes every chapter.

  const source: JobSource = options.source ?? 'workspace';
  const actor = options.actor ?? { userId: null, displayName: 'Guest' };

  let job: Job;
  try {
    retireAutoResumeJobs(projectId);
    job = createJob({
      projectId,
      type: 'auto_write',
      status: 'running',
      currentChapter: nextChapterNumber,
      totalChapters: total,
      progress: progressPercent(completed, total),
      requestedById: actor.userId,
      source,
      phase: 'queued',
    });
  } catch (error) {
    conflictFrom(error);
  }
  appendJobEvent(
    job.id,
    projectId,
    'created',
    `Task requested by ${actor.displayName} from ${ACTOR_LABEL[source]}.`,
  );
  setProjectStatus(projectId, 'writing');
  scheduleProjectJobs(projectId);
  return job;
}

export function startResyncJob(projectId: string, actor: TaskActor = { userId: null, displayName: 'Guest' }): Job | null {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  assertNoActiveWork(projectId);
  const first = getFirstStaleChapter(projectId);
  if (!first) return null;
  const completed = listCompletedChapters(projectId).filter((c) => c.chapterNumber >= first.chapterNumber);
  if (completed.length === 0) return null;

  let job: Job;
  try {
    retireAutoResumeJobs(projectId);
    job = createJob({
      projectId,
      type: 'resync',
      status: 'running',
      currentChapter: first.chapterNumber,
      totalChapters: completed.length,
      progress: 0,
      requestedById: actor.userId,
      source: 'resync',
      phase: 'queued',
    });
  } catch (error) {
    conflictFrom(error);
  }
  appendJobEvent(
    job.id,
    projectId,
    'created',
    `Memory re-sync requested by ${actor.displayName} from Chapter ${first.chapterNumber}.`,
  );
  scheduleProjectJobs(projectId);
  return job;
}

export type JobAction = 'pause' | 'resume' | 'stop';

export function controlJob(
  projectId: string,
  action: JobAction,
  actor: TaskActor = { userId: null, displayName: 'Guest' },
): Job {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  const active = getActiveJob(projectId);
  if (!active) throw new ApiError(409, `There is no active job to ${action}.`);

  if (action === 'pause') {
    // A user pause turns autopilot off so the supervisor does not resume it.
    // The conditional update cannot resurrect a job that just finished.
    const updated = transitionJob(active.id, ['running'], { status: 'paused', autoResume: false, phase: 'paused' });
    if (updated) {
      appendJobEvent(active.id, projectId, 'paused', `Paused by ${actor.displayName}.`);
      if (active.type === 'auto_write' && !allChaptersCompleted(projectId)) {
        setProjectStatus(projectId, 'paused');
      }
    }
    return getJob(active.id)!;
  }

  if (action === 'resume') {
    const updated = transitionJob(active.id, ['paused'], {
      status: 'running',
      autoResume: true,
      autoRetries: 0,
      phase: 'queued',
    });
    if (updated) {
      appendJobEvent(active.id, projectId, 'resumed', `Resumed by ${actor.displayName}.`);
      if (active.type === 'auto_write') setProjectStatus(projectId, 'writing');
      scheduleProjectJobs(projectId);
    }
    return getJob(active.id)!;
  }

  // stop
  const stopped = transitionJob(active.id, ['running', 'paused'], {
    status: 'stopped',
    autoResume: false,
    finishedAt: nowIso(),
    phase: 'stopped',
  });
  if (stopped) {
    appendJobEvent(active.id, projectId, 'stopped', `Stopped by ${actor.displayName}.`);
    // Abort an in-flight model call so the runner releases the project quickly.
    getJobRunner().abortJob(active.id);
    if (active.type === 'auto_write') {
      if (allChaptersCompleted(projectId)) setProjectStatus(projectId, 'completed');
      else setProjectStatus(projectId, 'paused');
    }
  }
  return getJob(active.id)!;
}
