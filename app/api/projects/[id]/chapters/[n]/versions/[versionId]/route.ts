import { ApiError, handleRouteError, jsonOk, parseChapterNumber } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import {
  createChapterVersion,
  getChapterByNumber,
  getChapterDetail,
  getVersion,
  markChaptersStaleFrom,
  updateChapter,
} from '@/lib/db/chapters';
import { touchProject } from '@/lib/db/projects';
import { startResyncJob } from '@/lib/jobs/service';
import { getCurrentActor } from '@/lib/auth';
import type { Job } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; n: string; versionId: string }> };

/** Restore (branch to) a previous version of this chapter and re-sync memory downstream. */
export async function POST(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n, versionId } = await params;
    const chapterNumber = parseChapterNumber(n);
    requireProject(id);
    assertStoryEditable(id, 'restoring a chapter version');
    const chapter = getChapterByNumber(id, chapterNumber);
    if (!chapter) throw new ApiError(404, `Chapter ${chapterNumber} not found.`);
    const version = getVersion(versionId);
    if (!version || version.chapterId !== chapter.id || version.projectId !== id) {
      throw new ApiError(404, 'Version not found for this chapter.');
    }
    if (chapter.status !== 'completed') {
      throw new ApiError(409, 'Versions can only be restored on completed chapters.');
    }
    if (chapter.content === version.content) {
      return jsonOk({ chapter: getChapterDetail(id, chapterNumber), job: null, warning: null, unchanged: true });
    }

    updateChapter(chapter.id, {
      content: version.content,
      wordCount: version.wordCount,
      memoryStale: true,
      // The stored audit belongs to a different draft.
      continuityReport: null,
      auditPassed: null,
    });
    markChaptersStaleFrom(id, chapterNumber);
    createChapterVersion(chapter.id, `Restored from v${version.versionNumber}`);
    touchProject(id);

    let job: Job | null = null;
    let warning: string | null = null;
    try {
      job = startResyncJob(id, await getCurrentActor());
    } catch (error) {
      warning =
        error instanceof ApiError
          ? `Version restored and marked for memory re-sync, but the re-sync job could not start: ${error.message}`
          : 'Version restored and marked for memory re-sync, but the re-sync job could not start. Use Re-sync memory to retry.';
    }
    if (!job && !warning) warning = 'Version restored. Memory is marked for re-sync; use Re-sync memory to update later chapters.';

    return jsonOk({ chapter: getChapterDetail(id, chapterNumber), job, warning, unchanged: false });
  } catch (error) {
    return handleRouteError(error);
  }
}
