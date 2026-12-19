import type { ModelConfig, ProviderId } from '@/lib/types';
import { DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS } from './limits';

export type ProviderApi = 'demo' | 'openai-compatible' | 'anthropic' | 'ollama';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  description: string;
  api: ProviderApi;
  envKey: string | null;
  envBaseUrl: string | null;
  keyRequired: boolean;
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
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  demo: {
    id: 'demo',
    label: 'Demo writer',
    description: 'Offline story engine for exploring the full workflow. No AI model is called and cost is $0.',
    api: 'demo',
    envKey: null,
    envBaseUrl: null,
    keyRequired: false,
    requiresBaseUrl: false,
    defaultBaseUrl: '',
    defaultModels: {
      blueprintModel: 'demo-storyteller',
      writingModel: 'demo-storyteller',
      auditModel: 'demo-storyteller',
      memoryModel: 'demo-storyteller',
      inlineModel: 'demo-storyteller',
    },
    pricingNote: 'Free. Output is shorter than a live model (about 800–1,000 words per chapter).',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT models through the official OpenAI API.',
    api: 'openai-compatible',
    envKey: 'OPENAI_API_KEY',
    envBaseUrl: 'OPENAI_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModels: {
      blueprintModel: 'gpt-4.1',
      writingModel: 'gpt-4.1',
      auditModel: 'gpt-4.1-mini',
      memoryModel: 'gpt-4.1-mini',
      inlineModel: 'gpt-4.1-mini',
    },
    pricingNote: 'Estimated with the built-in price table; check your provider bill for exact costs.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude models through the Anthropic Messages API.',
    api: 'anthropic',
    envKey: 'ANTHROPIC_API_KEY',
    envBaseUrl: 'ANTHROPIC_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModels: {
      blueprintModel: 'claude-sonnet-4-5',
      writingModel: 'claude-sonnet-4-5',
      auditModel: 'claude-haiku-4-5',
      memoryModel: 'claude-haiku-4-5',
      inlineModel: 'claude-haiku-4-5',
    },
    pricingNote: 'Estimated with the built-in price table; check your provider bill for exact costs.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'Gemini models through Google AI Studio, using the OpenAI-compatible endpoint.',
    api: 'openai-compatible',
    envKey: 'GEMINI_API_KEY',
    envBaseUrl: 'GEMINI_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModels: {
      blueprintModel: 'gemini-2.5-pro',
      writingModel: 'gemini-2.5-pro',
      auditModel: 'gemini-2.5-flash',
      memoryModel: 'gemini-2.5-flash',
      inlineModel: 'gemini-2.5-flash',
    },
    pricingNote: 'Estimated with the built-in price table; check your Google AI bill for exact costs.',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    description: 'DeepSeek chat and reasoner models through the DeepSeek API.',
    api: 'openai-compatible',
    envKey: 'DEEPSEEK_API_KEY',
    envBaseUrl: 'DEEPSEEK_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModels: {
      blueprintModel: 'deepseek-chat',
      writingModel: 'deepseek-chat',
      auditModel: 'deepseek-chat',
      memoryModel: 'deepseek-chat',
      inlineModel: 'deepseek-chat',
    },
    pricingNote: 'Estimated with the built-in price table; check your DeepSeek bill for exact costs.',
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral AI',
    description: 'Mistral models through the Mistral API.',
    api: 'openai-compatible',
    envKey: 'MISTRAL_API_KEY',
    envBaseUrl: 'MISTRAL_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModels: {
      blueprintModel: 'mistral-large-latest',
      writingModel: 'mistral-large-latest',
      auditModel: 'mistral-small-latest',
      memoryModel: 'mistral-small-latest',
      inlineModel: 'mistral-small-latest',
    },
    pricingNote: 'Cost is not in the built-in price table, so estimates show $0; check your Mistral bill.',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    description: 'Fast open models on GroqCloud, using its OpenAI-compatible endpoint.',
    api: 'openai-compatible',
    envKey: 'GROQ_API_KEY',
    envBaseUrl: 'GROQ_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModels: {
      blueprintModel: 'llama-3.3-70b-versatile',
      writingModel: 'llama-3.3-70b-versatile',
      auditModel: 'llama-3.1-8b-instant',
      memoryModel: 'llama-3.1-8b-instant',
      inlineModel: 'llama-3.1-8b-instant',
    },
    pricingNote: 'Cost is not in the built-in price table, so estimates show $0; check your Groq bill.',
  },
  xai: {
    id: 'xai',
    label: 'xAI (Grok)',
    description: 'Grok models through the xAI API.',
    api: 'openai-compatible',
    envKey: 'XAI_API_KEY',
    envBaseUrl: 'XAI_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModels: {
      blueprintModel: 'grok-4',
      writingModel: 'grok-4',
      auditModel: 'grok-3-mini',
      memoryModel: 'grok-3-mini',
      inlineModel: 'grok-3-mini',
    },
    pricingNote: 'Cost is not in the built-in price table, so estimates show $0; check your xAI bill.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'One API key for models from many providers through OpenRouter.',
    api: 'openai-compatible',
    envKey: 'OPENROUTER_API_KEY',
    envBaseUrl: 'OPENROUTER_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModels: {
      blueprintModel: 'openai/gpt-4.1',
      writingModel: 'openai/gpt-4.1',
      auditModel: 'openai/gpt-4.1-mini',
      memoryModel: 'openai/gpt-4.1-mini',
      inlineModel: 'openai/gpt-4.1-mini',
    },
    pricingNote: 'Cost is not in the built-in price table for OpenRouter model IDs, so estimates show $0; check your OpenRouter bill.',
  },
  together: {
    id: 'together',
    label: 'Together AI',
    description: 'Open models through Together AI, using its OpenAI-compatible endpoint.',
    api: 'openai-compatible',
    envKey: 'TOGETHER_API_KEY',
    envBaseUrl: 'TOGETHER_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultModels: {
      blueprintModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      writingModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      auditModel: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
      memoryModel: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
      inlineModel: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
    },
    pricingNote: 'Cost is not in the built-in price table, so estimates show $0; check your Together AI bill.',
  },
  perplexity: {
    id: 'perplexity',
    label: 'Perplexity',
    description: 'Sonar models with built-in web search through the Perplexity API.',
    api: 'openai-compatible',
    envKey: 'PERPLEXITY_API_KEY',
    envBaseUrl: 'PERPLEXITY_BASE_URL',
    keyRequired: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.perplexity.ai',
    defaultModels: {
      blueprintModel: 'sonar-pro',
      writingModel: 'sonar-pro',
      auditModel: 'sonar',
      memoryModel: 'sonar',
      inlineModel: 'sonar',
    },
    pricingNote: 'Cost is not in the built-in price table, so estimates show $0; check your Perplexity bill.',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (local)',
    description: 'Run open models on your own machine. No API key is needed.',
    api: 'ollama',
    envKey: 'OLLAMA_API_KEY',
    envBaseUrl: 'OLLAMA_BASE_URL',
    keyRequired: false,
    requiresBaseUrl: false,
    defaultBaseUrl: 'http://localhost:11434',
    defaultModels: {
      blueprintModel: 'llama3.1:8b',
      writingModel: 'llama3.1:8b',
      auditModel: 'llama3.1:8b',
      memoryModel: 'llama3.1:8b',
      inlineModel: 'llama3.1:8b',
    },
    pricingNote: 'Local inference has no per-token cost.',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    description: 'Any /chat/completions endpoint: FreeAI, BytePlus ModelArk, OpenRouter, LiteLLM, vLLM, and others.',
    api: 'openai-compatible',
    envKey: 'CUSTOM_LLM_API_KEY',
    envBaseUrl: 'CUSTOM_LLM_BASE_URL',
    keyRequired: false,
    requiresBaseUrl: true,
    defaultBaseUrl: '',
    defaultModels: {
      blueprintModel: 'your-model-name',
      writingModel: 'your-model-name',
      auditModel: 'your-model-name',
      memoryModel: 'your-model-name',
      inlineModel: 'your-model-name',
    },
    pricingNote: 'Custom endpoints report token counts; cost is $0 unless the model is in the built-in price table.',
  },
};

