import type { ChapterContext, ContinuityIssue, ModelConfig, Project } from '@/lib/types';
import { outputBudget } from '@/lib/llm/limits';

// The four pipeline system prompts follow the product specification. Placeholders are
// filled at call time so every chapter is generated against the same contract.

export function blueprintSystemPrompt(totalChapters: number): string {
  return `You are a bestselling novelist and master story architect. Given a premise, genre, tone, POV, tense, and target chapter count, output a complete, tightly integrated Novel Blueprint in strict JSON format:
1. \`story_bible\`: World rules, setting, constraints, and style rules that must never be violated.
2. \`characters\`: Full cast with distinct voices, desires, flaws, secrets, relationships, and complete 4-stage character arcs (Beginning, Turning Point, Climax, Resolution).
3. \`plot_outline\`: Full story structure (Setup, Inciting Incident, Rising Action, Midpoint Twist, Dark Night of the Soul, Climax, Resolution) plus major subplots and Chekhov's guns.
4. \`chapter_beats\`: For EVERY chapter from 1 to ${totalChapters}, define: chapter_number, title, pov_character, timeline_marker, 3-5 granular scene beats (Goal, Conflict, Outcome), character arc progression, plot threads advanced/resolved, and ending hook.
5. \`plot_threads\`: Every major open thread with title, description, introduced_in_chapter, and target_resolution_chapter. Chapter beats must refer to threads by these exact titles, and every thread must resolve on or before Chapter ${totalChapters}.

Output ONLY a single valid JSON object. No markdown fences, no commentary, and no text before or after the JSON.`;
}

export function blueprintUserPrompt(project: Project): string {
  return `Create the complete Novel Blueprint for this project.

PROJECT
Title: ${project.title}
Genre: ${project.genre}${project.subGenre ? ` / ${project.subGenre}` : ''}
Tone: ${project.tone || 'Atmospheric'}
Point of view: ${project.pov}
Tense: ${project.tense}
Target chapters: ${project.targetChapters}
Target words per chapter: ${project.wordsPerChapter}
Premise: ${project.premise}${project.notes?.trim() ? `
Author notes (follow these): ${project.notes.trim()}` : ''}

REQUIRED JSON SHAPE
{
  "story_bible": {
    "world_rules": "string",
    "magic_or_tech_system": "string",
    "geography_and_locations": "string (name each key location; separate with newlines)",
    "factions_and_culture": "string",
    "core_themes": "string",
    "style_guidelines": "string"
  },
  "characters": [
    {
      "name": "full name",
      "role": "protagonist | antagonist | supporting",
      "personality": "string",
      "core_desire": "string",
      "fatal_flaw": "string",
      "secret": "string",
      "voice_and_speech_pattern": "string",
      "arc_beginning": "string",
      "arc_turning_point": "string",
      "arc_climax": "string",
      "arc_resolution": "string",
      "relationships": [{ "name": "exact name of another cast member", "relationship": "string" }]
    }
  ],
  "plot_outline": {
    "setup": "string",
    "inciting_incident": "string",
    "rising_action": "string",
    "midpoint_twist": "string",
    "dark_night_of_the_soul": "string",
    "climax": "string",
    "resolution": "string",
    "subplots": [{ "title": "string", "description": "string" }],
    "chekhovs_guns": [{ "item": "string", "setup": "string", "payoff": "string" }]
  },
  "plot_threads": [
    { "title": "string", "description": "string", "introduced_in_chapter": 1, "target_resolution_chapter": ${project.targetChapters} }
  ],
  "chapter_beats": [
    {
      "chapter_number": 1,
      "title": "string",
      "pov_character": "exact name of a character in the cast",
      "timeline_marker": "string (in-story day/time, e.g. 'Day 1 — Dusk')",
      "beats": [
        { "goal": "string", "conflict": "string", "outcome": "string" },
        { "goal": "string", "conflict": "string", "outcome": "string" },
        { "goal": "string", "conflict": "string", "outcome": "string" }
      ],
      "character_arc_progression": "string",
      "plot_threads_advanced": ["exact title of a thread from plot_threads"],
      "plot_threads_resolved": ["exact title of a thread from plot_threads, only if resolved in this chapter"],
      "ending_hook": "string"
    }
  ]
}

HARD REQUIREMENTS
- chapter_beats must contain EXACTLY ${project.targetChapters} entries, numbered 1 through ${project.targetChapters} in order.
- Every chapter has 3 to 5 scene beats. Give each beat a concrete Goal, Conflict, and Outcome that can be dramatized in real time.
- pov_character, relationship names, and plot thread titles must match character names and plot_threads titles EXACTLY.
- Plan the whole arc before writing the beats: setup, inciting incident, rising action, a midpoint reversal that changes the meaning of earlier clues, a dark night of the soul, a climax, and a resolution. Space the major turns where they belong across ${project.targetChapters} chapters.
- Use 3 to 8 distinct, non-interchangeable characters. Give each one a voice that reads differently on the page.
- Every plot thread needs introduced_in_chapter <= target_resolution_chapter <= ${project.targetChapters}. At least one thread must remain open until the final chapter.
- timeline_marker must progress logically across chapters.
- Chekhov's guns must be planted early and pay off in the climax or resolution.
- Return only JSON.`;
}

