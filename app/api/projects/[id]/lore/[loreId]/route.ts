import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { lorePatchSchema } from '@/lib/api/validation';
import { deleteLoreEntry, getLoreEntry, updateLoreEntry } from '@/lib/db/story';
import { touchProject } from '@/lib/db/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; loreId: string }> };

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, loreId } = await params;
    requireProject(id);
    assertStoryEditable(id, 'changing a lore entry');
    const existing = getLoreEntry(loreId);
    if (!existing || existing.projectId !== id) throw new ApiError(404, 'Lore entry not found.');
    const body = await readJson(request);
    const parsed = lorePatchSchema.parse(body);
    const lore = updateLoreEntry(loreId, parsed);
    touchProject(id);
    return jsonOk({ lore });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, loreId } = await params;
    requireProject(id);
    assertStoryEditable(id, 'deleting a lore entry');
    const existing = getLoreEntry(loreId);
    if (!existing || existing.projectId !== id) throw new ApiError(404, 'Lore entry not found.');
    deleteLoreEntry(loreId);
    touchProject(id);
    return jsonOk({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
