import {
  getStoredSearchSettings,
  isSearchProviderId,
  SEARCH_PROVIDER_IDS,
  type SearchProviderId,
} from '@/lib/db/settings';
import type { SearchProviderView, SearchResult, SearchSettingsPayload } from '@/lib/client/types';

export interface SearchProviderInfo {
  id: SearchProviderId;
  label: string;
  description: string;
  keyRequired: boolean;
  envKey: string | null;
}

export const SEARCH_PROVIDERS: Record<SearchProviderId, SearchProviderInfo> = {
  wikipedia: {
    id: 'wikipedia',
    label: 'Wikipedia',
    description: 'Search the free encyclopedia. No API key is needed.',
    keyRequired: false,
    envKey: null,
  },
  tavily: {
    id: 'tavily',
    label: 'Tavily',
    description: 'Web search built for AI apps. Needs a Tavily API key.',
    keyRequired: true,
    envKey: 'TAVILY_API_KEY',
  },
  brave: {
    id: 'brave',
    label: 'Brave Search',
    description: 'Independent web index. Needs a Brave Search API key.',
    keyRequired: true,
    envKey: 'BRAVE_SEARCH_API_KEY',
  },
  novada: {
    id: 'novada',
    label: 'Novada',
    description: 'Google search results through Novada. Needs a Novada API key.',
    keyRequired: true,
    envKey: 'NOVADA_API_KEY',
  },
};

export class SearchError extends Error {
  code: 'config' | 'provider' | 'network';

  constructor(message: string, code: SearchError['code']) {
    super(message);
    this.name = 'SearchError';
    this.code = code;
  }
}

function env(name: string | null): string {
  return name ? (process.env[name] || '').trim() : '';
}

function clip(text: string, max = 420): string {
  const clean = String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function validResults(items: Array<SearchResult>, limit: number): SearchResult[] {
  return items
    .filter((item) => item.title.trim() && /^https?:\/\//i.test(item.url.trim()))
    .slice(0, limit)
    .map((item) => ({
      title: clip(item.title, 200),
      url: item.url.trim(),
      snippet: clip(item.snippet),
    }));
}

async function effectiveSearchProvider(): Promise<{ id: SearchProviderId; key: string; info: SearchProviderInfo }> {
  const stored = await getStoredSearchSettings();
  const envProvider = (process.env.SEARCH_PROVIDER || '').trim();
  const id: SearchProviderId = isSearchProviderId(stored.provider)
    ? stored.provider
    : isSearchProviderId(envProvider)
      ? envProvider
      : 'wikipedia';
  const info = SEARCH_PROVIDERS[id];
  const key = stored.keys[id] || env(info.envKey);
  return { id, key, info };
}

export async function getSearchSettingsPayload(): Promise<SearchSettingsPayload> {
  const stored = await getStoredSearchSettings();
  const active = await effectiveSearchProvider();
  const providers = {} as Record<SearchProviderId, SearchProviderView>;
  for (const id of SEARCH_PROVIDER_IDS) {
    const info = SEARCH_PROVIDERS[id];
    const storedKey = stored.keys[id];
    const envKey = env(info.envKey);
    const hasStoredKey = Boolean(storedKey);
    const hasEnvKey = Boolean(envKey);
    providers[id] = {
      id,
      label: info.label,
      description: info.description,
      keyRequired: info.keyRequired,
      envKey: info.envKey,
      hasStoredKey,
      hasEnvKey,
      keyHint: hasStoredKey ? `••••${storedKey.slice(-4)}` : null,
      keySource: hasStoredKey ? 'settings' : hasEnvKey ? 'env' : null,
      configured: info.keyRequired ? Boolean(storedKey || envKey) : true,
    };
  }
  return { provider: active.id, providers };
}

async function fetchJson(url: string, init: RequestInit, label: string): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  } catch (error) {
    if ((error as Error)?.name === 'TimeoutError') {
      throw new SearchError(`${label} did not answer in time. Try again.`, 'network');
    }
    throw new SearchError(`${label} could not be reached. Check your connection and try again.`, 'network');
  }
  if (!response.ok) {
    let detail = response.statusText || 'unknown error';
    try {
      const text = await response.text();
      if (text) detail = clip(text, 220);
    } catch {
      // Keep the status text.
    }
    throw new SearchError(`${label} search failed (${response.status}): ${detail}`, 'provider');
  }
  try {
    return await response.json();
  } catch {
    throw new SearchError(`${label} returned an unreadable response.`, 'provider');
  }
}

