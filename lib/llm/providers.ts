import type { ModelConfig, ProviderId } from '@/lib/types';
import { estimateTokens } from './pricing';
import { getStoredLlmProvider, type StoredProviderId } from '@/lib/db/settings';
import { providerApiKey, providerBaseUrlOverride } from './settings';

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderRequest {
  config: ModelConfig;
  model: string;
  messages: ProviderMessage[];
  temperature: number;
  maxTokens: number;
  stream: boolean;
  onToken?: (text: string) => void;
  signal?: AbortSignal;
}

export interface ProviderResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export class LLMError extends Error {
  status?: number;
  code: string;
  retryable: boolean;

  constructor(message: string, options: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message);
    this.name = 'LLMError';
    this.status = options.status;
    this.code = options.code ?? 'llm_error';
    this.retryable = options.retryable ?? false;
  }
}

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function env(name: string): string {
  return (process.env[name] || '').trim();
}

export function resolveBaseUrl(config: ModelConfig): string {
  switch (config.provider) {
    case 'openai':
      return trimSlash(config.baseUrl || providerBaseUrlOverride('openai') || 'https://api.openai.com/v1');
    case 'anthropic':
      return trimSlash(config.baseUrl || providerBaseUrlOverride('anthropic') || 'https://api.anthropic.com');
    case 'ollama':
      return trimSlash(config.baseUrl || providerBaseUrlOverride('ollama') || 'http://localhost:11434');
    case 'custom':
      return trimSlash(config.baseUrl || providerBaseUrlOverride('custom') || '');
    default:
      return '';
  }
}

function requireApiKey(config: ModelConfig): string {
  if (config.provider === 'openai') {
    const key = providerApiKey('openai');
    if (!key) {
      throw new LLMError('OpenAI API key is not set. Add it on the Settings page, or set OPENAI_API_KEY on the server.', {
        code: 'config',
      });
    }
    return key;
  }
  if (config.provider === 'anthropic') {
    const key = providerApiKey('anthropic');
    if (!key) {
      throw new LLMError('Anthropic API key is not set. Add it on the Settings page, or set ANTHROPIC_API_KEY on the server.', {
        code: 'config',
      });
    }
    return key;
  }
  if (config.provider === 'custom') {
    if (!resolveBaseUrl(config)) {
      throw new LLMError(
        'This project uses an OpenAI-compatible provider but has no base URL. Add the base URL on the Settings page or in the project AI settings.',
        { code: 'config' },
      );
    }
    // Keys are optional for OpenAI-compatible endpoints that run locally without auth.
    return providerApiKey('custom');
  }
  return '';
}

async function readResponseError(provider: string, response: Response): Promise<LLMError> {
  let detail = '';
  try {
    const text = await response.text();
    try {
      const json = JSON.parse(text);
      detail = json?.error?.message || json?.message || json?.error || text;
    } catch {
      detail = text;
    }
  } catch {
    detail = '';
  }
  detail = String(detail || response.statusText || 'Unknown error')
    .replace(/\s+/g, ' ')
    .slice(0, 600);
  const retryable = response.status === 408 || response.status === 409 || response.status === 429 || response.status >= 500;
  return new LLMError(`${provider} request failed (${response.status}): ${detail}`, {
    status: response.status,
    code: 'provider_error',
    retryable,
  });
}

function joinText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

async function readLines(
  body: ReadableStream<Uint8Array> | null,
  onLine: (line: string) => void,
): Promise<void> {
  if (!body) throw new LLMError('The provider returned an empty stream.', { code: 'provider_error', retryable: true });
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
        buffer = buffer.slice(newlineIndex + 1);
        onLine(line);
        newlineIndex = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.replace(/\r/g, '').split('\n')) onLine(line);
    }
  } finally {
    reader.releaseLock();
  }
}

function messagesToText(messages: ProviderMessage[]): string {
  return messages.map((m) => m.content).join('\n');
}

// ---------------------------------------------------------------------------
// OpenAI-compatible (OpenAI + custom)
// ---------------------------------------------------------------------------

