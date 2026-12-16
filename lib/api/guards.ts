import { ApiError } from './helpers';
import { getProject } from '@/lib/db/projects';
import { hasActiveJob } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import type { Project } from '@/lib/types';

export function requireProject(projectId: string): Project {
  const project = getProject(projectId);
  if (!project) throw new ApiError(404, 'Project not found.');
  return project;
}

/** Story-state mutations are refused while auto-write or re-sync work is active or still unwinding. */
export function assertStoryEditable(projectId: string, what = 'editing the story'): void {
  if (hasActiveJob(projectId) || getJobRunner().isActive(projectId)) {
    throw new ApiError(
      409,
      `Pause or stop the active job (and wait for it to finish) before ${what}.`,
    );
  }
}
