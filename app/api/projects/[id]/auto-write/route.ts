import { handleRouteError, jsonOk } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { startAutoWriteJob } from '@/lib/jobs/service';
import { getProjectOverview } from '@/lib/db/overview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    const job = startAutoWriteJob(id);
    return jsonOk({ job, overview: getProjectOverview(id) }, 202);
  } catch (error) {
    return handleRouteError(error);
  }
}