async function callOpenAICompatible(request: ProviderRequest, providerLabel: string): Promise<ProviderResponse> {
  const key = requireApiKey(request.config);
  const base = resolveBaseUrl(request.config);
  if (!base) throw new LLMError('No base URL is configured for the custom provider. Add it on the Settings page.', { code: 'config' });
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const wantsStream = request.stream && Boolean(request.onToken);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        stream: wantsStream,
      }),
      signal: request.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new LLMError(`${providerLabel} could not be reached: ${(error as Error).message}`, {
      code: 'network',
      retryable: true,
    });
  }
  if (!response.ok) throw await readResponseError(providerLabel, response);

  const estimatedInput = estimateTokens(messagesToText(request.messages));

  if (!wantsStream) {
    const json = (await response.json()) as any;
    const text = joinText(json?.choices?.[0]?.message?.content ?? '');
    if (!text) {
      throw new LLMError(`${providerLabel} returned an empty response. Try again or choose another model.`, {
        code: 'provider_error',
        retryable: true,
      });
    }
    return {
      text,
      inputTokens: Number(json?.usage?.prompt_tokens ?? estimatedInput),
      outputTokens: Number(json?.usage?.completion_tokens ?? estimateTokens(text)),
    };
  }

  let full = '';
  let inputTokens = 0;
  let outputTokens = 0;
  await readLines(response.body, (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const json = JSON.parse(data);
      if (json?.usage) {
        inputTokens = Number(json.usage.prompt_tokens || inputTokens);
        outputTokens = Number(json.usage.completion_tokens || outputTokens);
      }
      const choice = json?.choices?.[0];
      const delta = joinText(choice?.delta?.content ?? choice?.text ?? '');
      if (delta) {
        full += delta;
        request.onToken?.(delta);
      }
    } catch {
      // Ignore keep-alive comments or partial provider chunks.
    }
  });
  if (!full.trim()) {
    throw new LLMError(`${providerLabel} returned an empty stream.`, { code: 'provider_error', retryable: true });
  }
  return {
    text: full,
    inputTokens: inputTokens || estimatedInput,
    outputTokens: outputTokens || estimateTokens(full),
  };
}

// ---------------------------------------------------------------------------
// Anthropic Messages API
// ---------------------------------------------------------------------------

async function callAnthropic(request: ProviderRequest): Promise<ProviderResponse> {
  const key = requireApiKey(request.config);
  const base = resolveBaseUrl(request.config);
  const url = base.endsWith('/v1') ? `${base}/messages` : `${base}/v1/messages`;
  const wantsStream = request.stream && Boolean(request.onToken);
  const system = request.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const conversation = request.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxTokens,
        temperature: Math.min(1, Math.max(0, request.temperature)),
        system: system || undefined,
        messages: conversation,
        stream: wantsStream,
      }),
      signal: request.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new LLMError(`Anthropic could not be reached: ${(error as Error).message}`, {
      code: 'network',
      retryable: true,
    });
  }
  if (!response.ok) throw await readResponseError('Anthropic', response);

  const estimatedInput = estimateTokens(messagesToText(request.messages));

  if (!wantsStream) {
    const json = (await response.json()) as any;
    const text = joinText(json?.content ?? []);
    if (!text) {
      throw new LLMError('Anthropic returned an empty response. Try again or choose another model.', {
        code: 'provider_error',
        retryable: true,
      });
    }
    return {
      text,
      inputTokens: Number(json?.usage?.input_tokens ?? estimatedInput),
      outputTokens: Number(json?.usage?.output_tokens ?? estimateTokens(text)),
    };
  }

  let full = '';
  let inputTokens = 0;
  let outputTokens = 0;
  await readLines(response.body, (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data) return;
    try {
      const json = JSON.parse(data);
      if (json.type === 'message_start' && json.message?.usage) {
        inputTokens = Number(json.message.usage.input_tokens || inputTokens);
      }
      if (json.type === 'message_delta' && json.usage) {
        outputTokens = Number(json.usage.output_tokens || outputTokens);
      }
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && typeof json.delta.text === 'string') {
        full += json.delta.text;
        request.onToken?.(json.delta.text);
      }
      if (json.type === 'error') {
        throw new LLMError(`Anthropic stream error: ${json.error?.message || 'unknown error'}`, {
          code: 'provider_error',
          retryable: true,
        });
      }
    } catch (error) {
      if (error instanceof LLMError) throw error;
    }
  });
  if (!full.trim()) {
    throw new LLMError('Anthropic returned an empty stream.', { code: 'provider_error', retryable: true });
  }
  return {
    text: full,
    inputTokens: inputTokens || estimatedInput,
    outputTokens: outputTokens || estimateTokens(full),
  };
}

// ---------------------------------------------------------------------------
// Ollama native /api/chat
// ---------------------------------------------------------------------------

