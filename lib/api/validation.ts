import { z } from 'zod';
import { PROVIDERS } from '@/lib/llm/catalog';
import {
  blueprintCharacterSchema,
  chapterBeatSchema,
  plotOutlineSchema,
  storyBibleSchema,
} from '@/lib/llm/schemas';
import { getProviderAvailability, resolveBaseUrl } from '@/lib/llm/providers';
import { defaultProviderConfig, envValue, PROVIDER_ENV } from '@/lib/llm/settings';
import { getStoredLlmProvider, STORED_PROVIDER_IDS } from '@/lib/db/settings';
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_CONTEXT_WINDOW,
  MAX_OUTPUT_TOKENS,
  MAX_TARGET_CHAPTERS,
  MAX_WORDS_PER_CHAPTER,
  MIN_OUTPUT_TOKENS,
} from '@/lib/llm/limits';
import type { ModelConfig, ProviderId } from '@/lib/types';
import { ApiError } from './helpers';

export const providerSchema = z.enum([
  'demo',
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
  'custom',
]);

export const modelConfigSchema = z.object({
  provider: providerSchema,
  baseUrl: z.string().trim().max(800).optional(),
  blueprintModel: z.string().trim().min(1).max(200),
  writingModel: z.string().trim().min(1).max(200),
  auditModel: z.string().trim().min(1).max(200),
  memoryModel: z.string().trim().min(1).max(200),
  inlineModel: z.string().trim().min(1).max(200).optional(),
  writingTemperature: z.coerce.number().min(0.75).max(0.85).optional(),
  contextWindow: z.coerce.number().int().min(MIN_OUTPUT_TOKENS).max(MAX_CONTEXT_WINDOW).optional(),
  maxOutputTokens: z.coerce.number().int().min(MIN_OUTPUT_TOKENS).max(MAX_OUTPUT_TOKENS).optional(),
});

export async function resolveDefaultProvider(): Promise<ProviderId> {
  const raw = (process.env.DEFAULT_PROVIDER || '').trim().toLowerCase();
  if (raw) {
    const provider = raw in PROVIDERS ? (raw as ProviderId) : 'demo';
    if (provider === 'demo' || provider === 'ollama') return provider;
    // A provider counts as available when a key (or, for OpenAI-compatible, a base URL)
    // is saved in Settings or present in the server environment.
    const status = (await getProviderAvailability()).find((item) => item.id === provider);
    return status?.configured ? provider : 'demo';
  }
  // No explicit default: use a live provider saved in Settings, then a provider
  // configured through server environment variables, so new projects and the
  // one-prompt quick start run without choosing an engine. Otherwise use Demo.
  for (const id of STORED_PROVIDER_IDS) {
    const stored = await getStoredLlmProvider(id);
    if (id === 'custom' || id === 'ollama') {
      if (stored.baseUrl) return id;
    } else if (stored.apiKey) {
      return id;
    }
  }
  const availability = await getProviderAvailability();
  for (const id of STORED_PROVIDER_IDS) {
    if (id === 'ollama') {
      // Do not select a local Ollama endpoint unless one was explicitly configured.
      if (envValue(PROVIDER_ENV.ollama.baseUrl)) return 'ollama';
      continue;
    }
    if (availability.find((item) => item.id === id)?.configured) return id;
  }
  return 'demo';
}

export async function defaultConfigForRequest(): Promise<ModelConfig> {
  return defaultProviderConfig(await resolveDefaultProvider());
}

export async function validateModelConfig(config: ModelConfig): Promise<ModelConfig> {
  if (config.provider === 'custom' && !(await resolveBaseUrl(config))) {
    throw new ApiError(400, 'A custom OpenAI-compatible provider needs a base URL (for example https://your-endpoint/v1).');
  }
  const contextWindow = config.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  const maxOutputTokens = config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  if (maxOutputTokens > contextWindow) {
    throw new ApiError(400, 'Max output tokens cannot be larger than the context window.');
  }
  return {
    ...config,
    baseUrl: (config.baseUrl || '').trim(),
    writingTemperature: config.writingTemperature ?? 0.8,
    contextWindow,
    maxOutputTokens,
  };
}

export const createProjectSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  genre: z.string().trim().min(1, 'Genre is required').max(60),
  subGenre: z.string().trim().max(80).optional().default(''),
  tone: z.string().trim().max(80).optional().default(''),
  pov: z.enum(['1st', '3rd limited', '3rd omniscient']),
  tense: z.enum(['past', 'present']),
  premise: z.string().trim().min(10, 'Premise must be at least 10 characters').max(5000),
  targetChapters: z.coerce.number().int().min(1).max(MAX_TARGET_CHAPTERS),
  wordsPerChapter: z.coerce.number().int().min(300).max(MAX_WORDS_PER_CHAPTER),
  modelConfig: modelConfigSchema.optional(),
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  premise: z.string().trim().min(10).max(5000).optional(),
  notes: z.string().trim().max(20000).optional(),
  modelConfig: modelConfigSchema.optional(),
});

export const brainstormRequestSchema = z.object({
  genre: z.string().trim().min(1).max(60),
  subGenre: z.string().trim().max(80).optional().default(''),
  tone: z.string().trim().max(80).optional().default(''),
  title: z.string().trim().max(160).optional(),
  seedIdea: z.string().trim().max(2000).optional(),
  modelConfig: modelConfigSchema.optional(),
});

