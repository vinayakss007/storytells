import { ApiError, handleRouteError, jsonOk } from '@/lib/api/helpers';
import { searchWeb, SearchError } from '@/lib/research/search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const q = (params.get('q') || '').trim();
    if (q.length < 2) throw new ApiError(400, 'Enter at least 2 characters to search.');
    if (q.length > 200) throw new ApiError(400, 'Search query must be 200 characters or fewer.');
    const rawLimit = Number(params.get('limit') || 6);
    const limit = Number.isFinite(rawLimit) ? Math.min(10, Math.max(1, Math.round(rawLimit))) : 6;
    const data = await searchWeb(q, limit);
    return jsonOk({ query: q, provider: data.provider, results: data.results });
  } catch (error) {
    if (error instanceof SearchError) {
      return handleRouteError(new ApiError(error.code === 'config' ? 400 : 502, error.message));
    }
    return handleRouteError(error);
  }
}
