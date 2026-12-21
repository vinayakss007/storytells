import http from 'node:http';
import https from 'node:https';
import type { ModelConfig, ProviderId } from '@/lib/types';
import { estimateTokens } from './pricing';
import {
  getReasoningBudgetFloor,
  getStoredLlmProvider,
  saveReasoningBudgetFloor,
  saveToolModeFloor,
  hasToolModeFloor,
  STORED_PROVIDER_IDS,
  type StoredLlmProviderSettings,
  type StoredProviderId,
} from '@/lib/db/settings';
import { PROVIDER_ENV, providerApiKey, providerBaseUrlOverride } from './settings';
import { PROVIDERS } from './catalog';
import { MAX_OUTPUT_TOKENS, outputBudget } from './limits';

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
  /** Pipeline stage, used to scope learned reasoning budgets. */
  stage?: string;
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

/**
 * Base URL precedence for a request:
 * project baseUrl -> base URL saved in Settings -> environment -> provider default.
 */
export async function resolveBaseUrl(config: ModelConfig): Promise<string> {
  if (config.provider === 'demo') return '';
  const info = PROVIDERS[config.provider];
  const explicit = trimSlash(config.baseUrl || '');
  return trimSlash(explicit || (await providerBaseUrlOverride(config.provider)) || info.defaultBaseUrl);
}

async function requireApiKey(config: ModelConfig): Promise<string> {
  if (config.provider === 'demo') return '';
  const info = PROVIDERS[config.provider];
  if (info.requiresBaseUrl && !(await resolveBaseUrl(config))) {
    throw new LLMError(
      `${info.label} needs a base URL. Add the base URL on the Settings page or in the project AI settings.`,
      { code: 'config' },
    );
  }
  // Keys are optional for local endpoints (Ollama, custom endpoint without auth).
  const key = await providerApiKey(config.provider);
  if (info.keyRequired && !key) {
    throw new LLMError(
      `${info.label} API key is not set. Add it on the Settings page, or set ${info.envKey} on the server.`,
      { code: 'config' },
    );
  }
  return key;
}

interface RawResponse {
  status: number;
  statusText: string;
  text: string;
}

/**
 * Send a JSON POST without Node's built-in 5-minute fetch header timeout.
 * Reasoning models can take longer than that to finish a non-streaming answer.
 */