export const PROVIDER_LIST: ProviderInfo[] = [
  PROVIDERS.demo,
  PROVIDERS.openai,
  PROVIDERS.anthropic,
  PROVIDERS.gemini,
  PROVIDERS.deepseek,
  PROVIDERS.mistral,
  PROVIDERS.groq,
  PROVIDERS.xai,
  PROVIDERS.openrouter,
  PROVIDERS.together,
  PROVIDERS.perplexity,
  PROVIDERS.ollama,
  PROVIDERS.custom,
];

export function defaultModelConfig(provider: ProviderId, baseUrl?: string): ModelConfig {
  const info = PROVIDERS[provider] ?? PROVIDERS.demo;
  return {
    provider: info.id,
    baseUrl: baseUrl ?? (provider === 'demo' ? '' : info.defaultBaseUrl),
    ...info.defaultModels,
    writingTemperature: 0.8,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  };
}

export const GENRES = [
  'Fantasy',
  'Sci-Fi',
  'Thriller',
  'Romance',
  'Mystery',
  'Horror',
  'Historical',
  'Literary Fiction',
  'Young Adult',
  'Non-Fiction',
] as const;

export const SUB_GENRES: Record<string, string[]> = {
  Fantasy: ['Epic Fantasy', 'Dark Fantasy', 'Urban Fantasy', 'Cozy Fantasy', 'Portal Fantasy', 'Romantasy'],
  'Sci-Fi': ['Space Opera', 'Cyberpunk', 'Time Travel', 'First Contact', 'Climate Fiction', 'Hard Sci-Fi'],
  Thriller: ['Psychological Thriller', 'Legal Thriller', 'Techno-Thriller', 'Espionage', 'Domestic Suspense'],
  Romance: ['Contemporary Romance', 'Historical Romance', 'Enemies to Lovers', 'Slow Burn', 'Second Chance'],
  Mystery: ['Cozy Mystery', 'Detective Procedural', 'Locked Room', 'Historical Mystery', 'Amateur Sleuth'],
  Horror: ['Gothic Horror', 'Psychological Horror', 'Folk Horror', 'Cosmic Horror', 'Supernatural Suspense'],
  Historical: ['Regency', 'World War II', 'Ancient World', 'Gilded Age', 'Post-Colonial', 'Renaissance'],
  'Literary Fiction': ['Family Saga', 'Coming of Age', 'Magical Realism', 'Social Novel', 'Experimental'],
  'Young Adult': ['YA Fantasy', 'YA Contemporary', 'YA Romance', 'YA Sci-Fi', 'YA Mystery'],
  'Non-Fiction': ['Narrative History', 'Memoir', 'Long-form Journalism', 'Popular Science', 'True Crime'],
};