async function searchWikipedia(query: string, limit: number): Promise<SearchResult[]> {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('generator', 'search');
  url.searchParams.set('gsrsearch', query);
  url.searchParams.set('gsrlimit', String(limit));
  url.searchParams.set('prop', 'extracts|info');
  url.searchParams.set('exintro', '1');
  url.searchParams.set('explaintext', '1');
  url.searchParams.set('inprop', 'url');
  url.searchParams.set('format', 'json');
  url.searchParams.set('utf8', '1');
  const data = await fetchJson(
    url.toString(),
    { headers: { 'User-Agent': 'StoryloomResearch/1.0 (local app)', Accept: 'application/json' } },
    'Wikipedia',
  );
  const pages = data?.query?.pages ? (Object.values(data.query.pages) as any[]) : [];
  return validResults(
    pages
      .sort((a, b) => Number(a.index || 0) - Number(b.index || 0))
      .map((page) => ({
        title: String(page.title || 'Untitled'),
        url: String(
          page.fullurl ||
            `https://en.wikipedia.org/wiki/${encodeURIComponent(String(page.title || '').replace(/ /g, '_'))}`,
        ),
        snippet: String(page.extract || page.snippet || ''),
      })),
    limit,
  );
}

async function searchTavily(query: string, key: string, limit: number): Promise<SearchResult[]> {
  const data = await fetchJson(
    'https://api.tavily.com/search',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ api_key: key, query, max_results: limit, search_depth: 'basic' }),
    },
    'Tavily',
  );
  const items = Array.isArray(data?.results) ? data.results : [];
  return validResults(
    items.map((item: any) => ({
      title: String(item.title || ''),
      url: String(item.url || ''),
      snippet: String(item.content || item.snippet || ''),
    })),
    limit,
  );
}

async function searchBrave(query: string, key: string, limit: number): Promise<SearchResult[]> {
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(Math.min(20, limit)));
  const data = await fetchJson(
    url.toString(),
    { headers: { Accept: 'application/json', 'X-Subscription-Token': key } },
    'Brave Search',
  );
  const items = Array.isArray(data?.web?.results) ? data.web.results : [];
  return validResults(
    items.map((item: any) => ({
      title: String(item.title || ''),
      url: String(item.url || ''),
      snippet: String(item.description || ''),
    })),
    limit,
  );
}

async function searchNovada(query: string, key: string, limit: number): Promise<SearchResult[]> {
  const url = new URL('https://scraperapi.novada.com/search');
  url.searchParams.set('engine', 'google');
  url.searchParams.set('q', query);
  url.searchParams.set('num', String(limit));
  url.searchParams.set('api_key', key);
  const data = await fetchJson(
    url.toString(),
    { headers: { Accept: 'application/json', Authorization: `Bearer ${key}` } },
    'Novada',
  );
  const raw =
    data?.organic_results ||
    data?.organic ||
    data?.results ||
    data?.data?.organic_results ||
    data?.data?.results ||
    data?.data ||
    [];
  const items = Array.isArray(raw) ? raw : [];
  return validResults(
    items.map((item: any) => ({
      title: String(item.title || ''),
      url: String(item.link || item.url || ''),
      snippet: String(item.snippet || item.description || ''),
    })),
    limit,
  );
}

async function runSearch(id: SearchProviderId, key: string, query: string, limit: number): Promise<SearchResult[]> {
  switch (id) {
    case 'wikipedia':
      return searchWikipedia(query, limit);
    case 'tavily':
      return searchTavily(query, key, limit);
    case 'brave':
      return searchBrave(query, key, limit);
    case 'novada':
      return searchNovada(query, key, limit);
    default:
      return [];
  }
}

export async function searchWeb(
  query: string,
  limit: number,
): Promise<{ provider: SearchProviderId; results: SearchResult[] }> {
  const { id, key, info } = await effectiveSearchProvider();
  if (info.keyRequired && !key) {
    throw new SearchError(
      `${info.label} needs an API key. Add it on the Settings page or set ${info.envKey} on the server.`,
      'config',
    );
  }
  const results = await runSearch(id, key, query, limit);
  return { provider: id, results };
}
