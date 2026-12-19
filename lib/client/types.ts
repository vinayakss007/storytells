import type { ModelConfig, ProviderId } from '@/lib/types';

export interface ClientProvider {
  id: ProviderId;
  label: string;
  description: string;
  envKey: string | null;
  optionalKey?: boolean;
  requiresBaseUrl: boolean;
  defaultBaseUrl: string;
  defaultModels: {
    blueprintModel: string;
    writingModel: string;
    auditModel: string;
    memoryModel: string;
    inlineModel: string;
  };
  pricingNote: string;
  configured: boolean;
  missing: string[];
  availabilityNote: string;
}

export type SettingsProviderId = Exclude<ProviderId, 'demo'>;

export interface SettingsModelDefaults {
  blueprintModel: string;
  writingModel: string;
  auditModel: string;
  memoryModel: string;
  inlineModel: string;
}

export interface SettingsProviderView {
  id: SettingsProviderId;
  label: string;
  description: string;
  configured: boolean;
  missing: string[];
  hasStoredKey: boolean;
  hasEnvKey: boolean;
  keyHint: string | null;
  keySource: 'settings' | 'env' | null;
  baseUrl: string;
  baseUrlSource: 'settings' | 'env' | 'default';
  baseUrlRequired: boolean;
  keyRequired: boolean;
  models: SettingsModelDefaults;
  defaultModels: SettingsModelDefaults;
  keyEnv: string;
  baseUrlEnv: string;
}

export interface SettingsPayload {
  providers: Record<SettingsProviderId, SettingsProviderView>;
}

export type SearchProviderId = 'wikipedia' | 'tavily' | 'brave' | 'novada';

export interface SearchProviderView {
  id: SearchProviderId;
  label: string;
  description: string;
  keyRequired: boolean;
  envKey: string | null;
  hasStoredKey: boolean;
  hasEnvKey: boolean;
  keyHint: string | null;
  keySource: 'settings' | 'env' | null;
  configured: boolean;
}

export interface SearchSettingsPayload {
  provider: SearchProviderId;
  providers: Record<SearchProviderId, SearchProviderView>;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface ClientConfig {
  defaultProvider: ProviderId;
  defaultConfig: ModelConfig;
  providers: ClientProvider[];
  genres: string[];
  subGenres: Record<string, string[]>;
  tones: string[];
  povOptions: Array<{ value: string; label: string; hint: string }>;
  tenseOptions: Array<{ value: string; label: string; hint: string }>;
  lengthPresets: Array<{ id: string; label: string; chapters: number; blurb: string }>;
  wordPresets: number[];
}