function postJsonWithLongTimeout(
  url: string,
  headers: Record<string, string>,
  body: string,
  signal?: AbortSignal,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? https : http;
    const request = client.request(
      target,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
        timeout: 30 * 60 * 1000,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        response.on('end', () => {
          resolve({
            status: response.statusCode || 0,
            statusText: response.statusMessage || '',
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', reject);
      },
    );
    const onAbort = () => request.destroy(new DOMException('Aborted', 'AbortError'));
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    request.on('error', (error) => {
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    });
    request.on('close', () => signal?.removeEventListener('abort', onAbort));
    request.on('timeout', () => request.destroy(new Error('The provider did not respond for 30 minutes.')));
    request.end(body);
  });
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

/** Read the answer when a model returns it through a tool call instead of message content. */
function joinToolAnswer(toolCalls: unknown): string {
  if (!Array.isArray(toolCalls)) return '';
  return toolCalls
    .map((call: any) => {
      const args = call?.function?.arguments;
      if (typeof args !== 'string' || !args.trim()) return '';
      try {
        const parsed = JSON.parse(args);
        if (parsed && typeof parsed === 'object' && 'answer' in parsed) {
          const answer = (parsed as { answer: unknown }).answer;
          return typeof answer === 'string' ? answer : JSON.stringify(answer);
        }
        return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
      } catch {
        return args;
      }
    })
    .filter(Boolean)
    .join('\n');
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

// Reasoning models can spend an entire output budget on hidden reasoning and return
// nothing. Remember the budget that last produced a real answer for each provider:model,
// so later calls start there instead of re-burning small budgets on every attempt.
// A larger max_tokens cap costs nothing by itself - providers bill generated tokens only.
const reasoningBudgetFloor = new Map<string, number>();
// provider:model pairs that had to answer through a forced tool call.
const toolModeFloor = new Set<string>();

async function callOpenAICompatible(request: ProviderRequest, providerLabel: string): Promise<ProviderResponse> {
  const key = await requireApiKey(request.config);
  const base = await resolveBaseUrl(request.config);
  if (!base) throw new LLMError(`${providerLabel} needs a base URL. Add it on the Settings page.`, { code: 'config' });
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  let streamMode = request.stream && Boolean(request.onToken);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;

  // Leave room for the prompt inside the model's context window, and never go
  // below what the caller asked for.
  const messages = [...request.messages];
  const estimatedInput = estimateTokens(messagesToText(request.messages));
  const budgetCap = Math.max(request.maxTokens, outputBudget(request.config) - estimatedInput);
  let maxBudget = Math.min(MAX_OUTPUT_TOKENS, budgetCap);
  // Learn per stage: a budget that memory extraction needed says nothing about
  // how much the audit or the prose writer needs, so sharing one floor across
  // every stage would over-budget - and over-burn - the cheap ones.
  const budgetKey = `${request.config.provider}:${request.model}:${request.stage ?? 'default'}`;
  const learnedFloor = Math.max(reasoningBudgetFloor.get(budgetKey) ?? 0, getReasoningBudgetFloor(budgetKey));
  if (learnedFloor > (reasoningBudgetFloor.get(budgetKey) ?? 0)) reasoningBudgetFloor.set(budgetKey, learnedFloor);
  let maxTokens = Math.min(maxBudget, Math.max(request.maxTokens, learnedFloor));
  // Last budget the provider accepted over HTTP, used to bisect when a larger
  // request is rejected (usually because prompt + output no longer fit).
  let acceptedBudget = request.maxTokens;
  let budgetRejections = 0;
  let reasoningRetries = 0;
  let reasoningExhausted = false;
  // Some reasoning models answer with a tool call even when no tools were
  // defined, and gateways reject that. Retry with one forced answer tool and
  // read the answer from its arguments. Once learned, start with it so the
  // rejected plain request is not repeated on every call.
  const toolKey = `${request.config.provider}:${request.model}`;
  let toolMode: 'plain' | 'forced' = toolModeFloor.has(toolKey) || hasToolModeFloor(toolKey) ? 'forced' : 'plain';
  const rememberToolMode = () => {
    if (toolModeFloor.has(toolKey)) return;
    toolModeFloor.add(toolKey);
    saveToolModeFloor(toolKey);
  };
  let totalInput = 0;
  let totalOutput = 0;
  // Remember the budget that produced a real answer, in memory and across restarts.
  const rememberBudget = () => {
    if (maxTokens > (reasoningBudgetFloor.get(budgetKey) ?? 0)) {
      reasoningBudgetFloor.set(budgetKey, maxTokens);
      saveReasoningBudgetFloor(budgetKey, maxTokens);
    }
  };

  // Reasoning models can spend the whole output budget on hidden reasoning and return no text.
  // Grow the budget gradually, nudge the model to answer, and step back if the provider
  // rejects the larger request. Two reasoning retries is the most we will burn.
  const growBudget = (reason: string): boolean => {
    if (maxTokens >= maxBudget) {
      if (reason.includes('reasoning')) reasoningExhausted = true;
      return false;
    }
    const next = Math.min(maxBudget, Math.max(maxTokens * 2, maxTokens + 2048));
    if (reason.includes('reasoning')) {
      if (reasoningRetries >= 2) {
        reasoningExhausted = true;
        return false;
      }
      reasoningRetries += 1;
      messages.push({
        role: 'user',
        content:
          'Your previous attempt used the entire output budget on reasoning. Stop analyzing and produce the final answer now, without further reasoning.',
      });
    }
    console.warn(`[llm] ${providerLabel} returned ${reason} at max_tokens=${maxTokens}; retrying with max_tokens=${next}.`);
    acceptedBudget = maxTokens;
    maxTokens = next;
    return true;
  };
  const shrinkBudget = (status: number): boolean => {
    if (status !== 400 && status !== 413) return false;
    if (budgetRejections >= 2) return false;
    const fallback = Math.floor((acceptedBudget + maxTokens) / 2);
    if (fallback <= acceptedBudget) return false;
    budgetRejections += 1;
    console.warn(`[llm] ${providerLabel} rejected max_tokens=${maxTokens} (${status}); retrying with max_tokens=${fallback}.`);
    maxBudget = fallback;
    maxTokens = fallback;
    return true;
  };
  const reasoningError = () =>
    new LLMError(
      `${providerLabel} used its entire output budget on reasoning without returning text. Increase the model's context/output limit in Settings or choose a different model.`,
      { code: 'reasoning_exhausted', retryable: false },
    );

  for (let attempt = 0; attempt < 8; attempt++) {
    const requestBody = JSON.stringify({
      model: request.model,
      messages,
      temperature: request.temperature,
      max_tokens: maxTokens,
      stream: streamMode,
      ...(toolMode === 'forced'
        ? {
            tools: [
              {
                type: 'function',
                function: {
                  name: 'final_answer',
                  description: 'Return the complete final answer. The arguments must be the answer JSON.',
                  parameters: { type: 'object', additionalProperties: true },
                },
              },
            ],
            tool_choice: { type: 'function', function: { name: 'final_answer' } },
          }
        : {}),
    });

    if (!streamMode) {
      let raw: RawResponse;
      try {
        raw = await postJsonWithLongTimeout(url, headers, requestBody, request.signal);
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') throw error;
        throw new LLMError(`${providerLabel} could not be reached: ${(error as Error).message}`, {
          code: 'network',
          retryable: true,
        });
      }
      if (raw.status < 200 || raw.status >= 300) {
        if (shrinkBudget(raw.status)) continue;
        if (raw.status === 400 && toolMode === 'plain' && /tool ?call|function tools/i.test(raw.text)) {
          toolMode = 'forced';
          rememberToolMode();
          console.warn(`[llm] ${providerLabel} rejected a tool call emitted without tools; retrying with a forced final_answer tool.`);
          continue;
        }
        throw await readResponseError(
          providerLabel,
          new Response(raw.text, { status: raw.status, statusText: raw.statusText }),
        );
      }
      acceptedBudget = maxTokens;
      let json: any;
      try {
        json = JSON.parse(raw.text);
      } catch {
        throw new LLMError(`${providerLabel} returned invalid JSON. Try again or choose another model.`, {
          code: 'provider_error',
          retryable: true,
        });
      }
      const choice = json?.choices?.[0];
      const text = joinText(choice?.message?.content ?? '') || joinToolAnswer(choice?.message?.tool_calls);
      const finishReason = String(choice?.finish_reason || '');
      const reasoning = joinText(choice?.message?.reasoning ?? choice?.message?.reasoning_content ?? '');
      totalInput += Number(json?.usage?.prompt_tokens ?? estimatedInput);
      totalOutput += Number(json?.usage?.completion_tokens ?? estimateTokens(text));
      const incomplete = !text || finishReason === 'length';
      if (incomplete && (finishReason === 'length' || reasoning)) {
        const usageDetail = `finish=${finishReason || 'unknown'}, completion_tokens=${json?.usage?.completion_tokens ?? 'unknown'}, reasoning_tokens=${json?.usage?.completion_tokens_details?.reasoning_tokens ?? 'unknown'}`;
        if (growBudget(!text ? (reasoning ? `reasoning-only output (${usageDetail})` : `an empty response (${usageDetail})`) : `truncated output (${usageDetail})`)) continue;
      }
      if (!text) {
        if (reasoningExhausted) throw reasoningError();
        throw new LLMError(`${providerLabel} returned an empty response. Try again or choose another model.`, {
          code: 'provider_error',
          retryable: true,
        });
      }
      rememberBudget();
      return { text, inputTokens: totalInput, outputTokens: totalOutput };
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body: requestBody,
        signal: request.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') throw error;
      throw new LLMError(`${providerLabel} could not be reached: ${(error as Error).message}`, {
        code: 'network',
        retryable: true,
      });
    }
    if (!response.ok) {
      if (shrinkBudget(response.status)) {
        try {
          await response.body?.cancel();
        } catch {
          // The rejected response body is disposable.
        }
        continue;
      }
      if (response.status === 400 && toolMode === 'plain') {
        const text = await response.text().catch(() => '');
        if (/tool ?call|function tools/i.test(text)) {
          toolMode = 'forced';
          rememberToolMode();
          // The provider only accepts tool calls on non-streaming requests.
          streamMode = false;
          console.warn(`[llm] ${providerLabel} rejected a tool call emitted without tools; retrying non-streamed with a forced final_answer tool.`);
          continue;
        }
        throw await readResponseError(
          providerLabel,
          new Response(text, { status: 400, statusText: response.statusText }),
        );
      }
      throw await readResponseError(providerLabel, response);
    }
    acceptedBudget = maxTokens;

    let full = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let finishReason = '';
    let sawReasoning = false;
    let emitted = false;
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
        if (choice?.finish_reason) finishReason = String(choice.finish_reason);
        const reasoningDelta = joinText(choice?.delta?.reasoning ?? choice?.delta?.reasoning_content ?? '');
        if (reasoningDelta) sawReasoning = true;
        const delta = joinText(choice?.delta?.content ?? choice?.text ?? '');
        if (delta) {
          full += delta;
          emitted = true;
          request.onToken?.(delta);
        }
      } catch {
        // Ignore keep-alive comments or partial provider chunks.
      }
    });
    totalInput += inputTokens || estimatedInput;
    totalOutput += outputTokens || estimateTokens(full);
    if (!full.trim()) {
      if (!emitted && (finishReason === 'length' || sawReasoning) && growBudget(sawReasoning ? 'reasoning-only output' : 'an empty stream')) continue;
      if (reasoningExhausted) throw reasoningError();
      throw new LLMError(`${providerLabel} returned an empty stream.`, { code: 'provider_error', retryable: true });
    }
    rememberBudget();
    return {
      text: full,
      inputTokens: totalInput,
      outputTokens: totalOutput,
    };
  }

  if (reasoningExhausted) throw reasoningError();
  throw new LLMError(`${providerLabel} returned an empty response after retrying with a larger output limit.`, {
    code: 'provider_error',
    retryable: true,
  });
}

