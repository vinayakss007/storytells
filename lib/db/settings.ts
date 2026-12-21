import { getDb, nowIso, transaction } from './index';

/**
 * Server-side app settings, stored as key/value rows in the local SQLite database.
 * API keys written here never leave the server: read routes return masked hints only.
 */

export const STORED_PROVIDER_IDS = [
  'custom',
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'mistral',
  'groq',
  'xai',
  'openrouter',
  'together',
  'perplexity',
  'ollama',
] as const;
export type StoredProviderId = (typeof STORED_PROVIDER_IDS)[number];

export interface StoredModelDefaults {
  blueprintModel?: string;
  writingModel?: string;
  auditModel?: string;
  memoryModel?: string;
  inlineModel?: string;
}

export interface StoredLlmProviderSettings {
  apiKey: string;
  baseUrl: string;
  models: StoredModelDefaults;
}

export function isStoredProviderId(value: string): value is StoredProviderId {
  return (STORED_PROVIDER_IDS as readonly string[]).includes(value);
}

function prefixFor(provider: StoredProviderId): string {
  return `llm.${provider}`;
}

function readSetting(key: string): string {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? '';
}

function writeSetting(key: string, value: string): void {
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value, nowIso());
}

function deleteSetting(key: string): void {
  getDb().prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

function parseModels(rawModels: string): StoredModelDefaults {
  if (!rawModels) return {};
  try {
    const parsed = JSON.parse(rawModels);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as StoredModelDefaults;
  } catch {
    // Ignore corrupt JSON and fall back to catalog defaults.
  }
  return {};
}

function readProvider(provider: StoredProviderId): StoredLlmProviderSettings {
  const prefix = prefixFor(provider);
  return {
    apiKey: readSetting(`${prefix}.apiKey`),
    baseUrl: readSetting(`${prefix}.baseUrl`),
    models: parseModels(readSetting(`${prefix}.models`)),
  };
}

export async function getStoredLlmProvider(provider: StoredProviderId): Promise<StoredLlmProviderSettings> {
  return readProvider(provider);
}

/**
 * Save credential changes for one provider.
 * - apiKey is replaced only when a non-empty value is sent (blank keeps the saved key).
 * - baseUrl: a string replaces the saved override; an empty string clears it.
 * - models: merged over previously saved defaults.
 */
export async function saveStoredLlmProvider(
  provider: StoredProviderId,
  patch: { apiKey?: string; baseUrl?: string; models?: StoredModelDefaults },
): Promise<void> {
  const prefix = prefixFor(provider);
  transaction(getDb(), () => {
    if (patch.apiKey !== undefined && patch.apiKey !== '') {
      writeSetting(`${prefix}.apiKey`, patch.apiKey);
    }
    if (patch.baseUrl !== undefined) {
      if (patch.baseUrl === '') deleteSetting(`${prefix}.baseUrl`);
      else writeSetting(`${prefix}.baseUrl`, patch.baseUrl);
    }
    if (patch.models !== undefined) {
      const merged = { ...readProvider(provider).models, ...patch.models };
      writeSetting(`${prefix}.models`, JSON.stringify(merged));
    }
  });
}

export async function clearStoredLlmKey(provider: StoredProviderId): Promise<void> {
  deleteSetting(`${prefixFor(provider)}.apiKey`);
}

// ---------------------------------------------------------------------------
// Learned reasoning budgets
// ---------------------------------------------------------------------------

/**
 * The largest output budget that has produced a real answer for a provider:model.
 * Reasoning models re-burn small budgets on hidden reasoning, so remembering this
 * avoids repeating that waste on every call - and across server restarts.
 */
export function getReasoningBudgetFloor(key: string): number {
  const value = Number(readSetting(`llm.budgetFloor.${key}`));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function saveReasoningBudgetFloor(key: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) return;
  writeSetting(`llm.budgetFloor.${key}`, String(Math.round(value)));
}

/**
 * Whether this provider:model had to answer through a forced tool call. Remembering
 * it avoids repeating the rejected plain request - and its wasted reasoning - on
 * every later call, including after a restart.
 */
export function hasToolModeFloor(key: string): boolean {
  return readSetting(`llm.toolFloor.${key}`) === 'forced';
}

export function saveToolModeFloor(key: string): void {
  writeSetting(`llm.toolFloor.${key}`, 'forced');
}

// ---------------------------------------------------------------------------
// Web research search settings
// ---------------------------------------------------------------------------

export const SEARCH_PROVIDER_IDS = ['wikipedia', 'tavily', 'brave', 'novada'] as const;
export type SearchProviderId = (typeof SEARCH_PROVIDER_IDS)[number];

export function isSearchProviderId(value: string): value is SearchProviderId {
  return (SEARCH_PROVIDER_IDS as readonly string[]).includes(value);
}

export interface StoredSearchSettings {
  /** Stored provider id, or empty when the user has not chosen one yet. */
  provider: string;
  keys: Record<SearchProviderId, string>;
}

export async function getStoredSearchSettings(): Promise<StoredSearchSettings> {
  const keys = {} as Record<SearchProviderId, string>;
  for (const id of SEARCH_PROVIDER_IDS) keys[id] = readSetting(`search.${id}.apiKey`);
  return { provider: readSetting('search.provider'), keys };
}

export async function saveStoredSearchProvider(provider: SearchProviderId): Promise<void> {
  writeSetting('search.provider', provider);
}

export async function saveStoredSearchKey(provider: SearchProviderId, apiKey: string): Promise<void> {
  if (apiKey) writeSetting(`search.${provider}.apiKey`, apiKey);
}

/** Remove only the saved search key for this provider; keep the provider choice. */
export async function clearStoredSearchKey(provider: SearchProviderId): Promise<void> {
  deleteSetting(`search.${provider}.apiKey`);
}
