import { ApiError, handleRouteError, jsonOk } from '@/lib/api/helpers';
import { PROVIDERS } from '@/lib/llm/catalog';
import { getStoredLlmProvider, isStoredProviderId } from '@/lib/db/settings';
import { envValue, PROVIDER_ENV, providerApiKey } from '@/lib/llm/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DiscoveredModel {
  id: string;
  contextLength: number | null;
}

function readContextLength(item: Record<string, unknown>): number | null {
  const candidates = [
    item.context_length,
    item.context_window,
    item.max_context_length,
    (item.top_provider as Record<string, unknown> | undefined)?.context_length,
  ];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  }
  return null;
}

function normalizeBaseUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, '');
  if (!value) return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError(400, 'Base URL must be a valid http:// or https:// address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ApiError(400, 'Base URL must start with http:// or https://.');
  }
  return value;
}

/** Build the model-list URL from a base URL or a full chat-completions endpoint. */
function modelsUrl(base: string): string {
  const url = new URL(base);
  const path = url.pathname.replace(/\/+$/, '');
  if (path.endsWith('/models')) {
    // The base URL already points at the model-list endpoint.
  } else if (path.endsWith('/chat/completions')) {
    url.pathname = `${path.slice(0, -'/chat/completions'.length)}/models`;
  } else {
    url.pathname = `${path}/models`;
  }
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** List models from an OpenAI-compatible provider, including context lengths when reported. */
export async function GET(request: Request): Promise<Response> {
  try {
    const requestUrl = new URL(request.url);
    const provider = requestUrl.searchParams.get('provider') || '';
    if (!isStoredProviderId(provider)) {
      throw new ApiError(400, 'Choose a provider to list models.');
    }
    const info = PROVIDERS[provider];
    if (info.api !== 'openai-compatible') {
      throw new ApiError(400, `${info.label} does not support model discovery. Enter the context window manually.`);
    }
    const stored = await getStoredLlmProvider(provider);
    const requestedBase = normalizeBaseUrl(requestUrl.searchParams.get('baseUrl') || '');
    const base =
      requestedBase ||
      normalizeBaseUrl(stored.baseUrl || envValue(PROVIDER_ENV[provider].baseUrl) || info.defaultBaseUrl);
    if (!base) throw new ApiError(400, 'Add a base URL first.');
    const key = await providerApiKey(provider);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;

    let response: Response;
    try {
      response = await fetch(modelsUrl(base), { headers, signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ApiError(502, `Could not reach ${info.label} to list models: ${message}`);
    }
    if (!response.ok) {
      throw new ApiError(502, `${info.label} model list failed (${response.status}).`);
    }
    const json = (await response.json()) as Record<string, unknown>;
    const rawList = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
    const models: DiscoveredModel[] = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const id = String(item.id ?? item.name ?? '').trim();
      if (!id) continue;
      models.push({ id, contextLength: readContextLength(item) });
    }
    return jsonOk({ provider, models });
  } catch (error) {
    return handleRouteError(error);
  }
}
