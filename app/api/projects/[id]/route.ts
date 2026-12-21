import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { updateProjectSchema, validateModelConfig } from '@/lib/api/validation';
import { deleteProject, getProject, updateProject } from '@/lib/db/projects';
import { getProjectOverview } from '@/lib/db/overview';
import { hasActiveJob } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { isProjectLocked } from '@/lib/jobs/project-lock';
import type { ModelConfig } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const overview = getProjectOverview(id);
    if (!overview) throw new ApiError(404, 'Project not found.');
    return jsonOk(overview);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    const body = await readJson(request);
    const parsed = updateProjectSchema.parse(body);
    const busy = hasActiveJob(id) || getJobRunner().isActive(id) || isProjectLocked(id);
    if (busy && (parsed.modelConfig !== undefined || parsed.premise !== undefined)) {
      throw new ApiError(409, 'Pause or stop the active job before changing the premise or model settings.');
    }
    const patch: { title?: string; premise?: string; notes?: string; modelConfig?: ModelConfig } = {};
    if (parsed.title !== undefined) patch.title = parsed.title;
    if (parsed.premise !== undefined) patch.premise = parsed.premise;
    if (parsed.notes !== undefined) patch.notes = parsed.notes;
    if (parsed.modelConfig !== undefined) patch.modelConfig = await validateModelConfig(parsed.modelConfig);
    updateProject(id, patch);
    return jsonOk(getProjectOverview(id));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    if (hasActiveJob(id) || getJobRunner().isActive(id) || isProjectLocked(id)) {
      throw new ApiError(409, 'Pause or stop the active work and wait for it to finish before deleting this project.');
    }
    deleteProject(id);
    return jsonOk({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
