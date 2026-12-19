import { NextResponse } from 'next/server';
import {
  GENRES,
  LENGTH_PRESETS,
  PROVIDER_LIST,
  POV_OPTIONS,
  SUB_GENRES,
  TENSE_OPTIONS,
  TONES,
  WORD_PRESETS,
} from '@/lib/llm/catalog';
import { getProviderAvailability } from '@/lib/llm/providers';
import { resolveDefaultProvider } from '@/lib/api/validation';
import { defaultProviderConfig, envValue, PROVIDER_ENV } from '@/lib/llm/settings';
import { getStoredLlmProvider } from '@/lib/db/settings';
import type { SettingsModelDefaults } from '@/lib/client/types';
import type { ProviderId } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function storedProviderDefaults(
  provider: ProviderId,
): Promise<{ baseUrl: string; models: Partial<SettingsModelDefaults> }> {
  if (provider === 'demo') return { baseUrl: '', models: {} };
  const stored = await getStoredLlmProvider(provider);
  return {
    baseUrl: stored.baseUrl || envValue(PROVIDER_ENV[provider].baseUrl),
    models: stored.models,
  };
}

export async function GET(): Promise<NextResponse> {
  const availability = await getProviderAvailability();
  const defaultProvider = await resolveDefaultProvider();
  const storedByProvider = await Promise.all(PROVIDER_LIST.map((provider) => storedProviderDefaults(provider.id)));
  return NextResponse.json({
    defaultProvider,
    defaultConfig: await defaultProviderConfig(defaultProvider),
    providers: PROVIDER_LIST.map((provider, index) => {
      const status = availability.find((a) => a.id === provider.id);
      const stored = storedByProvider[index];
      return {
        ...provider,
        // Saved Settings values fill the wizard for new projects; each project can still override them.
        defaultBaseUrl: stored.baseUrl || provider.defaultBaseUrl,
        defaultModels: { ...provider.defaultModels, ...stored.models },
        configured: status?.configured ?? false,
        missing: status?.missing ?? [],
        availabilityNote: status?.note ?? '',
      };
    }),
    genres: GENRES,
    subGenres: SUB_GENRES,
    tones: TONES,
    povOptions: POV_OPTIONS,
    tenseOptions: TENSE_OPTIONS,
    lengthPresets: LENGTH_PRESETS,
    wordPresets: WORD_PRESETS,
  });
}
