import { getDb, nowIso, transaction } from '@/lib/db/index';
import { getProject, setProjectStatus, updateProject } from '@/lib/db/projects';
import { getStoryBible, saveStoryBible, insertCharacter, insertPlotThread, listPlotThreads, listLoreEntries } from '@/lib/db/story';
import {
  deleteChaptersByProject,
  insertChapter,
  listChapters,
} from '@/lib/db/chapters';
import { appendJobEvent, recordUsage } from '@/lib/db/jobs';
import { callJSON, type LLMUsage } from '@/lib/llm';
import {
  blueprintCoreSchema,
  buildBlueprintSchema,
  buildChapterBeatsBatchSchema,
  type BlueprintParsed,
} from '@/lib/llm/schemas';
import { demoBlueprint } from '@/lib/llm/demo';
import {
  blueprintCoreSystemPrompt,
  blueprintCoreUserPrompt,
  blueprintSystemPrompt,
  blueprintUserPrompt,
  chapterBeatsBatchSystemPrompt,
  chapterBeatsBatchUserPrompt,
  maxTokensForBlueprint,
  modelForStage,
} from './prompts';
import type { BlueprintPayload, ChapterBeatSheet, Project, ProjectOverview } from '@/lib/types';
import { getProjectOverview } from '@/lib/db/overview';
import { describeResearch, gatherPremiseResearch, renderResearchNotes } from '@/lib/research/auto';

export class BlueprintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlueprintError';
  }
}

function canonicalName(ref: string, names: string[]): string {
  const target = (ref || '').trim().toLowerCase();
  const exact = names.find((name) => name.toLowerCase() === target);
  if (exact) return exact;
  const byFirst = names.find((name) => name.toLowerCase().split(/\s+/)[0] === target.split(/\s+/)[0]);
  return byFirst || ref.trim();
}

function canonicalThread(ref: string, titles: string[]): string {
  const target = (ref || '').trim().toLowerCase();
  if (!target) return '';
  const exact = titles.find((title) => title.toLowerCase() === target);
  if (exact) return exact;
  const partial = titles.find((title) => title.toLowerCase().includes(target) || target.includes(title.toLowerCase()));
  return partial || ref.trim();
}

function normalizeBlueprint(parsed: BlueprintParsed, project: Project): BlueprintPayload {
  const characterNames = parsed.characters.map((c) => c.name.trim());
  // Rename relationship targets and POV fields to canonical character names.
  const characters = parsed.characters.map((c) => ({
    ...c,
    name: c.name.trim(),
    relationships: (c.relationships || []).map((rel) => ({
      name: canonicalName(rel.name, characterNames),
      relationship: rel.relationship,
    })),
  }));
  const canonicalCharacterNames = characters.map((c) => c.name);

  const threadTitles = parsed.plot_threads.map((t) => t.title.trim());
  const plotThreads = parsed.plot_threads.map((t) => ({
    title: t.title.trim(),
    description: t.description,
    introduced_in_chapter: Math.min(project.targetChapters, Math.max(1, t.introduced_in_chapter)),
    target_resolution_chapter: Math.min(
      project.targetChapters,
      Math.max(Math.min(project.targetChapters, Math.max(1, t.introduced_in_chapter)), t.target_resolution_chapter),
    ),
  }));
  const canonicalThreadTitles = plotThreads.map((t) => t.title);

  const chapterBeats: ChapterBeatSheet[] = parsed.chapter_beats.map((beat, index) => ({
    chapter_number: index + 1,
    title: beat.title.trim(),
    pov_character: canonicalName(beat.pov_character, canonicalCharacterNames),
    timeline_marker: beat.timeline_marker.trim(),
    beats: beat.beats.map((b) => ({
      goal: b.goal.trim(),
      conflict: b.conflict.trim(),
      outcome: b.outcome.trim(),
    })),
    character_arc_progression: beat.character_arc_progression.trim(),
    plot_threads_advanced: Array.from(
      new Set((beat.plot_threads_advanced || []).map((ref) => canonicalThread(ref, canonicalThreadTitles)).filter(Boolean)),
    ),
    plot_threads_resolved: Array.from(
      new Set((beat.plot_threads_resolved || []).map((ref) => canonicalThread(ref, canonicalThreadTitles)).filter(Boolean)),
    ),
    ending_hook: beat.ending_hook.trim(),
  }));

  return {
    story_bible: parsed.story_bible,
    characters,
    plot_outline: parsed.plot_outline,
    plot_threads: plotThreads,
    chapter_beats: chapterBeats,
  };
}