export const TONES = [
  'Dark & Gritty',
  'Suspenseful',
  'Lyrical & Atmospheric',
  'Witty & Fast-Paced',
  'Epic & Sweeping',
  'Cozy & Warm',
  'Hopeful & Uplifting',
  'Melancholic',
];

export const POV_OPTIONS = [
  { value: '1st', label: 'First person', hint: '“I walked into the room…”' },
  { value: '3rd limited', label: 'Third person limited', hint: 'One viewpoint at a time' },
  { value: '3rd omniscient', label: 'Third person omniscient', hint: 'The narrator knows all' },
] as const;

export const TENSE_OPTIONS = [
  { value: 'past', label: 'Past tense', hint: '“The door opened.”' },
  { value: 'present', label: 'Present tense', hint: '“The door opens.”' },
] as const;

export const LENGTH_PRESETS = [
  { id: 'novella', label: 'Novella', chapters: 10, blurb: 'A tight, complete arc' },
  { id: 'novel', label: 'Novel', chapters: 25, blurb: 'The classic full-length form' },
  { id: 'epic', label: 'Epic', chapters: 50, blurb: 'A sprawling multi-thread saga' },
] as const;

export const WORD_PRESETS = [2000, 3000, 3500];

export const LORE_CATEGORY_META = {
  fact: { label: 'Fact', color: '#4c6b8a' },
  object: { label: 'Object', color: '#a56a2a' },
  event: { label: 'Event', color: '#8b3f5c' },
  location: { label: 'Location', color: '#3f7a5a' },
  rule: { label: 'Rule', color: '#62548a' },
} as const;
