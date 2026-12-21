import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { jobActionSchema } from '@/lib/api/validation';
import { demoteOrphanedRunningJobs, getActiveJob, getLatestJob, getProjectUsage } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { controlJob } from '@/lib/jobs/service';
import { getCurrentActor } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    // With no live worker, running jobs are orphans: show them as paused/resumable.
    demoteOrphanedRunningJobs();
    const activeJob = getActiveJob(id);
    const latestJob = activeJob ?? getLatestJob(id);
    return jsonOk({
      job: latestJob,
      activeJob,
      usage: getProjectUsage(id),
      runnerActive: getJobRunner().isActive(id),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    const body = await readJson(request);
    const parsed = jobActionSchema.parse(body);
    const actor = await getCurrentActor();
    const job = controlJob(id, parsed.action, actor);
    if (!job) throw new ApiError(500, 'The job could not be updated.');
    return jsonOk({ job, activeJob: getActiveJob(id) });
  } catch (error) {
    return handleRouteError(error);
  }
}
