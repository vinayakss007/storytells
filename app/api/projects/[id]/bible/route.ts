import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { storyBibleUpdateSchema } from '@/lib/api/validation';
import { getProject, touchProject } from '@/lib/db/projects';
import { getStoryBible, saveStoryBible } from '@/lib/db/story';
import { hasActiveJob } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { isProjectLocked } from '@/lib/jobs/project-lock';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    if (hasActiveJob(id) || getJobRunner().isActive(id) || isProjectLocked(id)) {
      throw new ApiError(409, 'Pause or stop the active work before editing the Story Bible.');
    }
    const body = await readJson(request);
    const parsed = storyBibleUpdateSchema.parse(body);
    if (!getStoryBible(id)) throw new ApiError(400, 'Generate the blueprint before editing the Story Bible.');
    const storyBible = saveStoryBible(id, parsed);
    touchProject(id);
    return jsonOk({ storyBible });
  } catch (error) {
    return handleRouteError(error);
  }
}
