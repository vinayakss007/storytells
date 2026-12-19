import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { createProjectSchema, defaultConfigForRequest, validateModelConfig } from '@/lib/api/validation';
import { createProject, listProjects } from '@/lib/db/projects';
import { getCurrentUser } from '@/lib/auth';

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
    const modelConfig = await validateModelConfig(parsed.modelConfig ?? (await defaultConfigForRequest()));
    const user = await getCurrentUser();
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
      ownerId: user?.id ?? null,
    });
    return jsonOk({ project }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
