import type { ModelConfig, ProviderId } from '@/lib/types';

export interface ProviderInfo {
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
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  demo: {
    id: 'demo',
    label: 'Demo writer',
    description: 'Offline story engine for exploring the full workflow. No AI model is called and cost is $0.',
    envKey: null,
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
    envKey: 'OPENAI_API_KEY',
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
    envKey: 'ANTHROPIC_API_KEY',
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
  ollama: {
    id: 'ollama',
    label: 'Ollama (local)',
    description: 'Run open models on your own machine. No API key is needed.',
    envKey: null,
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
    description: 'Any /chat/completions endpoint: BytePlus ModelArk, OpenRouter, LiteLLM, vLLM, and others.',
    envKey: 'CUSTOM_LLM_API_KEY',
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
    maxOutputTokens: 16000,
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