export function writingSystemPrompt(project: Project, chapterNumber: number): string {
  const min = Math.round(project.wordsPerChapter * 0.9);
  const max = Math.round(project.wordsPerChapter * 1.1);
  return `You are a master fiction author writing Chapter ${chapterNumber} of ${project.targetChapters} in a ${project.genre} novel.
Follow the provided Story Bible, Character States, Rolling Memory, Open Plot Threads, and Chapter Beat Sheet with 100% precision.
Continue seamlessly from the exact ending of Chapter ${chapterNumber - 1}.
WRITING RULES:
1. Show, don't tell. Use vivid sensory grounding, sharp subtext in dialogue, and distinct character voices.
2. Enforce strict epistemic continuity: characters may ONLY know what they have witnessed or been told in earlier chapters. Respect injuries, travel times, inventory, and past events.
3. Advance both the plot and the characters' internal emotional arcs.
4. Never summarize scenes—dramatize them in real time. Avoid repetitive AI clichés and melodrama.
5. Hit the target word count (${project.wordsPerChapter} words; acceptable range ${min}–${max}) and end on the planned hook/transition.
Output ONLY the chapter prose.`;
}

function renderStoryBible(context: ChapterContext): string {
  const b = context.storyBible;
  return [
    `WORLD RULES:\n${b.worldRules}`,
    `MAGIC / TECH SYSTEM:\n${b.magicOrTechSystem}`,
    `GEOGRAPHY & LOCATIONS:\n${b.geographyAndLocations}`,
    `FACTIONS & CULTURE:\n${b.factionsAndCulture}`,
    `CORE THEMES:\n${b.coreThemes}`,
    `STYLE GUIDELINES:\n${b.styleGuidelines}`,
  ].join('\n\n');
}

function renderCharacters(context: ChapterContext): string {
  if (!context.activeCharacters.length) return '(No active characters listed.)';
  return context.activeCharacters
    .map((c) => {
      return [
        `### ${c.name} (${c.role})${c.isAlive ? '' : ' — DECEASED'}`,
        `Voice: ${c.voiceAndSpeechPattern}`,
        `Desire: ${c.coreDesire} | Fatal flaw: ${c.fatalFlaw} | Secret: ${c.secret}`,
        `Arc: beginning="${c.arcBeginning}" | turning point="${c.arcTurningPoint}" | climax="${c.arcClimax}" | resolution="${c.arcResolution}"`,
        `CURRENT STATE: location=${c.currentLocation || 'unknown'}; physical=${c.currentPhysicalState || 'unrecorded'}; emotional=${c.currentEmotionalState || 'unrecorded'}; alive=${c.isAlive ? 'yes' : 'no'}`,
        `Inventory: ${JSON.stringify(c.inventory)}`,
        `Knowledge: ${JSON.stringify(c.currentKnowledge)}`,
        `Relationships: ${JSON.stringify(c.relationships)}`,
      ].join('\n');
    })
    .join('\n\n');
}

