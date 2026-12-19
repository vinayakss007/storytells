import { z } from 'zod';
import { callJSON, type LLMUsage } from '@/lib/llm';
import { recordUsage } from '@/lib/db/jobs';
import { modelForStage } from '@/lib/pipeline/prompts';
import type { ChapterContext, Project } from '@/lib/types';
import type { SearchResult } from '@/lib/client/types';
import { getSearchSettingsPayload, searchWeb, SearchError } from './search';

export interface AutoResearchNote {
  query: string;
  provider: string;
  results: SearchResult[];
}

const MAX_QUERIES = 3;
const RESULTS_PER_QUERY = 4;

const researchPlanSchema = z.object({
  queries: z
    .array(
      z.object({
        query: z.string().min(3).max(160),
        reason: z.string().max(240).optional(),
      }),
    )
    .max(5)
    .default([]),
});

/** `AUTO_RESEARCH=0` (or false/off/no) turns automatic web research off. */
export function autoResearchEnabled(): boolean {
  const value = (process.env.AUTO_RESEARCH || '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(value);
}

function clean(text: string, max: number): string {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function normalizeQueries(raw: Array<{ query: string }>): string[] {
  const seen = new Set<string>();
  const queries: string[] = [];
  for (const item of raw) {
    const query = clean(item.query, 160).replace(/^["'“”]+|["'“”]+$/g, '');
    const key = query.toLowerCase();
    if (query.length < 3 || seen.has(key)) continue;
    seen.add(key);
    queries.push(query);
    if (queries.length >= MAX_QUERIES) break;
  }
  return queries;
}

/** True when research is enabled and the configured search provider can answer. */
async function researchAvailable(project: Project): Promise<boolean> {
  if (!autoResearchEnabled()) return false;
  // The Demo writer is offline by design.
  if (project.modelConfig.provider === 'demo') return false;
  const settings = await getSearchSettingsPayload();
  // Without a usable search provider there is nothing to do (Wikipedia is always usable).
  return Boolean(settings.providers[settings.provider]?.configured);
}

/** Ask the model which web searches, if any, this piece of work needs. */
async function planQueries(args: {
  project: Project;
  system: string;
  user: string;
  chapterNumber?: number;
  jobId?: string | null;
  signal?: AbortSignal;
}): Promise<string[]> {
  const { project, chapterNumber, jobId, signal } = args;
  const model = modelForStage(project.modelConfig, 'inline');
  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId: project.id,
      jobId: jobId ?? null,
      chapterNumber: chapterNumber ?? null,
      stage: 'research',
      provider: project.modelConfig.provider,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
    });
  };
  const plan = await callJSON({
    config: project.modelConfig,
    model,
    system: args.system,
    user: args.user,
    schema: researchPlanSchema,
    temperature: 0.2,
    maxTokens: 700,
    stage: 'research',
    signal,
    onUsage,
    demo: () => ({ queries: [] }),
    maxRetries: 1,
  });
  return normalizeQueries(plan.data.queries);
}

async function searchQueries(queries: string[], signal?: AbortSignal): Promise<AutoResearchNote[]> {
  const notes = await Promise.all(
    queries.map(async (query): Promise<AutoResearchNote | null> => {
      try {
        const data = await searchWeb(query, RESULTS_PER_QUERY);
        const results = data.results.slice(0, RESULTS_PER_QUERY);
        if (results.length === 0) return null;
        return { query, provider: data.provider, results };
      } catch (error) {
        if ((error as Error)?.name === 'AbortError' || signal?.aborted) throw error;
        console.warn(`[research] search failed for "${query}":`, error instanceof SearchError ? error.message : error);
        return null;
      }
    }),
  );
  return notes.filter((note): note is AutoResearchNote => Boolean(note));
}

/** Never let research failures block writing: log, then continue without notes. */
async function bestEffort(signal: AbortSignal | undefined, run: () => Promise<AutoResearchNote[]>): Promise<AutoResearchNote[]> {
  try {
    return await run();
  } catch (error) {
    if ((error as Error)?.name === 'AbortError' || signal?.aborted) throw error;
    console.warn('[research] automatic research skipped:', error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Decide whether this chapter needs external facts, search for them, and return compact
 * notes for the writing prompt.
 */
export async function gatherChapterResearch(args: {
  project: Project;
  context: ChapterContext;
  chapterNumber: number;
  jobId?: string | null;
  signal?: AbortSignal;
}): Promise<AutoResearchNote[]> {
  const { project, context, chapterNumber, jobId, signal } = args;
  if (!(await researchAvailable(project))) return [];
  return bestEffort(signal, async () => {
    const queries = await planQueries({
      project,
      chapterNumber,
      jobId,
      signal,
      system: `You decide whether a novelist needs external facts before writing one chapter. Return strict JSON: {"queries":[{"query":"...","reason":"..."}]}.
Ask for a web search ONLY when accuracy about the real world matters: a real place, historical period or event, science or medicine, technology, a profession or process, cultural practice, weather, travel distance/time, or a real object.
Do NOT ask for plot, character, or invented-world details, writing advice, or anything the Story Bible already answers. Prefer specific, encyclopedic queries. At most ${MAX_QUERIES} queries. Return {"queries":[]} when the chapter needs no external facts.`,
      user: `PROJECT: ${project.title}
GENRE: ${project.genre}${project.subGenre ? ` / ${project.subGenre}` : ''}
PREMISE: ${project.premise}

CHAPTER ${chapterNumber} BEAT SHEET:
${JSON.stringify(context.chapter.beatSheet, null, 2)}

STORY BIBLE EXCERPTS (already known; do not search for these):
World rules: ${clean(context.storyBible.worldRules, 400)}
Tech/magic system: ${clean(context.storyBible.magicOrTechSystem, 400)}
Geography: ${clean(context.storyBible.geographyAndLocations, 400)}

What real-world facts, if any, must be checked for this chapter? Return the JSON plan.`,
    });
    return searchQueries(queries, signal);
  });
}

/**
 * Research the premise before building the blueprint, so the Story Bible starts from
 * accurate real-world facts instead of model guesses.
 */
export async function gatherPremiseResearch(args: {
  project: Project;
  jobId?: string | null;
  signal?: AbortSignal;
}): Promise<AutoResearchNote[]> {
  const { project, jobId, signal } = args;
  if (!(await researchAvailable(project))) return [];
  return bestEffort(signal, async () => {
    const queries = await planQueries({
      project,
      jobId,
      signal,
      system: `You decide whether a novelist needs external facts before planning a book. Return strict JSON: {"queries":[{"query":"...","reason":"..."}]}.
Ask for a web search ONLY when real-world accuracy matters for the premise: a real place, historical period or event, science or medicine, technology, a profession or process, cultural practice, or a real object.
Do NOT ask for plot, character, or invented-world details, or writing advice. Prefer specific, encyclopedic queries. At most ${MAX_QUERIES} queries. Return {"queries":[]} when the book needs no external facts.`,
      user: `TITLE: ${project.title}
GENRE: ${project.genre}${project.subGenre ? ` / ${project.subGenre}` : ''}
TONE: ${project.tone || 'Atmospheric'}
PREMISE: ${project.premise}
${project.notes?.trim() ? `AUTHOR NOTES: ${project.notes.trim()}` : ''}

Before planning the Story Bible, what real-world facts, if any, must be checked? Return the JSON plan.`,
    });
    return searchQueries(queries, signal);
  });
}

/** Render notes into a compact prompt block. Returns an empty string when there is nothing. */
export function renderResearchNotes(notes: AutoResearchNote[]): string {
  if (notes.length === 0) return '';
  const blocks: string[] = [];
  for (const note of notes) {
    const lines = note.results.map(
      (result) => `- ${clean(result.title, 140)} (${clean(result.url, 200)}): ${clean(result.snippet, 320)}`,
    );
    blocks.push(`Search: ${note.query} [${note.provider}]\n${lines.join('\n')}`);
  }
  return [
    'These notes come from a web search. Use them only to keep real-world details accurate.',
    'The Story Bible is the law of this story: if a note conflicts with it, follow the Story Bible.',
    'Never mention sources, links, or the fact that you searched. Never let research steer the plot.',
    blocks.join('\n\n'),
  ].join('\n');
}

/** Short one-line summary for status events / job logs. */
export function describeResearch(notes: AutoResearchNote[]): string {
  const queries = notes.map((note) => `“${note.query}”`).join(', ');
  const sources = notes.reduce((sum, note) => sum + note.results.length, 0);
  return `Web research gathered ${sources} source${sources === 1 ? '' : 's'} for ${queries}.`;
}