export const blueprintDraftSchema = z
  .object({
    story_bible: storyBibleSchema,
    plot_outline: plotOutlineSchema,
    characters: z.array(blueprintCharacterSchema.extend({ id: z.string().optional() })).min(2).max(12),
    chapter_beats: z.array(chapterBeatSchema.extend({ id: z.string().optional() })),
  })
  .superRefine((value, ctx) => {
    const names = new Set(value.characters.map((c) => c.name.trim().toLowerCase()));
    if (names.size !== value.characters.length) {
      ctx.addIssue({ code: 'custom', path: ['characters'], message: 'Character names must be unique' });
    }
    if (!value.characters.some((c) => c.role === 'protagonist')) {
      ctx.addIssue({ code: 'custom', path: ['characters'], message: 'At least one character must be the protagonist' });
    }
    value.chapter_beats.forEach((beat, index) => {
      if (beat.chapter_number !== index + 1) {
        ctx.addIssue({ code: 'custom', path: ['chapter_beats', index, 'chapter_number'], message: `Chapter numbers must be consecutive; expected ${index + 1}` });
      }
      if (!names.has(beat.pov_character.trim().toLowerCase())) {
        ctx.addIssue({ code: 'custom', path: ['chapter_beats', index, 'pov_character'], message: `POV "${beat.pov_character}" is not a character in the cast` });
      }
    });
    value.characters.forEach((character, ci) => {
      (character.relationships || []).forEach((rel, ri) => {
        if (!names.has(rel.name.trim().toLowerCase())) {
          ctx.addIssue({ code: 'custom', path: ['characters', ci, 'relationships', ri, 'name'], message: `Relationship target "${rel.name}" must be in the cast` });
        }
      });
    });
  });

export const storyBibleUpdateSchema = storyBibleSchema;

export const characterPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    role: z.enum(['protagonist', 'antagonist', 'supporting']).optional(),
    personality: z.string().trim().max(4000).optional(),
    coreDesire: z.string().trim().max(4000).optional(),
    fatalFlaw: z.string().trim().max(4000).optional(),
    secret: z.string().trim().max(4000).optional(),
    voiceAndSpeechPattern: z.string().trim().max(4000).optional(),
    arcBeginning: z.string().trim().max(4000).optional(),
    arcTurningPoint: z.string().trim().max(4000).optional(),
    arcClimax: z.string().trim().max(4000).optional(),
    arcResolution: z.string().trim().max(4000).optional(),
    currentLocation: z.string().trim().max(600).optional(),
    currentPhysicalState: z.string().trim().max(2000).optional(),
    currentEmotionalState: z.string().trim().max(2000).optional(),
    currentKnowledge: z.array(z.string().trim().min(1).max(2000)).max(200).optional(),
    inventory: z.array(z.string().trim().min(1).max(500)).max(100).optional(),
    relationships: z.array(z.object({ name: z.string().trim().min(1).max(160), relationship: z.string().trim().min(1).max(1000) })).max(50).optional(),
    isAlive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No character fields to update' });

export const threadCreateSchema = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().min(1).max(4000),
  introducedInChapter: z.coerce.number().int().min(1).max(200).optional(),
  targetResolutionChapter: z.coerce.number().int().min(1).max(200).nullable().optional(),
});

export const threadPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(240).optional(),
    description: z.string().trim().min(1).max(4000).optional(),
    targetResolutionChapter: z.coerce.number().int().min(1).max(200).nullable().optional(),
    status: z.enum(['open', 'escalating', 'resolved']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No thread fields to update' });

export const loreCreateSchema = z.object({
  category: z.enum(['fact', 'object', 'event', 'location', 'rule']),
  title: z.string().trim().min(1).max(240),
  details: z.string().trim().min(1).max(4000),
  firstIntroducedChapter: z.coerce.number().int().min(1).max(200).nullable().optional(),
});

export const lorePatchSchema = z
  .object({
    category: z.enum(['fact', 'object', 'event', 'location', 'rule']).optional(),
    title: z.string().trim().min(1).max(240).optional(),
    details: z.string().trim().min(1).max(4000).optional(),
    firstIntroducedChapter: z.coerce.number().int().min(1).max(200).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No lore fields to update' });

export const chapterPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().max(2_000_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No chapter fields to update' });

export const writeRequestSchema = z.object({
  mode: z.enum(['write', 'regenerate']).optional().default('write'),
  instructions: z.string().trim().max(2000).optional(),
});

export const inlineEditRequestSchema = z.object({
  action: z.enum(['rewrite', 'expand', 'deepen-dialogue', 'fix-pacing', 'change-tone']),
  selectedText: z.string().min(1, 'Select some text in the chapter first').max(12000),
  before: z.string().max(6000).optional(),
  after: z.string().max(6000).optional(),
  tone: z.string().trim().max(200).optional(),
});

export const jobActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'stop']),
});

export const brainstormSeedConfig = async (
  config: z.infer<typeof modelConfigSchema> | undefined,
): Promise<ModelConfig> => {
  if (!config) return defaultConfigForRequest();
  return validateModelConfig(config as ModelConfig);
};