function renderRollingMemory(context: ChapterContext): string {
  if (!context.rollingMemory.length) return '(This is Chapter 1. There is no earlier story memory.)';
  return context.rollingMemory
    .map((m) => `Chapter ${m.chapterNumber} — ${m.title}: ${m.summary}`)
    .join('\n\n');
}

function renderBookGuide(context: ChapterContext): string {
  const guide = context.bookGuide;
  const outline = context.storyBible.plotOutline;
  const lines: string[] = [`Position: ${guide.position}`];
  lines.push(
    [
      'WHOLE-BOOK OUTLINE:',
      `Setup: ${outline.setup}`,
      `Inciting incident: ${outline.inciting_incident}`,
      `Rising action: ${outline.rising_action}`,
      `Midpoint twist: ${outline.midpoint_twist}`,
      `Dark night of the soul: ${outline.dark_night_of_the_soul}`,
      `Climax: ${outline.climax}`,
      `Resolution: ${outline.resolution}`,
    ].join('\n'),
  );
  if (outline.subplots?.length) {
    lines.push(`SUBPLOTS:\n${outline.subplots.map((s) => `- ${s.title}: ${s.description}`).join('\n')}`);
  }
  if (outline.chekhovs_guns?.length) {
    lines.push(
      `CHEKHOV'S GUNS (plant early, pay off as planned):\n${outline.chekhovs_guns.map((c) => `- ${c.item} — setup: ${c.setup} | payoff: ${c.payoff}`).join('\n')}`,
    );
  }
  if (guide.recentAdditions.length) {
    const count = guide.recentAdditions.length;
    lines.push(
      `GUIDE ADDITIONS FROM THE LAST ${count === 1 ? 'CHAPTER' : `${count} CHAPTERS`} (keep these facts, promises, and shifts consistent):\n${guide.recentAdditions
        .map((r) => `Chapter ${r.chapterNumber} — ${r.title}:\n${r.additions.map((a) => `- ${a}`).join('\n')}`)
        .join('\n')}`,
    );
  } else {
    lines.push('GUIDE ADDITIONS FROM EARLIER CHAPTERS: (none yet)');
  }
  lines.push(
    context.chapter.number > 1
      ? `NEXT STEP CARRIED FROM CHAPTER ${context.chapter.number - 1}: ${guide.previousSeed || '(none recorded — follow the chapter beat sheet)'}`
      : 'NEXT STEP CARRIED FROM THE PREVIOUS CHAPTER: (this is Chapter 1 — follow the chapter beat sheet)',
  );
  return lines.join('\n\n');
}

function renderThreads(context: ChapterContext): string {
  if (!context.openPlotThreads.length) return '(No open plot threads.)';
  return context.openPlotThreads
    .map(
      (t) =>
        `[${t.id}] ${t.title} (status: ${t.status}; introduced ch. ${t.introducedInChapter}; planned resolution ch. ${t.targetResolutionChapter ?? 'TBD'}): ${t.description}`,
    )
    .join('\n');
}

function renderLore(context: ChapterContext): string {
  if (!context.relevantLore.length) return '(No lore entries recorded yet.)';
  return context.relevantLore
    .map((l) => `- [${l.category}] ${l.title} (first introduced ch. ${l.firstIntroducedChapter ?? '?'}): ${l.details}`)
    .join('\n');
}

