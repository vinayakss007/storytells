import { ApiError, handleRouteError, jsonOk, parseChapterNumber } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { getChapterByNumber } from '@/lib/db/chapters';
import { buildChapterContext } from '@/lib/pipeline/context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; n: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    const chapterNumber = parseChapterNumber(n);
    requireProject(id);
    const chapter = getChapterByNumber(id, chapterNumber);
    if (!chapter) throw new ApiError(404, `Chapter ${chapterNumber} not found.`);
    if (chapter.status === 'completed' && chapter.contextSnapshot) {
      return jsonOk({ context: chapter.contextSnapshot, source: 'stored' });
    }
    // Deterministic preview for a chapter that has not been written yet.
    const context = buildChapterContext(id, chapterNumber);
    return jsonOk({ context, source: 'preview' });
  } catch (error) {
    return handleRouteError(error);
  }
}
