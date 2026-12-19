import { handleRouteError, jsonOk } from '@/lib/api/helpers';
import { readWorkerHeartbeat, listTasks } from '@/lib/db/jobs';
import { getJobRunner } from '@/lib/jobs/runner';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    // Touching the runner also guarantees the supervisor is alive after a cold start.
    getJobRunner();
    const user = await getCurrentUser();
    return jsonOk({
      tasks: listTasks(),
      worker: readWorkerHeartbeat(),
      user,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
