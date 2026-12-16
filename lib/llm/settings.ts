import type { ModelConfig, ProviderId } from '@/lib/types';
import type { SettingsModelDefaults, SettingsPayload, SettingsProviderId } from '@/lib/client/types';
import { defaultModelConfig, PROVIDERS } from './catalog';
import { getStoredLlmProvider, STORED_PROVIDER_IDS, type StoredProviderId } from '@/lib/db/settings';

/** Environment variable names that act as a fallback when Settings has no stored value. */
export const PROVIDER_ENV: Record<StoredProviderId, { key: string; baseUrl: string }> = {
  custom: { key: 'CUSTOM_LLM_API_KEY', baseUrl: 'CUSTOM_LLM_BASE_URL' },
  openai: { key: 'OPENAI_API_KEY', baseUrl: 'OPENAI_BASE_URL' },
  anthropic: { key: 'ANTHROPIC_API_KEY', baseUrl: 'ANTHROPIC_BASE_URL' },
  ollama: { key: 'OLLAMA_API_KEY', baseUrl: 'OLLAMA_BASE_URL' },
};

export function envValue(name: string): string {
  return (process.env[name] || '').trim();
}

/** Effective key for a provider: a key saved in Settings wins over the server environment. */
export function providerApiKey(provider: StoredProviderId): string {
  const stored = getStoredLlmProvider(provider).apiKey;
  return stored || envValue(PROVIDER_ENV[provider].key);
}

/** Effective base URL for a provider: stored override, then environment, then empty. */
export function providerBaseUrlOverride(provider: StoredProviderId): string {
  const stored = getStoredLlmProvider(provider).baseUrl;
  return stored || envValue(PROVIDER_ENV[provider].baseUrl);
}

function modelsFor(provider: StoredProviderId, fallback: SettingsModelDefaults): SettingsModelDefaults {
  return { ...fallback, ...getStoredLlmProvider(provider).models };
}

/** Default model config for a new project, including base URL and model names saved in Settings. */
export function defaultProviderConfig(provider: ProviderId): ModelConfig {
  const config = defaultModelConfig(provider);
  if (provider === 'demo') return config;
  const stored = getStoredLlmProvider(provider);
  if (stored.baseUrl) config.baseUrl = stored.baseUrl;
  for (const key of Object.keys(stored.models) as Array<keyof SettingsModelDefaults>) {
    const value = stored.models[key];
    if (value) config[key] = value;
  }
  return config;
}

export function getSettingsPayload(): SettingsPayload {
  const providers = {} as Record<SettingsProviderId, SettingsPayload['providers'][SettingsProviderId]>;
  for (const id of STORED_PROVIDER_IDS) {
    const info = PROVIDERS[id];
    const stored = getStoredLlmProvider(id);
    const envKey = envValue(PROVIDER_ENV[id].key);
    const envBaseUrl = envValue(PROVIDER_ENV[id].baseUrl);
    const hasStoredKey = Boolean(stored.apiKey);
    const hasEnvKey = Boolean(envKey);
    const key = stored.apiKey || envKey;
    const baseUrl = stored.baseUrl || envBaseUrl || info.defaultBaseUrl;
    const baseUrlSource = stored.baseUrl ? 'settings' : envBaseUrl ? 'env' : 'default';
    const defaultModels: SettingsModelDefaults = { ...info.defaultModels };
    const configured =
      id === 'custom' ? Boolean(baseUrl) : id === 'openai' || id === 'anthropic' ? Boolean(key) : true;
    const missing: string[] = [];
    if (id === 'custom' && !baseUrl) missing.push('base URL');
    if ((id === 'openai' || id === 'anthropic') && !key) missing.push('API key');

    providers[id] = {
      id,
      label: info.label,
      description: info.description,
      configured,
      missing,
      hasStoredKey,
      hasEnvKey,
      keyHint: hasStoredKey ? `••••${stored.apiKey.slice(-4)}` : null,
      keySource: hasStoredKey ? 'settings' : hasEnvKey ? 'env' : null,
      baseUrl,
      baseUrlSource,
      baseUrlRequired: id === 'custom',
      keyRequired: id === 'openai' || id === 'anthropic',
      models: modelsFor(id, defaultModels),
      defaultModels,
      keyEnv: PROVIDER_ENV[id].key,
      baseUrlEnv: PROVIDER_ENV[id].baseUrl,
    };
  }
  return { providers };
}