/** Books at or below this size keep the original single-call blueprint. */
const BLUEPRINT_SINGLE_CALL_LIMIT = 8;
/** Chapters per partial blueprint call for larger books. */
const BEAT_BATCH_SIZE = 5;

/** Call Stage 1 and persist the complete blueprint, replacing any earlier planned chapters. */
export async function generateBlueprint(
  projectId: string,
  options: { signal?: AbortSignal; jobId?: string | null } = {},
): Promise<ProjectOverview> {
  const project = getProject(projectId);
  if (!project) throw new BlueprintError('Project not found.');

  const existing = listChapters(projectId);
  if (existing.some((c) => c.status === 'completed')) {
    throw new BlueprintError('The blueprint cannot be regenerated after chapters have been written.');
  }

  const model = modelForStage(project.modelConfig, 'blueprint');
  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId,
      jobId: options.jobId ?? null,
      stage: 'blueprint',
      provider: project.modelConfig.provider,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
    });
  };

  // Best-effort real-world research before planning, so the Story Bible starts from
  // accurate facts. Search failures never block blueprint generation.
  const premiseResearch = await gatherPremiseResearch({ project, jobId: options.jobId, signal: options.signal });
  const researchText = renderResearchNotes(premiseResearch);
  if (premiseResearch.length > 0) {
    if (options.jobId) appendJobEvent(options.jobId, projectId, 'research', describeResearch(premiseResearch));
    else console.log(`[research] ${describeResearch(premiseResearch)}`);
  }
  const withResearch = (prompt: string): string =>
    researchText ? `${prompt}\n\n=== WEB RESEARCH NOTES (real-world accuracy) ===\n${researchText}` : prompt;

  // Large blueprints are generated in parts: one call for the story core and
  // short batches of chapter beats. Reasoning models otherwise spend the whole
  // output budget thinking about the entire document and never emit it.
  const chunked = project.modelConfig.provider !== 'demo' && project.targetChapters > BLUEPRINT_SINGLE_CALL_LIMIT;
  let parsed: BlueprintParsed;

  if (!chunked) {
    const result = await callJSON({
      config: project.modelConfig,
      model,
      system: blueprintSystemPrompt(project.targetChapters),
      user: withResearch(blueprintUserPrompt(project)),
      schema: buildBlueprintSchema(project.targetChapters),
      temperature: 0.3,
      maxTokens: maxTokensForBlueprint(project),
      stage: 'blueprint',
      signal: options.signal,
      onUsage,
      demo: () => demoBlueprint(project),
    });
    parsed = result.data;
  } else {
    const core = await callJSON({
      config: project.modelConfig,
      model,
      system: blueprintCoreSystemPrompt(),
      user: withResearch(blueprintCoreUserPrompt(project)),
      schema: blueprintCoreSchema,
      temperature: 0.3,
      maxTokens: maxTokensForBlueprint(project),
      stage: 'blueprint',
      signal: options.signal,
      onUsage,
      demo: () => demoBlueprint(project),
    });
    if (options.jobId) {
      appendJobEvent(options.jobId, projectId, 'blueprint', 'Story Bible, cast, plot outline, and plot threads ready.');
    }

    const beats: BlueprintParsed['chapter_beats'] = [];
    const batchCount = Math.ceil(project.targetChapters / BEAT_BATCH_SIZE);
    for (let batch = 0; batch < batchCount; batch++) {
      const from = batch * BEAT_BATCH_SIZE + 1;
      const to = Math.min(project.targetChapters, from + BEAT_BATCH_SIZE - 1);
      const result = await callJSON({
        config: project.modelConfig,
        model,
        system: chapterBeatsBatchSystemPrompt(from, to, project.targetChapters),
        user: withResearch(
          chapterBeatsBatchUserPrompt({ project, core: core.data, previousBeats: beats.slice(-2), from, to }),
        ),
        schema: buildChapterBeatsBatchSchema(from, to),
        temperature: 0.3,
        maxTokens: maxTokensForBlueprint(project),
        stage: 'blueprint',
        signal: options.signal,
        onUsage,
        demo: () => ({ chapter_beats: demoBlueprint(project).chapter_beats.slice(from - 1, to) }),
      });
      beats.push(...result.data.chapter_beats);
      if (options.jobId) {
        appendJobEvent(
          options.jobId,
          projectId,
          'blueprint',
          `Chapter beats ${from}-${to} of ${project.targetChapters} ready (${batch + 1}/${batchCount}).`,
        );
      }
    }
    parsed = { ...core.data, chapter_beats: beats };
  }

  const blueprint = normalizeBlueprint(parsed, project);
  saveBlueprint(projectId, blueprint);
  return getProjectOverview(projectId)!;
}

