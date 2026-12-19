import { z } from 'zod';
import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import {
  clearStoredSearchKey,
  getStoredSearchSettings,
  isSearchProviderId,
  saveStoredSearchKey,
  saveStoredSearchProvider,
  SEARCH_PROVIDER_IDS,
} from '@/lib/db/settings';
import { envValue } from '@/lib/llm/settings';
import { getSearchSettingsPayload, SEARCH_PROVIDERS } from '@/lib/research/search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const searchUpdateSchema = z.object({
  provider: z.enum(SEARCH_PROVIDER_IDS),
  apiKey: z.string().trim().max(500).optional(),
});

export async function GET(): Promise<Response> {
  try {
    return jsonOk({ search: await getSearchSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const parsed = searchUpdateSchema.parse(await readJson(request));
    if (parsed.apiKey && /\s/.test(parsed.apiKey)) {
      throw new ApiError(400, 'API key must not contain spaces or line breaks.');
    }
    const info = SEARCH_PROVIDERS[parsed.provider];
    const stored = await getStoredSearchSettings();
    const hasKey = Boolean(parsed.apiKey || stored.keys[parsed.provider] || envValue(info.envKey || ''));
    if (info.keyRequired && !hasKey) {
      throw new ApiError(400, `${info.label} needs an API key.`);
    }
    await saveStoredSearchProvider(parsed.provider);
    if (parsed.apiKey) await saveStoredSearchKey(parsed.provider, parsed.apiKey);
    return jsonOk({ ok: true, search: await getSearchSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const provider = new URL(request.url).searchParams.get('provider') || '';
    if (!isSearchProviderId(provider)) {
      throw new ApiError(400, 'Choose a search provider to clear (wikipedia, tavily, brave, or novada).');
    }
    await clearStoredSearchKey(provider);
    return jsonOk({ ok: true, search: await getSearchSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}
