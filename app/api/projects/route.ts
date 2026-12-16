import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { createProjectSchema, defaultConfigForRequest, validateModelConfig } from '@/lib/api/validation';
import { createProject, listProjects } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    return jsonOk({ projects: listProjects() });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const parsed = createProjectSchema.parse(body);
    const modelConfig = validateModelConfig(parsed.modelConfig ?? defaultConfigForRequest());
    const project = createProject({
      title: parsed.title,
      genre: parsed.genre,
      subGenre: parsed.subGenre,
      tone: parsed.tone,
      pov: parsed.pov,
      tense: parsed.tense,
      premise: parsed.premise,
      targetChapters: parsed.targetChapters,
      wordsPerChapter: parsed.wordsPerChapter,
      modelConfig,
    });
    return jsonOk({ project }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
