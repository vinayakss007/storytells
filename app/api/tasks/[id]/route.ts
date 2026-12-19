import { ApiError, handleRouteError, jsonOk } from '@/lib/api/helpers';
import { getTaskDetail } from '@/lib/db/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    const task = getTaskDetail(id);
    if (!task) throw new ApiError(404, 'Task not found.');
    return jsonOk({ task });
  } catch (error) {
    return handleRouteError(error);
  }
}
