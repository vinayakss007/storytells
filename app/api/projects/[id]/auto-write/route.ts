import { handleRouteError, jsonOk } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { startAutoWriteJob } from '@/lib/jobs/service';
import { getProjectOverview } from '@/lib/db/overview';
import { getCurrentActor } from '@/lib/auth';
import type { JobSource } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    let source: JobSource = 'workspace';
    try {
      const body = (await request.json()) as { source?: unknown };
      if (body?.source === 'quick_start') source = 'quick_start';
    } catch {
      // Empty or missing body means a workspace-started task.
    }
    const actor = await getCurrentActor();
    const job = startAutoWriteJob(id, { actor, source });
    return jsonOk({ job, overview: getProjectOverview(id) }, 202);
  } catch (error) {
    return handleRouteError(error);
  }
}
