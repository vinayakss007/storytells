import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { loreCreateSchema } from '@/lib/api/validation';
import { insertLoreEntry } from '@/lib/db/story';
import { touchProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    assertStoryEditable(id, 'adding a lore entry');
    const body = await readJson(request);
    const parsed = loreCreateSchema.parse(body);
    const lore = insertLoreEntry(id, {
      category: parsed.category,
      title: parsed.title,
      details: parsed.details,
      firstIntroducedChapter: parsed.firstIntroducedChapter ?? null,
    });
    touchProject(id);
    return jsonOk({ lore }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
