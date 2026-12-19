import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { authenticateUser, createSession, setSessionCookie } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const user = authenticateUser(username, password);
    const token = createSession(user.id);
    await setSessionCookie(token);
    return jsonOk({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