/** Validate + persist an edited blueprint coming from the Review screen. */
export function saveBlueprint(projectId: string, blueprint: BlueprintPayload): void {
  const project = getProject(projectId);
  if (!project) throw new BlueprintError('Project not found.');
  const db = getDb();

  transaction(db, () => {
    // Replace planned chapters, characters, threads, and lore atomically.
    deleteChaptersByProject(projectId);
    db.prepare('DELETE FROM characters WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM plot_threads WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM lore_entries WHERE project_id = ?').run(projectId);

    saveStoryBible(projectId, blueprint.story_bible, blueprint.plot_outline);

    const nameToId = new Map<string, string>();
    for (const character of blueprint.characters) {
      const inserted = insertCharacter(projectId, character);
      nameToId.set(inserted.name.toLowerCase(), inserted.id);
    }

    for (const thread of blueprint.plot_threads) {
      insertPlotThread(projectId, {
        title: thread.title,
        description: thread.description,
        introducedInChapter: thread.introduced_in_chapter,
        targetResolutionChapter: thread.target_resolution_chapter,
      });
    }

    for (const beat of blueprint.chapter_beats) {
      const povId =
        nameToId.get((beat.pov_character || '').trim().toLowerCase()) ||
        Array.from(nameToId.values())[0] ||
        null;
      insertChapter(projectId, {
        chapterNumber: beat.chapter_number,
        title: beat.title,
        povCharacterId: povId,
        beatSheet: beat,
      });
    }

    // Any new blueprint must be reviewed and approved again.
    updateProject(projectId, { status: 'planned' });
    void nowIso;
  });
}

/**
 * Persist edits from the Review screen without replacing character IDs or versions.
 * Story bible can always be saved. Character static fields and planned chapter beats
 * are only editable while no chapter has been written and no job is active.
 */