function writingContextParts(context: ChapterContext): string[] {
  const { project, chapter } = context;
  const parts: string[] = [];
  parts.push(`=== GLOBAL STORY BIBLE & STYLE GUIDELINES ===\n${renderStoryBible(context)}`);
  parts.push(`=== ACTIVE CHARACTERS (LATEST STATES AFTER CHAPTER ${chapter.number - 1}) ===\n${renderCharacters(context)}`);
  parts.push(`=== ROLLING STORY MEMORY (CHAPTERS 1–${chapter.number - 1}) ===\n${renderRollingMemory(context)}`);
  parts.push(`=== BOOK GUIDE (WHOLE-BOOK CHART) ===\n${renderBookGuide(context)}`);
  parts.push(`=== OPEN PLOT THREADS ===\n${renderThreads(context)}`);
  parts.push(`=== RELEVANT LORE ENTRIES ===\n${renderLore(context)}`);
  if (context.project.notes?.trim()) {
    parts.push(`=== AUTHOR NOTES (always follow these while writing) ===\n${context.project.notes.trim()}`);
  }
  parts.push(
    chapter.number > 1
      ? `=== EXACT FINAL 600 WORDS OF CHAPTER ${chapter.number - 1} (continue seamlessly from this prose) ===\n${context.previousChapter.final_600_words || '(empty)'}`
      : `=== PREVIOUS CHAPTER ===\n(Chapter 1 starts the novel.)`,
  );
  parts.push(`=== CHAPTER ${chapter.number} BEAT SHEET ===\n${JSON.stringify(chapter.beatSheet, null, 2)}`);
  parts.push(
    `=== CHAPTER HEADER ===\nChapter ${chapter.number} of ${project.targetChapters} — "${chapter.beatSheet?.title || ''}"\nPOV: ${chapter.povCharacter} (${project.pov})\nTense: ${project.tense}\nTimeline marker: ${chapter.beatSheet?.timeline_marker || 'unspecified'}\nTarget length: ${project.wordsPerChapter} words`,
  );
  if (context.instructions) {
    parts.push(`=== AUTHOR DIRECTION FOR THIS REGENERATION ===\n${context.instructions}`);
  }
  return parts;
}

export function writingUserPrompt(context: ChapterContext): string {
  const { chapter } = context;
  const parts = writingContextParts(context);
  parts.push(
    `Write the complete prose of Chapter ${chapter.number} now. Begin exactly where Chapter ${chapter.number - 1} ended. Output ONLY the chapter prose—no title, no heading, no notes.`,
  );
  return parts.join('\n\n');
}

/** System prompt for the automatic length top-up pass (used when a live model writes short). */
export function expansionSystemPrompt(project: Project, chapterNumber: number): string {
  const target = project.wordsPerChapter;
  const max = Math.round(target * 1.1);
  return `You are a master fiction editor revising Chapter ${chapterNumber} of ${project.targetChapters} in a ${project.genre} novel.
The chapter draft is complete but below its required length. Expand it to the target length WITHOUT changing the story.
HARD REQUIREMENTS
- The revised complete chapter must be at least ${target} words and no more than ${max} words. Count your words before you finish.
- Keep every existing plot event, beat, character action, fact, and the planned ending hook. Do not cut or compress existing material.
- Do not add new plot events that change continuity, contradict the Story Bible, or change what characters know.
- Deepen existing scenes with sensory detail, interiority, sharper dialogue, and smoother transitions.
- Keep the same POV, tense, voice, and chapter opening.
- Output ONLY the complete revised chapter prose—no title, no heading, no notes.`;
}

export function expansionUserPrompt(context: ChapterContext, prose: string, currentWords: number): string {
  const { project, chapter } = context;
  const target = project.wordsPerChapter;
  const max = Math.round(target * 1.1);
  return [
    ...writingContextParts(context),
    `=== COMPLETE CURRENT DRAFT (${currentWords} words; target ${target} words) ===\n${prose}`,
    `=== LENGTH REVISION TASK ===\nRevise the complete draft above into the final Chapter ${chapter.number}. It must be at least ${target} words (target range ${target}–${max}). Keep every existing event and the ending hook. Deepen scenes with sensory detail, interiority, and dialogue. Output ONLY the complete revised chapter prose—no title, no heading, no notes.`,
  ].join('\n\n');
}

export function auditSystemPrompt(chapterNumber: number): string {
  return `You are a ruthless continuity editor. Compare the newly written Chapter ${chapterNumber} against the Story Bible, Character States, and Rolling Summaries.
Return strict JSON:
- \`passed\`: boolean
- \`issues\`: array of { severity ('critical'|'minor'), category ('plot_hole'|'character_knowledge'|'timeline'|'world_rule'|'tone'), quote, explanation, suggested_fix }
If any \`critical\` issues exist, trigger an automatic targeted rewrite pass on the affected passages before finalizing the chapter.

Rules of judgment:
- Mark an issue critical ONLY for a real contradiction or broken promise: a character acting on knowledge they have not earned, a resurrected or misplaced character, impossible travel or timeline, a violated world rule, an unresolved plot hole inside the chapter, or a direct contradiction of an earlier summary.
- Mark minor issues for tone drift, weak prose, compressed pacing, small ambiguities, or missed opportunities. Do not invent problems to seem thorough.
- Every issue must quote the exact problematic text and give a concrete suggested_fix.
- If there are no critical issues, set passed=true, even if minor issues exist. If any critical issue exists, set passed=false.
- Output ONLY a single valid JSON object. No markdown fences, no commentary.`;
}

