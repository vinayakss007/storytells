import { ApiError, handleRouteError, jsonOk, parseChapterNumber, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { chapterPatchSchema } from '@/lib/api/validation';
import {
  createChapterVersion,
  getChapterByNumber,
  getChapterDetail,
  markChaptersStaleFrom,
  updateChapter,
  type ChapterPatch,
} from '@/lib/db/chapters';
import { touchProject } from '@/lib/db/projects';
import { startResyncJob } from '@/lib/jobs/service';
import { getCurrentActor } from '@/lib/auth';
import { wordCount } from '@/lib/utils';
import type { Job } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; n: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    const chapterNumber = parseChapterNumber(n);
    requireProject(id);
    const chapter = getChapterDetail(id, chapterNumber);
    if (!chapter) throw new ApiError(404, `Chapter ${chapterNumber} not found.`);
    return jsonOk({ chapter });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    const chapterNumber = parseChapterNumber(n);
    requireProject(id);
    assertStoryEditable(id, 'editing this chapter');
    const existing = getChapterByNumber(id, chapterNumber);
    if (!existing) throw new ApiError(404, `Chapter ${chapterNumber} not found.`);
    const body = await readJson(request);
    const parsed = chapterPatchSchema.parse(body);

    const patch: ChapterPatch = {};
    if (parsed.title !== undefined) patch.title = parsed.title;
    let contentChanged = false;
    if (parsed.content !== undefined && parsed.content !== existing.content) {
      contentChanged = true;
      patch.content = parsed.content;
      patch.wordCount = wordCount(parsed.content);
      if (existing.status === 'completed') {
        patch.memoryStale = true;
        // The old audit report described the old text, so it no longer applies.
        patch.continuityReport = null;
        patch.auditPassed = null;
      }
    }
    if (Object.keys(patch).length === 0) {
      return jsonOk({ chapter: getChapterDetail(id, chapterNumber), job: null, warning: null });
    }

    const updated = updateChapter(existing.id, patch)!;
    let job: Job | null = null;
    let warning: string | null = null;

    if (contentChanged && updated.status === 'completed') {
      markChaptersStaleFrom(id, chapterNumber);
      // Archive the manual edit as the newest version (this deactivates older active flags).
      createChapterVersion(updated.id, 'Manual edit');
      try {
        job = startResyncJob(id, await getCurrentActor());
      } catch (error) {
        warning =
          error instanceof ApiError
            ? `Chapter saved and marked for memory re-sync, but the re-sync job could not start: ${error.message}`
            : 'Chapter saved and marked for memory re-sync, but the re-sync job could not start. Use Re-sync memory to retry.';
      }
      if (!job && !warning) warning = 'Chapter saved. Memory is marked for re-sync; use Re-sync memory to update later chapters.';
    }
    touchProject(id);

    return jsonOk({ chapter: getChapterDetail(id, chapterNumber), job, warning });
  } catch (error) {
    return handleRouteError(error);
  }
}
