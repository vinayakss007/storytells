import { handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import { createSession, registerUser, setSessionCookie } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName : '';
    const user = registerUser({ username, password, displayName });
    const token = createSession(user.id);
    await setSessionCookie(token);
    return jsonOk({ user }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
