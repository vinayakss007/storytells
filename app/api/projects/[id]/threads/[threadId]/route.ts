import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { threadPatchSchema } from '@/lib/api/validation';
import { deletePlotThread, getPlotThread, updatePlotThread } from '@/lib/db/story';
import { countCompletedChapters, touchProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; threadId: string }> };

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, threadId } = await params;
    const project = requireProject(id);
    assertStoryEditable(id, 'changing a plot thread');
    const existing = getPlotThread(threadId);
    if (!existing || existing.projectId !== id) throw new ApiError(404, 'Plot thread not found.');
    const body = await readJson(request);
    const parsed = threadPatchSchema.parse(body);

    if (parsed.targetResolutionChapter !== undefined && parsed.targetResolutionChapter !== null) {
      if (parsed.targetResolutionChapter < existing.introducedInChapter) {
        throw new ApiError(400, 'The target resolution chapter cannot be before the introduction chapter.');
      }
      if (parsed.targetResolutionChapter > project.targetChapters) {
        throw new ApiError(400, `The target resolution chapter cannot be after Chapter ${project.targetChapters}.`);
      }
    }

    const patch: Parameters<typeof updatePlotThread>[1] = {};
    if (parsed.title !== undefined) patch.title = parsed.title;
    if (parsed.description !== undefined) patch.description = parsed.description;
    if (parsed.targetResolutionChapter !== undefined) patch.targetResolutionChapter = parsed.targetResolutionChapter;
    if (parsed.status !== undefined) {
      patch.status = parsed.status;
      if (parsed.status === 'resolved') {
        if (existing.status !== 'resolved' || existing.resolvedInChapter === null) {
          patch.resolvedInChapter = Math.max(existing.introducedInChapter, countCompletedChapters(id));
        }
      } else if (existing.status === 'resolved') {
        patch.resolvedInChapter = null;
      }
    }
    const thread = updatePlotThread(threadId, patch);
    touchProject(id);
    return jsonOk({ thread });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, threadId } = await params;
    requireProject(id);
    assertStoryEditable(id, 'deleting a plot thread');
    const existing = getPlotThread(threadId);
    if (!existing || existing.projectId !== id) throw new ApiError(404, 'Plot thread not found.');
    deletePlotThread(threadId);
    touchProject(id);
    return jsonOk({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
