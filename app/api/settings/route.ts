import { z } from 'zod';
import { ApiError, handleRouteError, jsonOk, readJson } from '@/lib/api/helpers';
import {
  clearStoredLlmKey,
  getStoredLlmProvider,
  isStoredProviderId,
  saveStoredLlmProvider,
  type StoredModelDefaults,
} from '@/lib/db/settings';
import { envValue, getSettingsPayload, PROVIDER_ENV } from '@/lib/llm/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const modelName = (label: string) => z.string().trim().min(1, `${label} is required.`).max(200);
const settingsUpdateSchema = z.object({
  provider: z.enum(['custom', 'openai', 'anthropic', 'ollama']),
  apiKey: z.string().trim().max(500).optional(),
  baseUrl: z.string().trim().max(800).optional(),
  models: z
    .object({
      blueprintModel: modelName('Blueprint model').optional(),
      writingModel: modelName('Writing model').optional(),
      auditModel: modelName('Audit model').optional(),
      memoryModel: modelName('Memory model').optional(),
      inlineModel: modelName('Inline model').optional(),
    })
    .optional(),
});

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

export async function GET(): Promise<Response> {
  try {
    return jsonOk({ settings: getSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const parsed = settingsUpdateSchema.parse(await readJson(request));

    if (parsed.apiKey && /\s/.test(parsed.apiKey)) {
      throw new ApiError(400, 'API key must not contain spaces or line breaks.');
    }

    const current = getStoredLlmProvider(parsed.provider);
    const nextBaseUrl = parsed.baseUrl !== undefined ? normalizeBaseUrl(parsed.baseUrl) : undefined;

    if (parsed.provider === 'custom') {
      const effectiveBaseUrl =
        nextBaseUrl !== undefined
          ? nextBaseUrl
          : current.baseUrl || envValue(PROVIDER_ENV.custom.baseUrl);
      if (!effectiveBaseUrl) {
        throw new ApiError(400, 'Base URL is required for an OpenAI-compatible endpoint.');
      }
    }

    const models: StoredModelDefaults = {};
    if (parsed.models) {
      if (parsed.models.blueprintModel !== undefined) models.blueprintModel = parsed.models.blueprintModel;
      if (parsed.models.writingModel !== undefined) models.writingModel = parsed.models.writingModel;
      if (parsed.models.auditModel !== undefined) models.auditModel = parsed.models.auditModel;
      if (parsed.models.memoryModel !== undefined) models.memoryModel = parsed.models.memoryModel;
      if (parsed.models.inlineModel !== undefined) models.inlineModel = parsed.models.inlineModel;
    }

    saveStoredLlmProvider(parsed.provider, {
      // Blank means "keep the saved key"; only a non-empty value replaces it.
      apiKey: parsed.apiKey || undefined,
      baseUrl: nextBaseUrl,
      models: parsed.models ? models : undefined,
    });

    return jsonOk({ ok: true, settings: getSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const provider = new URL(request.url).searchParams.get('provider') || '';
    if (!isStoredProviderId(provider)) {
      throw new ApiError(400, 'Choose a provider to clear (custom, openai, anthropic, or ollama).');
    }
    clearStoredLlmKey(provider);
    return jsonOk({ ok: true, settings: getSettingsPayload() });
  } catch (error) {
    return handleRouteError(error);
  }
}
