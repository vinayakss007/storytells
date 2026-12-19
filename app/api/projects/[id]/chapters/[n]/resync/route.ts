import { handleRouteError, jsonOk, parseChapterNumber } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { startResyncJob } from '@/lib/jobs/service';
import { getCurrentActor } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; n: string }> };

/**
 * Start a background memory re-sync for all chapters marked stale (from the
 * earliest stale chapter onward). Chapter N in the path is validated for context.
 */
export async function POST(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    parseChapterNumber(n);
    requireProject(id);
    const job = startResyncJob(id, await getCurrentActor());
    if (!job) {
      return jsonOk({ job: null, message: 'Story memory is already in sync.' });
    }
    return jsonOk({ job }, 202);
  } catch (error) {
    return handleRouteError(error);
  }
}
