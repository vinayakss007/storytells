import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { characterPatchSchema } from '@/lib/api/validation';
import { getCharacter, updateCharacter } from '@/lib/db/story';
import { touchProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; characterId: string }> };

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, characterId } = await params;
    requireProject(id);
    assertStoryEditable(id, 'changing live character state');
    const existing = getCharacter(characterId);
    if (!existing || existing.projectId !== id) throw new ApiError(404, 'Character not found.');
    const body = await readJson(request);
    const parsed = characterPatchSchema.parse(body);
    if (parsed.name !== undefined && parsed.name !== existing.name) {
      throw new ApiError(400, 'Character names are locked after blueprint approval. Keep the existing name so memories and beat sheets stay linked.');
    }
    const { name: _ignoredName, ...patch } = parsed;
    const character = updateCharacter(characterId, patch);
    touchProject(id);
    return jsonOk({ character });
  } catch (error) {
    return handleRouteError(error);
  }
}
