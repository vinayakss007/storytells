import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { blueprintDraftSchema } from '@/lib/api/validation';
import { getProject } from '@/lib/db/projects';
import { getProjectOverview } from '@/lib/db/overview';
import { hasActiveJob } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { generateBlueprint, updateBlueprintDraft } from '@/lib/pipeline/blueprint';
import type { BlueprintPayload } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    if (hasActiveJob(id) || getJobRunner().isActive(id)) {
      throw new ApiError(409, 'Pause or stop the active job before regenerating the blueprint.');
    }
    const overview = await generateBlueprint(id);
    return jsonOk(overview);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const project = getProject(id);
    if (!project) throw new ApiError(404, 'Project not found.');
    if (hasActiveJob(id) || getJobRunner().isActive(id)) {
      throw new ApiError(409, 'Pause or stop the active job before editing the blueprint.');
    }
    const body = await readJson(request);
    const parsed = blueprintDraftSchema.parse(body);
    if (parsed.chapter_beats.length !== project.targetChapters) {
      throw new ApiError(400, `This blueprint needs ${project.targetChapters} chapter beats (found ${parsed.chapter_beats.length}).`);
    }
    const payload: BlueprintPayload = {
      story_bible: parsed.story_bible,
      characters: parsed.characters.map(({ id: _id, ...character }) => character),
      plot_outline: parsed.plot_outline,
      plot_threads: [],
      chapter_beats: parsed.chapter_beats.map(({ id: _id, ...beat }) => beat),
    };
    updateBlueprintDraft(id, {
      story_bible: payload.story_bible,
      plot_outline: payload.plot_outline,
      characters: parsed.characters,
      chapter_beats: parsed.chapter_beats,
    });
    return jsonOk(getProjectOverview(id));
  } catch (error) {
    return handleRouteError(error);
  }
}