export function updateBlueprintDraft(
  projectId: string,
  payload: {
    story_bible: BlueprintPayload['story_bible'];
    plot_outline: BlueprintPayload['plot_outline'];
    characters: Array<BlueprintPayload['characters'][number] & { id?: string }>;
    chapter_beats: Array<ChapterBeatSheet & { id?: string }>;
  },
): void {
  const project = getProject(projectId);
  if (!project) throw new BlueprintError('Project not found.');
  const db = getDb();
  const existingChapters = listChapters(projectId);
  const hasWrittenChapters = existingChapters.some((c) => c.status !== 'planned');
  if (hasWrittenChapters) {
    throw new BlueprintError('Chapter beats are locked once writing has started. Story Bible edits remain available in the workspace.');
  }

  transaction(db, () => {
    saveStoryBible(projectId, payload.story_bible, payload.plot_outline);

    // Update characters in place by id, matched by name for new rows.
    const existingChars = db.prepare('SELECT id, name FROM characters WHERE project_id = ?').all(projectId) as unknown as Array<{ id: string; name: string }>;
    const byId = new Map(existingChars.map((c) => [c.id, c.name.toLowerCase()]));
    const byName = new Map(existingChars.map((c) => [c.name.toLowerCase(), c.id]));
    const seenIds = new Set<string>();
    const now = nowIso();

    for (const character of payload.characters) {
      const clean = {
        name: character.name.trim(),
        role: character.role,
        personality: character.personality,
        core_desire: character.core_desire,
        fatal_flaw: character.fatal_flaw,
        secret: character.secret,
        voice_and_speech_pattern: character.voice_and_speech_pattern,
        arc_beginning: character.arc_beginning,
        arc_turning_point: character.arc_turning_point,
        arc_climax: character.arc_climax,
        arc_resolution: character.arc_resolution,
        relationships: character.relationships || [],
      };
      const matchedId = (character.id && byId.has(character.id) ? character.id : null) || byName.get(clean.name.toLowerCase()) || null;
      if (matchedId) {
        seenIds.add(matchedId);
        db.prepare(
          `UPDATE characters SET name = ?, role = ?, personality = ?, core_desire = ?, fatal_flaw = ?, secret = ?,
            voice_and_speech_pattern = ?, arc_beginning = ?, arc_turning_point = ?, arc_climax = ?, arc_resolution = ?,
            relationships = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
        ).run(
          clean.name,
          clean.role,
          clean.personality,
          clean.core_desire,
          clean.fatal_flaw,
          clean.secret,
          clean.voice_and_speech_pattern,
          clean.arc_beginning,
          clean.arc_turning_point,
          clean.arc_climax,
          clean.arc_resolution,
          JSON.stringify(clean.relationships),
          now,
          matchedId,
          projectId,
        );
      } else {
        const inserted = insertCharacter(projectId, clean);
        seenIds.add(inserted.id);
      }
    }
    void seenIds;

    // Re-map character names for POV after renames.
    const currentChars = db.prepare('SELECT id, name FROM characters WHERE project_id = ?').all(projectId) as unknown as Array<{ id: string; name: string }>;
    const povIdByName = new Map(currentChars.map((c) => [c.name.trim().toLowerCase(), c.id]));

    for (const beat of payload.chapter_beats) {
      const existing = existingChapters.find((c) => c.chapterNumber === beat.chapter_number);
      if (!existing) continue;
      const canonicalPov = currentChars.find((c) => c.name.toLowerCase() === beat.pov_character.trim().toLowerCase())?.name || beat.pov_character;
      const sheet: ChapterBeatSheet = {
        chapter_number: beat.chapter_number,
        title: beat.title.trim(),
        pov_character: canonicalPov,
        timeline_marker: beat.timeline_marker.trim(),
        beats: beat.beats.map((b) => ({ goal: b.goal.trim(), conflict: b.conflict.trim(), outcome: b.outcome.trim() })),
        character_arc_progression: beat.character_arc_progression.trim(),
        plot_threads_advanced: beat.plot_threads_advanced || [],
        plot_threads_resolved: beat.plot_threads_resolved || [],
        ending_hook: beat.ending_hook.trim(),
      };
      db.prepare(
        `UPDATE chapters SET title = ?, pov_character_id = ?, beat_sheet = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      ).run(sheet.title, povIdByName.get(canonicalPov.toLowerCase()) || null, JSON.stringify(sheet), now, existing.id, projectId);
    }
  });
}

export function approveBlueprint(projectId: string): void {
  const project = getProject(projectId);
  if (!project) throw new BlueprintError('Project not found.');
  if (!getStoryBible(projectId)) throw new BlueprintError('Generate the Story Bible before approving.');
  const chapters = listChapters(projectId);
  if (chapters.length !== project.targetChapters) {
    throw new BlueprintError(`The blueprint needs ${project.targetChapters} planned chapters (found ${chapters.length}). Regenerate it first.`);
  }
  if (chapters.some((c) => !c.beatSheet)) throw new BlueprintError('Every chapter needs a beat sheet.');
  if (listPlotThreads(projectId).length === 0) throw new BlueprintError('The blueprint needs at least one plot thread.');
  setProjectStatus(projectId, 'ready');
}