async function callOllama(request: ProviderRequest): Promise<ProviderResponse> {
  const base = resolveBaseUrl(request.config);
  if (!base) throw new LLMError('OLLAMA_BASE_URL is empty.', { code: 'config' });
  const url = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  const wantsStream = request.stream && Boolean(request.onToken);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const ollamaKey = providerApiKey('ollama');
  if (ollamaKey) headers.Authorization = `Bearer ${ollamaKey}`;
  const numCtx = Number(env('OLLAMA_NUM_CTX') || 16384);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        stream: wantsStream,
        options: {
          temperature: request.temperature,
          num_predict: request.maxTokens,
          num_ctx: Number.isFinite(numCtx) && numCtx > 0 ? numCtx : 16384,
        },
      }),
      signal: request.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new LLMError(
      `Ollama could not be reached at ${base}. Make sure Ollama is running and the model is pulled (${request.model}).`,
      { code: 'network', retryable: true },
    );
  }
  if (!response.ok) throw await readResponseError('Ollama', response);

  const estimatedInput = estimateTokens(messagesToText(request.messages));

  if (!wantsStream) {
    const json = (await response.json()) as any;
    if (json?.error) {
      throw new LLMError(`Ollama error: ${json.error}`, { code: 'provider_error' });
    }
    const text = String(json?.message?.content ?? '');
    if (!text) {
      throw new LLMError('Ollama returned an empty response. Make sure the model is pulled and supports chat.', {
        code: 'provider_error',
        retryable: true,
      });
    }
    return {
      text,
      inputTokens: Number(json?.prompt_eval_count ?? estimatedInput),
      outputTokens: Number(json?.eval_count ?? estimateTokens(text)),
    };
  }

  let full = '';
  let inputTokens = 0;
  let outputTokens = 0;
  await readLines(response.body, (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const json = JSON.parse(trimmed);
      if (json?.error) {
        throw new LLMError(`Ollama error: ${json.error}`, { code: 'provider_error' });
      }
      const delta = String(json?.message?.content ?? '');
      if (delta) {
        full += delta;
        request.onToken?.(delta);
      }
      if (json?.done) {
        inputTokens = Number(json.prompt_eval_count || inputTokens);
        outputTokens = Number(json.eval_count || outputTokens);
      }
    } catch (error) {
      if (error instanceof LLMError) throw error;
      // Ignore malformed keep-alive lines.
    }
  });
  if (!full.trim()) {
    throw new LLMError('Ollama returned an empty stream.', { code: 'provider_error', retryable: true });
  }
  return {
    text: full,
    inputTokens: inputTokens || estimatedInput,
    outputTokens: outputTokens || estimateTokens(full),
  };
}

export async function invokeProvider(request: ProviderRequest): Promise<ProviderResponse> {
  switch (request.config.provider) {
    case 'openai':
      return callOpenAICompatible(request, 'OpenAI');
    case 'custom':
      return callOpenAICompatible(request, 'Custom provider');
    case 'anthropic':
      return callAnthropic(request);
    case 'ollama':
      return callOllama(request);
    default:
      throw new LLMError('The demo provider is handled by the local demo engine.', { code: 'config' });
  }
}

export interface ProviderAvailability {
  id: ProviderId;
  configured: boolean;
  missing: string[];
  envBaseUrl: string;
  requiresBaseUrl: boolean;
  note: string;
}

export function getProviderAvailability(): ProviderAvailability[] {
  const notes = (provider: StoredProviderId, hasKey: boolean): string => {
    const stored = getStoredLlmProvider(provider);
    if (provider === 'custom') {
      const baseUrl = stored.baseUrl || env('CUSTOM_LLM_BASE_URL');
      if (!baseUrl) return 'Add base URL in Settings';
      if (stored.apiKey) return 'Saved in Settings';
      if (hasKey) return 'Key detected';
      return 'Endpoint saved · key optional';
    }
    if (provider === 'ollama') return stored.baseUrl ? 'Endpoint saved in Settings' : 'Local endpoint (no key needed)';
    if (stored.apiKey) return 'Key saved in Settings';
    if (hasKey) return 'Key detected';
    return provider === 'openai' ? 'Add key in Settings' : 'Add key in Settings';
  };
  const openaiKey = providerApiKey('openai');
  const anthropicKey = providerApiKey('anthropic');
  const customBaseUrl = providerBaseUrlOverride('custom');
  return [
    { id: 'demo', configured: true, missing: [], envBaseUrl: '', requiresBaseUrl: false, note: 'No key needed' },
    {
      id: 'openai',
      configured: Boolean(openaiKey),
      missing: openaiKey ? [] : ['OpenAI API key'],
      envBaseUrl: providerBaseUrlOverride('openai') || 'https://api.openai.com/v1',
      requiresBaseUrl: false,
      note: notes('openai', Boolean(openaiKey)),
    },
    {
      id: 'anthropic',
      configured: Boolean(anthropicKey),
      missing: anthropicKey ? [] : ['Anthropic API key'],
      envBaseUrl: providerBaseUrlOverride('anthropic') || 'https://api.anthropic.com',
      requiresBaseUrl: false,
      note: notes('anthropic', Boolean(anthropicKey)),
    },
    {
      id: 'ollama',
      configured: true,
      missing: [],
      envBaseUrl: providerBaseUrlOverride('ollama') || 'http://localhost:11434',
      requiresBaseUrl: false,
      note: notes('ollama', true),
    },
    {
      id: 'custom',
      configured: Boolean(customBaseUrl),
      missing: customBaseUrl ? [] : ['base URL'],
      envBaseUrl: customBaseUrl,
      requiresBaseUrl: true,
      note: notes('custom', Boolean(providerApiKey('custom'))),
    },
  ];
}
