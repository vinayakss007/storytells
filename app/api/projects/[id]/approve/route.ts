import { ApiError, handleRouteError, jsonOk } from '@/lib/api/helpers';
import { getProject } from '@/lib/db/projects';
import { getProjectOverview } from '@/lib/db/overview';
import { hasActiveJob } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { isProjectLocked } from '@/lib/jobs/project-lock';
import { approveBlueprint } from '@/lib/pipeline/blueprint';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    if (hasActiveJob(id) || getJobRunner().isActive(id) || isProjectLocked(id)) {
      throw new ApiError(409, 'Pause or stop the active work before approving the blueprint.');
    }
    approveBlueprint(id);
    return jsonOk(getProjectOverview(id));
  } catch (error) {
    return handleRouteError(error);
  }
}
