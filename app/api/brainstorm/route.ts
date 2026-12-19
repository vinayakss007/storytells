import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { brainstormRequestSchema, defaultConfigForRequest, validateModelConfig } from '@/lib/api/validation';
import { brainstormPremise } from '@/lib/pipeline/editor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const parsed = brainstormRequestSchema.parse(body);
    const config = parsed.modelConfig
      ? await validateModelConfig(parsed.modelConfig)
      : await defaultConfigForRequest();
    const premise = await brainstormPremise({
      genre: parsed.genre,
      subGenre: parsed.subGenre,
      tone: parsed.tone,
      title: parsed.title,
      seedIdea: parsed.seedIdea,
      config,
    });
    return jsonOk({ premise });
  } catch (error) {
    return handleRouteError(error);
  }
}
