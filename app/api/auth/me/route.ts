import { handleRouteError, jsonOk } from '@/lib/api/helpers';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    const user = await getCurrentUser();
    return jsonOk({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