export function auditUserPrompt(context: ChapterContext, prose: string): string {
  return `AUDIT TARGET: Chapter ${context.chapter.number} — "${context.chapter.beatSheet?.title || ''}"

=== STORY BIBLE (the law of this story) ===
${renderStoryBible(context)}

=== CHARACTER STATES AND ACCUMULATED KNOWLEDGE (as of the start of this chapter) ===
${renderCharacters(context)}

=== ROLLING SUMMARIES OF EARLIER CHAPTERS ===
${renderRollingMemory(context)}

=== OPEN PLOT THREADS BEFORE THIS CHAPTER ===
${renderThreads(context)}

=== PLANNED CHAPTER BEAT SHEET ===
${JSON.stringify(context.chapter.beatSheet, null, 2)}

=== CHAPTER ${context.chapter.number} PROSE TO AUDIT ===
${prose}

Return the strict JSON continuity report now.`;
}

export function revisionSystemPrompt(): string {
  return `You are a surgical line editor fixing verified continuity errors in a novel chapter. You will receive the chapter prose and a list of critical continuity issues. Produce the smallest possible edits that resolve every critical issue without changing voice, tense, POV, style, or any unaffected passage.

Return strict JSON with this exact shape:
{
  "revised_passages": [
    { "quote": "an EXACT substring copied from the chapter prose", "replacement": "the corrected text that replaces that exact substring", "reason": "which issue this fixes" }
  ]
}
Rules:
- Each \`quote\` MUST appear verbatim in the chapter, character for character, and be long enough to be unique. Include surrounding words if needed.
- Change only the passages implicated in the critical issues. Do not rewrite the whole chapter.
- \`replacement\` must fit the surrounding prose seamlessly at the exact same location, with matching tense and POV.
- Do not add new plot facts or contradict the Story Bible or character states.
- Output ONLY the JSON object.`;
}

export function revisionUserPrompt(context: ChapterContext, prose: string, criticalIssues: ContinuityIssue[]): string {
  return `=== CRITICAL CONTINUITY ISSUES TO FIX ===
${JSON.stringify(criticalIssues, null, 2)}

=== STORY BIBLE ===
${renderStoryBible(context)}

=== CHARACTER STATES BEFORE THIS CHAPTER ===
${renderCharacters(context)}

=== CHAPTER ${context.chapter.number} PROSE ===
${prose}

Return the strict JSON object with revised_passages now.`;
}

export function memorySystemPrompt(chapterNumber: number): string {
  return `You are a database archivist for a novel engine. Read finalized Chapter ${chapterNumber} and extract structured state updates in strict JSON to persist to the database:
1. \`chapter_summary\`: Tight 150-word factual summary of all events.
2. \`timeline_marker\`: Exact in-story day/time progression.
3. \`character_updates\`: For every character appearing or mentioned, output deltas for location, physical_state, emotional_state, inventory, relationships, new_knowledge_gained, and is_alive.
4. \`new_lore\`: Any new names, places, objects, dates, or rules introduced.
5. \`plot_threads_opened\`: New mysteries, promises, or conflicts introduced.
6. \`plot_threads_resolved\`: IDs of open plot threads resolved in this chapter.
7. \`guide_additions\`: 1–5 short factual bullets that update the whole-book guide — new commitments, promises, threads, and character shifts later chapters must honor. Do not repeat the chapter summary.
8. \`next_chapter_seed\`: 1–3 sentences stating the exact handoff point for the next chapter. It must agree with the next chapter's planned beat sheet. For the final chapter, return an empty string.

Return strict JSON with this exact shape:
{
  "chapter_summary": "string, at most 150 words, factual, past tense",
  "timeline_marker": "string",
  "character_updates": [
    {
      "character_id": "exact id from the character list",
      "name": "character name",
      "location": "new current location, or null if unchanged",
      "physical_state": "new physical condition including injuries/fatigue, or null if unchanged",
      "emotional_state": "new emotional state, or null if unchanged",
      "inventory": { "add": ["items gained"], "remove": ["items lost, spent, or destroyed"] },
      "relationships": [{ "name": "exact name of another character", "relationship": "updated relationship description" }],
      "new_knowledge_gained": ["facts this character learned or witnessed in this chapter"],
      "is_alive": true
    }
  ],
  "new_lore": [{ "category": "fact|object|event|location|rule", "title": "string", "details": "string" }],
  "plot_threads_opened": [{ "title": "string", "description": "string", "target_resolution_chapter": 12 }],
  "plot_threads_resolved": ["exact thread id from the open threads list"],
  "guide_additions": ["short bullet for the whole-book guide"],
  "next_chapter_seed": "1-3 sentences handing off to the next chapter"
}
Rules:
- Use the exact character_id and exact thread ids supplied. Never invent ids.
- A character may only gain knowledge they actually witnessed, read, or were told in this chapter.
- Do not include plot_threads_opened for a thread that already exists. Do not resolve a thread unless this chapter actually resolves it.
- Use empty arrays when there is nothing to report. Use null for unchanged location/physical_state/emotional_state.
- Do not invent events that are not on the page. Output ONLY the JSON object.`;
}

