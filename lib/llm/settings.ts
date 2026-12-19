import type { ModelConfig, ProviderId } from '@/lib/types';
import type {
  SettingsModelDefaults,
  SettingsPayload,
  SettingsProviderId,
  SettingsProviderView,
} from '@/lib/client/types';
import { defaultModelConfig, PROVIDERS } from './catalog';
import { getStoredLlmProvider, STORED_PROVIDER_IDS, type StoredProviderId } from '@/lib/db/settings';

/** Environment variable names that act as a fallback when Settings has no stored value. */
export const PROVIDER_ENV = Object.fromEntries(
  STORED_PROVIDER_IDS.map((id) => [id, { key: PROVIDERS[id].envKey ?? '', baseUrl: PROVIDERS[id].envBaseUrl ?? '' }]),
) as Record<StoredProviderId, { key: string; baseUrl: string }>;

export function envValue(name: string): string {
  return name ? (process.env[name] || '').trim() : '';
}

/**
 * Effective key precedence for every provider:
 * 1. key saved in Settings (llm.<provider>.apiKey)
 * 2. server environment variable (for example OPENAI_API_KEY)
 * 3. empty string
 */
export async function providerApiKey(provider: StoredProviderId): Promise<string> {
  const stored = (await getStoredLlmProvider(provider)).apiKey;
  return stored || envValue(PROVIDER_ENV[provider].key);
}

/**
 * Effective base URL override precedence:
 * 1. base URL saved in Settings (llm.<provider>.baseUrl)
 * 2. server environment variable (for example OPENAI_BASE_URL)
 * 3. empty string
 */
export async function providerBaseUrlOverride(provider: StoredProviderId): Promise<string> {
  const stored = (await getStoredLlmProvider(provider)).baseUrl;
  return stored || envValue(PROVIDER_ENV[provider].baseUrl);
}

/**
 * Default model config for a new project. Base URL precedence:
 * saved Settings base URL -> server environment base URL -> catalog default.
 */
export async function defaultProviderConfig(provider: ProviderId): Promise<ModelConfig> {
  const config = defaultModelConfig(provider);
  if (provider === 'demo') return config;
  const stored = await getStoredLlmProvider(provider);
  const baseUrl = stored.baseUrl || envValue(PROVIDER_ENV[provider].baseUrl);
  if (baseUrl) config.baseUrl = baseUrl;
  for (const key of Object.keys(stored.models) as Array<keyof SettingsModelDefaults>) {
    const value = stored.models[key];
    if (value) config[key] = value;
  }
  return config;
}

export async function getSettingsPayload(): Promise<SettingsPayload> {
  const providers = {} as Record<SettingsProviderId, SettingsProviderView>;
  for (const id of STORED_PROVIDER_IDS) {
    const info = PROVIDERS[id];
    const stored = await getStoredLlmProvider(id);
    const envKey = envValue(PROVIDER_ENV[id].key);
    const envBaseUrl = envValue(PROVIDER_ENV[id].baseUrl);
    const hasStoredKey = Boolean(stored.apiKey);
    const hasEnvKey = Boolean(envKey);
    const key = stored.apiKey || envKey;
    const baseUrl = stored.baseUrl || envBaseUrl || info.defaultBaseUrl;
    const baseUrlSource = stored.baseUrl ? 'settings' : envBaseUrl ? 'env' : 'default';
    const defaultModels: SettingsModelDefaults = { ...info.defaultModels };
    const configured = info.requiresBaseUrl ? Boolean(baseUrl) : info.keyRequired ? Boolean(key) : true;
    const missing: string[] = [];
    if (info.requiresBaseUrl && !baseUrl) missing.push('base URL');
    if (info.keyRequired && !key) missing.push('API key');

    providers[id] = {
      id: id as SettingsProviderId,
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
      baseUrlRequired: info.requiresBaseUrl,
      keyRequired: info.keyRequired,
      models: { ...defaultModels, ...stored.models },
      defaultModels,
      keyEnv: PROVIDER_ENV[id].key,
      baseUrlEnv: PROVIDER_ENV[id].baseUrl,
    };
  }
  return { providers };
}
