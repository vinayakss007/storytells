import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { threadCreateSchema } from '@/lib/api/validation';
import { insertPlotThread } from '@/lib/db/story';
import { countCompletedChapters, touchProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = requireProject(id);
    assertStoryEditable(id, 'adding a plot thread');
    const body = await readJson(request);
    const parsed = threadCreateSchema.parse(body);
    const defaultIntro = Math.min(project.targetChapters, countCompletedChapters(id) + 1);
    const introducedInChapter = parsed.introducedInChapter ?? Math.max(1, defaultIntro);
    const targetResolutionChapter = parsed.targetResolutionChapter ?? null;
    if (targetResolutionChapter !== null) {
      if (targetResolutionChapter < introducedInChapter) {
        throw new ApiError(400, 'The target resolution chapter cannot be before the introduction chapter.');
      }
      if (targetResolutionChapter > project.targetChapters) {
        throw new ApiError(400, `The target resolution chapter cannot be after Chapter ${project.targetChapters}.`);
      }
    }
    const thread = insertPlotThread(id, {
      title: parsed.title,
      description: parsed.description,
      introducedInChapter,
      targetResolutionChapter,
    });
    touchProject(id);
    return jsonOk({ thread }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
