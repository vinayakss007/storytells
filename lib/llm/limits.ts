// Token and length limits shared by the server and the browser.
// Output limits scale with the model's context window instead of a fixed 64k cap.

export const DEFAULT_CONTEXT_WINDOW = 128_000;
export const DEFAULT_MAX_OUTPUT_TOKENS = 64_000;
export const MAX_CONTEXT_WINDOW = 4_000_000;
export const MAX_OUTPUT_TOKENS = 1_000_000;
export const MIN_OUTPUT_TOKENS = 1000;

// These match the SQLite CHECK constraints on the projects table.
export const MAX_TARGET_CHAPTERS = 200;
export const MAX_WORDS_PER_CHAPTER = 20_000;

/** Effective output budget for one model call, capped by the model's context window. */
export function outputBudget(config: { maxOutputTokens?: number; contextWindow?: number }): number {
  const rawMax = Number(config.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS);
  const maxOut =
    Number.isFinite(rawMax) && rawMax > 0 ? Math.min(rawMax, MAX_OUTPUT_TOKENS) : DEFAULT_MAX_OUTPUT_TOKENS;
  const rawContext = Number(config.contextWindow || DEFAULT_CONTEXT_WINDOW);
  const context =
    Number.isFinite(rawContext) && rawContext > 0
      ? Math.min(rawContext, MAX_CONTEXT_WINDOW)
      : DEFAULT_CONTEXT_WINDOW;
  return Math.max(256, Math.min(maxOut, context));
}
