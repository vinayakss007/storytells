import { getDb, nowIso } from './index';

/**
 * Server-side app settings, stored as key/value rows in SQLite.
 * API keys written here never leave the server: read routes return masked hints only.
 */

export const STORED_PROVIDER_IDS = ['custom', 'openai', 'anthropic', 'ollama'] as const;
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
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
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

export function getStoredLlmProvider(provider: StoredProviderId): StoredLlmProviderSettings {
  const prefix = prefixFor(provider);
  let models: StoredModelDefaults = {};
  const rawModels = readSetting(`${prefix}.models`);
  if (rawModels) {
    try {
      const parsed = JSON.parse(rawModels);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) models = parsed as StoredModelDefaults;
    } catch {
      // Ignore corrupt JSON and fall back to catalog defaults.
    }
  }
  return {
    apiKey: readSetting(`${prefix}.apiKey`),
    baseUrl: readSetting(`${prefix}.baseUrl`),
    models,
  };
}

/**
 * Save credential changes for one provider.
 * - apiKey is replaced only when a non-empty value is sent (blank keeps the saved key).
 * - baseUrl: a string replaces the saved override; an empty string clears it.
 * - models: merged over previously saved defaults.
 */
export function saveStoredLlmProvider(
  provider: StoredProviderId,
  patch: { apiKey?: string; baseUrl?: string; models?: StoredModelDefaults },
): void {
  const prefix = prefixFor(provider);
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (patch.apiKey !== undefined && patch.apiKey !== '') {
      writeSetting(`${prefix}.apiKey`, patch.apiKey);
    }
    if (patch.baseUrl !== undefined) {
      if (patch.baseUrl === '') deleteSetting(`${prefix}.baseUrl`);
      else writeSetting(`${prefix}.baseUrl`, patch.baseUrl);
    }
    if (patch.models !== undefined) {
      const merged = { ...getStoredLlmProvider(provider).models, ...patch.models };
      writeSetting(`${prefix}.models`, JSON.stringify(merged));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function clearStoredLlmKey(provider: StoredProviderId): void {
  deleteSetting(`${prefixFor(provider)}.apiKey`);
}