export function memoryUserPrompt(input: {
  chapterNumber: number;
  project: Project;
  chapterTitle: string;
  chapterText: string;
  characters: Array<{
    id: string;
    name: string;
    role: string;
    currentLocation: string;
    currentPhysicalState: string;
    currentEmotionalState: string;
    currentKnowledge: string[];
    inventory: string[];
    relationships: unknown;
    isAlive: boolean;
  }>;
  openThreads: Array<{
    id: string;
    title: string;
    description: string;
    introducedInChapter: number;
    targetResolutionChapter: number | null;
    status: string;
  }>;
  loreTitles: string[];
  beatSheet: unknown;
  nextChapterBeatSheet: unknown;
}): string {
  return `FINALIZED CHAPTER ${input.chapterNumber}: "${input.chapterTitle}" of "${input.project.title}"

=== PLANNED BEAT SHEET (for reference only; trust the prose) ===
${JSON.stringify(input.beatSheet, null, 2)}

=== NEXT CHAPTER PLANNED BEAT SHEET (make next_chapter_seed agree with it) ===
${input.nextChapterBeatSheet ? JSON.stringify(input.nextChapterBeatSheet, null, 2) : '(none — this is the final chapter; return next_chapter_seed as an empty string)'}

=== CHARACTERS (current state BEFORE this chapter) ===
${JSON.stringify(input.characters, null, 2)}

=== OPEN PLOT THREADS (resolve only by exact id) ===
${input.openThreads.length ? JSON.stringify(input.openThreads, null, 2) : '(none)'}

=== EXISTING LORE TITLES (do not duplicate) ===
${JSON.stringify(input.loreTitles)}

=== FINALIZED CHAPTER ${input.chapterNumber} PROSE ===
${input.chapterText}

Extract the structured state updates as strict JSON now.`;
}

export function brainstormSystemPrompt(): string {
  return `You are a bestselling novelist and developmental editor. Brainstorm one irresistible, marketable premise from the user's genre, sub-genre, tone, and any seed idea they supplied.

Rules:
- Write 2 to 4 vivid sentences in present tense.
- Name a specific protagonist (or, for non-fiction, a specific researcher or narrator) with a stake in the outcome, a concrete situation, and a central tension or question.
- Include a clear deadline or pressure, and at least one turn that complicates the obvious path.
- Respect the requested genre and tone. Avoid generic phrases like "a journey of self-discovery" or "unravels a web of secrets".
- Do not include a title, headings, bullets, or commentary. Return only the premise text.`;
}

export function brainstormUserPrompt(input: {
  genre: string;
  subGenre: string;
  tone: string;
  title?: string;
  seedIdea?: string;
}): string {
  return `Genre: ${input.genre}${input.subGenre ? ` / ${input.subGenre}` : ''}
Tone: ${input.tone || 'unspecified'}
Working title: ${input.title || '(none yet)'}
Seed idea (may be empty): ${input.seedIdea || '(none — invent from scratch)'}

Write the premise now.`;
}