// ---------------------------------------------------------------------------
// Anthropic Messages API
// ---------------------------------------------------------------------------

async function callAnthropic(request: ProviderRequest): Promise<ProviderResponse> {
  const key = await requireApiKey(request.config);
  const base = await resolveBaseUrl(request.config);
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
  const base = await resolveBaseUrl(request.config);
  if (!base) throw new LLMError('OLLAMA_BASE_URL is empty.', { code: 'config' });
  const url = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  const wantsStream = request.stream && Boolean(request.onToken);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const ollamaKey = await providerApiKey('ollama');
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
  const info = PROVIDERS[request.config.provider];
  switch (info.api) {
    case 'openai-compatible':
      return callOpenAICompatible(request, request.config.provider === 'custom' ? 'Custom provider' : info.label);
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

export async function getProviderAvailability(): Promise<ProviderAvailability[]> {
  const storedById = Object.fromEntries(
    await Promise.all(STORED_PROVIDER_IDS.map(async (id) => [id, await getStoredLlmProvider(id)] as const)),
  ) as Record<StoredProviderId, StoredLlmProviderSettings>;

  const build = (id: StoredProviderId): ProviderAvailability => {
    const info = PROVIDERS[id];
    const stored = storedById[id];
    const envKey = env(PROVIDER_ENV[id].key);
    const key = stored.apiKey || envKey;
    const baseUrl = stored.baseUrl || env(PROVIDER_ENV[id].baseUrl) || info.defaultBaseUrl;
    let note: string;
    if (id === 'custom') {
      if (!baseUrl) note = 'Add base URL in Settings';
      else if (stored.apiKey) note = 'Saved in Settings';
      else if (envKey) note = 'Key detected';
      else note = 'Endpoint saved · key optional';
    } else if (id === 'ollama') {
      note = stored.baseUrl ? 'Endpoint saved in Settings' : 'Local endpoint (no key needed)';
    } else if (stored.apiKey) {
      note = 'Key saved in Settings';
    } else if (envKey) {
      note = 'Key detected';
    } else {
      note = 'Add key in Settings';
    }

    const missing: string[] = [];
    if (info.requiresBaseUrl && !baseUrl) missing.push('base URL');
    if (info.keyRequired && !key) missing.push(`${info.label} API key`);
    const configured = info.requiresBaseUrl ? Boolean(baseUrl) : info.keyRequired ? Boolean(key) : true;
    return { id, configured, missing, envBaseUrl: baseUrl, requiresBaseUrl: info.requiresBaseUrl, note };
  };

  return [
    { id: 'demo', configured: true, missing: [], envBaseUrl: '', requiresBaseUrl: false, note: 'No key needed' },
    ...STORED_PROVIDER_IDS.map(build),
  ];
}
