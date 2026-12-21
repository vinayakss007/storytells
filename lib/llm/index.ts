import { z } from 'zod';
import type { ModelConfig, ProviderId } from '@/lib/types';
import { estimateCostUsd, estimateTokens } from './pricing';
import { invokeProvider, LLMError, type ProviderMessage } from './providers';

export { LLMError } from './providers';

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface LLMResult {
  text: string;
  usage: LLMUsage;
  provider: ProviderId;
  model: string;
}

type UsageHandler = (usage: LLMUsage) => void | Promise<void>;

export interface CallTextOptions {
  config: ModelConfig;
  model: string;
  system: string;
  user: string;
  temperature: number;
  maxTokens: number;
  stage: string;
  stream?: boolean;
  onToken?: (text: string) => void;
  signal?: AbortSignal;
  onUsage?: UsageHandler;
  /** Required: deterministic offline output for the demo provider. */
  demo: () => string | Promise<string>;
}

export interface CallJsonOptions<T> {
  config: ModelConfig;
  model: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature: number;
  maxTokens: number;
  stage: string;
  signal?: AbortSignal;
  onUsage?: UsageHandler;
  /** Required: structured offline output for the demo provider. */
  demo: () => unknown | Promise<unknown>;
  maxRetries?: number;
}

function finalizeUsage(model: string, inputTokens: number, outputTokens: number, isFree: boolean): LLMUsage {
  return {
    inputTokens: Math.max(0, Math.round(inputTokens)),
    outputTokens: Math.max(0, Math.round(outputTokens)),
    costUsd: isFree ? 0 : estimateCostUsd(model, inputTokens, outputTokens),
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/** Stream demo text in small word groups so the UI shows a live writing effect. */
async function streamDemoText(
  text: string,
  onToken: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const tokens = text.match(/\S+\s*/g) || [text];
  let buffer = '';
  let count = 0;
  for (const token of tokens) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    buffer += token;
    count += 1;
    if (count >= 5) {
      onToken(buffer);
      buffer = '';
      count = 0;
      await sleep(4, signal);
    }
  }
  if (buffer) onToken(buffer);
}

export async function callText(options: CallTextOptions): Promise<LLMResult> {
  const { config, model, system, user, stage } = options;

  if (config.provider === 'demo') {
    const text = await options.demo();
    if (options.stream && options.onToken) {
      await streamDemoText(text, options.onToken, options.signal);
    }
    const usage = finalizeUsage(model, estimateTokens(system + user), estimateTokens(text), true);
    if (options.onUsage) await options.onUsage(usage);
    return { text, usage, provider: 'demo', model };
  }

  const messages: ProviderMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const response = await invokeProvider({
    config,
    model,
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    stream: Boolean(options.stream && options.onToken),
    stage,
    onToken: options.onToken,
    signal: options.signal,
  });
  const usage = finalizeUsage(model, response.inputTokens, response.outputTokens, false);
  if (options.onUsage) await options.onUsage(usage);
  return { text: response.text, usage, provider: config.provider, model };
}

/** Extract a JSON value even if the model wrapped it in prose or code fences. */
export function parseJsonLoose(raw: string): unknown {
  let text = (raw || '').trim();
  if (!text) throw new Error('The model returned an empty response.');
  text = text.replace(/^```(?:json|JSON)?\s*/m, '').replace(/```\s*$/m, '').trim();
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to bracket extraction.
  }
  const pairs: Array<[string, string]> = [
    ['{', '}'],
    ['[', ']'],
  ];
  for (const [open, close] of pairs) {
    const start = text.indexOf(open);
    const end = text.lastIndexOf(close);
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        // Try the next shape.
      }
    }
  }
  throw new Error('Response was not valid JSON.');
}

function formatZodErrors(error: z.ZodError): string[] {
  return error.issues.slice(0, 12).map((issue) => {
    const path = issue.path.length ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
}

export interface CallJsonResult<T> {
  data: T;
  raw: string;
  usage: LLMUsage;
  provider: ProviderId;
  model: string;
  attempts: number;
}

export async function callJSON<T>(options: CallJsonOptions<T>): Promise<CallJsonResult<T>> {
  const { config, model, system, user, schema, stage } = options;
  const maxRetries = options.maxRetries ?? 2;

  if (config.provider === 'demo') {
    const rawData = await options.demo();
    const parsed = schema.safeParse(rawData);
    if (!parsed.success) {
      throw new LLMError(`Demo output failed validation: ${formatZodErrors(parsed.error).join('; ')}`, {
        code: 'demo_invalid',
      });
    }
    const raw = JSON.stringify(parsed.data);
    const usage = finalizeUsage(model, estimateTokens(system + user), estimateTokens(raw), true);
    if (options.onUsage) await options.onUsage(usage);
    return { data: parsed.data, raw, usage, provider: 'demo', model, attempts: 1 };
  }

  const baseMessages: ProviderMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  let messages = baseMessages;
  let totalInput = 0;
  let totalOutput = 0;
  let lastErrors: string[] = [];
  let lastRaw = '';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let response;
    try {
      response = await invokeProvider({
        config,
        model,
        messages,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
        stream: false,
        stage,
        signal: options.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') throw error;
      const isRetryable = error instanceof LLMError && error.retryable;
      lastErrors = [(error as Error).message];
      if (!isRetryable || attempt === maxRetries) throw error;
      await sleep(700 * (attempt + 1), options.signal);
      continue;
    }

    const usage = finalizeUsage(model, response.inputTokens, response.outputTokens, false);
    totalInput += response.inputTokens;
    totalOutput += response.outputTokens;
    if (options.onUsage) await options.onUsage(usage);
    lastRaw = response.text;

    let errors: string[] = [];
    let data: unknown;
    try {
      data = parseJsonLoose(response.text);
    } catch (error) {
      errors = [(error as Error).message];
    }
    if (errors.length === 0) {
      const parsed = schema.safeParse(data);
      if (parsed.success) {
        return {
          data: parsed.data,
          raw: response.text,
          usage: finalizeUsage(model, totalInput, totalOutput, false),
          provider: config.provider,
          model,
          attempts: attempt + 1,
        };
      }
      errors = formatZodErrors(parsed.error);
    }

    lastErrors = errors;
    if (attempt === maxRetries) break;
    messages = [
      ...baseMessages,
      { role: 'assistant', content: response.text.slice(0, 16000) || '(empty response)' },
      {
        role: 'user',
        content:
          `Your previous response failed validation. Fix these errors:\n- ${errors.join('\n- ')}\n\n` +
          `Return ONLY the complete, corrected JSON value. No markdown fences and no commentary.`,
      },
    ];
  }

  throw new LLMError(
    `The model did not return valid JSON after ${maxRetries + 1} attempts. ${lastErrors.join('; ').slice(0, 900)}`,
    { code: 'invalid_json' },
  );
}

// Re-exported for convenience in routes and pipelines.
export { stageLabel } from './labels';
export type { ProviderAvailability } from './providers';
export { getProviderAvailability } from './providers';