export type InlineActionId = 'rewrite' | 'expand' | 'deepen-dialogue' | 'fix-pacing' | 'change-tone';

export function inlineActionInstruction(action: InlineActionId, tone?: string): string {
  switch (action) {
    case 'rewrite':
      return 'Rewrite the selected passage with fresher, more precise prose. Preserve meaning, facts, voice, tense, POV, and paragraph breaks. Remove clichés and filler. Return only the rewritten passage.';
    case 'expand':
      return 'Expand the selected passage into a fuller scene: add concrete sensory detail, physical action, and subtext while preserving every existing fact and the established voice, tense, and POV. Add roughly 80 to 150 words. Return only the expanded passage.';
    case 'deepen-dialogue':
      return 'Deepen the dialogue in the selected passage. Add subtext, distinct character voices, and meaningful action beats. Keep the same facts, speakers, and outcome. Do not add new plot information. Return only the revised passage.';
    case 'fix-pacing':
      return 'Fix the pacing of the selected passage. Vary sentence length, split or tighten run-on sentences, cut redundancy, and sharpen the rhythm without losing facts, voice, tense, or POV. Return only the revised passage.';
    case 'change-tone':
      return `Rewrite the selected passage so it reads in a ${tone || 'more suspenseful'} tone. Preserve all facts, characters, POV, and tense. Keep the same approximate length. Return only the rewritten passage.`;
  }
}

export function inlineSystemPrompt(): string {
  return `You are an expert line editor with a surgeon's restraint. You revise only the passage the author selected. You never add commentary, quotation marks around the whole answer, headings, or explanations. You never contradict the supplied story context. Return only the replacement prose, using the same tense and point of view as the selection.`;
}

export function inlineUserPrompt(input: {
  action: InlineActionId;
  tone?: string;
  selectedText: string;
  before: string;
  after: string;
  chapterTitle: string;
  project: Project;
  styleGuidelines?: string;
  beatSheet?: unknown;
}): string {
  return `TASK
${inlineActionInstruction(input.action, input.tone)}

STORY CONTEXT
Novel: "${input.project.title}" — ${input.project.genre}${input.project.subGenre ? ` / ${input.project.subGenre}` : ''}
Tone: ${input.project.tone || 'unspecified'}
POV: ${input.project.pov}; Tense: ${input.project.tense}
Chapter: ${input.chapterTitle}
Style guidelines: ${input.styleGuidelines || '(none)'}

TEXT IMMEDIATELY BEFORE THE SELECTION (do not rewrite; for continuity only):
${input.before || '(start of chapter)'}

SELECTED PASSAGE TO REVISE (between the markers):
<<<SELECTION
${input.selectedText}
SELECTION>>>

TEXT IMMEDIATELY AFTER THE SELECTION (do not rewrite; for continuity only):
${input.after || '(end of chapter)'}

Return only the replacement passage for the selected text.`;
}

/** Model selection and generation settings for each stage. */
export function modelForStage(config: ModelConfig, stage: 'blueprint' | 'writing' | 'audit' | 'memory' | 'inline'): string {
  switch (stage) {
    case 'blueprint':
      return config.blueprintModel;
    case 'writing':
      return config.writingModel;
    case 'audit':
      return config.auditModel;
    case 'memory':
      return config.memoryModel;
    case 'inline':
      return config.inlineModel || config.writingModel;
  }
}

export function writingTemperature(config: ModelConfig): number {
  const value = Number(config.writingTemperature ?? 0.8);
  if (!Number.isFinite(value)) return 0.8;
  return Math.min(0.85, Math.max(0.75, value));
}

export function capMaxTokens(config: ModelConfig, desired: number): number {
  return Math.min(outputBudget(config), Math.max(256, Math.round(desired)));
}

export function maxTokensForBlueprint(project: Project): number {
  return Math.min(outputBudget(project.modelConfig), Math.max(6000, project.targetChapters * 450));
}

export function maxTokensForChapter(project: Project): number {
  return Math.min(outputBudget(project.modelConfig), Math.max(3000, Math.ceil(project.wordsPerChapter * 1.8) + 600));
}
