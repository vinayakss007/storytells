import { handleRouteError, jsonOk, parseChapterNumber, readJson } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { inlineEditRequestSchema } from '@/lib/api/validation';
import { inlineEditChapter } from '@/lib/pipeline/editor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Params = { params: Promise<{ id: string; n: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    const chapterNumber = parseChapterNumber(n);
    requireProject(id);
    const body = await readJson(request);
    const parsed = inlineEditRequestSchema.parse(body);
    const result = await inlineEditChapter({
      projectId: id,
      chapterNumber,
      action: parsed.action,
      selectedText: parsed.selectedText,
      before: parsed.before,
      after: parsed.after,
      tone: parsed.tone,
    });
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
