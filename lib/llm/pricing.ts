// Approximate public list prices in USD per million tokens.
// Used only for in-app estimates. Unknown models are recorded at $0.

interface Price {
  test: (model: string) => boolean;
  input: number;
  output: number;
}

const has = (needle: string) => (model: string) => model.includes(needle);

const PRICES: Price[] = [
  { test: has('gpt-4.1-mini'), input: 0.4, output: 1.6 },
  { test: has('gpt-4.1-nano'), input: 0.1, output: 0.4 },
  { test: has('gpt-4.1'), input: 2.0, output: 8.0 },
  { test: has('gpt-4o-mini'), input: 0.15, output: 0.6 },
  { test: has('gpt-4o'), input: 2.5, output: 10.0 },
  { test: has('o3-mini'), input: 1.1, output: 4.4 },
  { test: has('o4-mini'), input: 1.1, output: 4.4 },
  { test: has('claude-opus-4'), input: 15.0, output: 75.0 },
  { test: has('claude-sonnet-4'), input: 3.0, output: 15.0 },
  { test: has('claude-haiku-4'), input: 1.0, output: 5.0 },
  { test: has('claude-3-5-sonnet'), input: 3.0, output: 15.0 },
  { test: has('claude-3-5-haiku'), input: 0.8, output: 4.0 },
  { test: has('claude-3-opus'), input: 15.0, output: 75.0 },
  { test: has('gemini-2.5-pro'), input: 1.25, output: 10.0 },
  { test: has('gemini-2.5-flash'), input: 0.3, output: 2.5 },
  { test: has('deepseek-chat'), input: 0.27, output: 1.1 },
  { test: has('deepseek-reasoner'), input: 0.55, output: 2.19 },
];

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const name = (model || '').toLowerCase();
  const price = PRICES.find((candidate) => candidate.test(name));
  if (!price) return 0;
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text || '').length / 4));
}
