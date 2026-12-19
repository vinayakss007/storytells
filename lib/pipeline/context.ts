import type { ChapterContext, Character, LoreEntry, Project } from '@/lib/types';
import { getProject } from '@/lib/db/projects';
import { getChapterByNumber, listCompletedChapters } from '@/lib/db/chapters';
import { getStoryBible, listCharacters, listLoreEntries, listPlotThreads } from '@/lib/db/story';
import { takeTailWords } from '@/lib/utils';

const COMMON_WORD_NAMES = new Set([
  'will', 'may', 'mark', 'grace', 'hope', 'rose', 'art', 'grant', 'chase', 'miles', 'reed', 'hunter',
  'mason', 'faith', 'joy', 'summer', 'winter', 'autumn', 'dawn', 'sky', 'river', 'storm', 'crane',
  'read', 'writer', 'page', 'hero', 'king', 'queen', 'prince', 'lady', 'lord', 'saint', 'angel',
  'guy', 'jack', 'frank', 'drew', 'wade', 'lane', 'clay', 'cole', 'dean', 'neil', 'noel', 'jean',
]);

export class ContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextError';
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsCharacter(text: string, character: Character): boolean {
  const haystack = text || '';
  const lower = haystack.toLowerCase();
  const full = character.name.trim().toLowerCase();
  if (!full) return false;
  if (new RegExp(`(^|[^a-z])${escapeRegExp(full)}($|[^a-z])`, 'i').test(haystack)) return true;
  const first = full.split(/\s+/)[0] || '';
  if (first.length >= 4 && first !== full && !COMMON_WORD_NAMES.has(first)) {
    return new RegExp(`(^|[^a-z])${escapeRegExp(first)}($|[^a-z])`, 'i').test(lower);
  }
  return false;
}

function beatTextFor(chapter: Awaited<ReturnType<typeof getChapterByNumber>>): string {
  if (!chapter?.beatSheet) return '';
  const bs = chapter.beatSheet;
  return [
    bs.title,
    ...bs.beats.flatMap((b) => [b.goal, b.conflict, b.outcome]),
    bs.character_arc_progression,
    bs.ending_hook,
    ...bs.plot_threads_advanced,
    ...bs.plot_threads_resolved,
  ].join('\n');
}

function trimCharacterForContext(c: Character): ChapterContext['activeCharacters'][number] {
  return {
    id: c.id,
    name: c.name,
    role: c.role,
    personality: c.personality,
    coreDesire: c.coreDesire,
    fatalFlaw: c.fatalFlaw,
    secret: c.secret,
    voiceAndSpeechPattern: c.voiceAndSpeechPattern,
    arcBeginning: c.arcBeginning,
    arcTurningPoint: c.arcTurningPoint,
    arcClimax: c.arcClimax,
    arcResolution: c.arcResolution,
    currentLocation: c.currentLocation,
    currentPhysicalState: c.currentPhysicalState,
    currentEmotionalState: c.currentEmotionalState,
    currentKnowledge: c.currentKnowledge,
    inventory: c.inventory,
    relationships: c.relationships,
    isAlive: c.isAlive,
  };
}

/**
 * Assemble the deterministic Stage 2 context packet for Chapter N.
 * The packet depends only on persisted rows, so previewing it never calls a model.
 */
export function buildChapterContext(
  projectId: string,
  chapterNumber: number,
  options: { instructions?: string } = {},
): ChapterContext {
  const project = getProject(projectId);
  if (!project) throw new ContextError('Project not found.');
  const chapter = getChapterByNumber(projectId, chapterNumber);
  if (!chapter) throw new ContextError(`Chapter ${chapterNumber} not found.`);
  const bible = getStoryBible(projectId);
  if (!bible) throw new ContextError('This project has no Story Bible yet. Generate the blueprint first.');

  const allCharacters = listCharacters(projectId);
  const beatText = beatTextFor(chapter);
  const povCharacter =
    allCharacters.find((c) => c.id === chapter.povCharacterId) ||
    allCharacters.find((c) => c.name.trim().toLowerCase() === (chapter.beatSheet?.pov_character || '').trim().toLowerCase()) ||
    allCharacters.find((c) => c.role === 'protagonist') ||
    null;

  const activeCharacters = allCharacters.filter((c) => c.id === povCharacter?.id || mentionsCharacter(beatText, c));
  // A chapter always has its viewpoint character even when the beat sheet does not repeat the name.
  if (povCharacter && !activeCharacters.some((c) => c.id === povCharacter.id)) activeCharacters.unshift(povCharacter);

  const completedBefore = listCompletedChapters(projectId).filter((c) => c.chapterNumber < chapterNumber);
  const rollingMemory = completedBefore.map((c) => ({
    chapterNumber: c.chapterNumber,
    title: c.title,
    summary: c.summary150Words || '(summary not yet extracted)',
  }));

  const openPlotThreads = listPlotThreads(projectId)
    .filter((t) => t.status !== 'resolved' && t.introducedInChapter <= chapterNumber)
    .map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      introducedInChapter: t.introducedInChapter,
      targetResolutionChapter: t.targetResolutionChapter,
      status: t.status,
    }));

  const allLore = listLoreEntries(projectId);
  const priorLore = allLore.filter(
    (l) => l.firstIntroducedChapter === null || l.firstIntroducedChapter < chapterNumber,
  );
  const relevantLore = selectRelevantLore(priorLore, beatText, activeCharacters, allCharacters, chapterNumber);

  const previous = chapterNumber > 1 ? getChapterByNumber(projectId, chapterNumber - 1) : null;
  const previousTail =
    previous && previous.status === 'completed' && previous.content
      ? takeTailWords(previous.content, 600)
      : '';

  // The next chapter is already planned, so this chapter can plant setups it pays off.
  const next = chapterNumber < project.targetChapters ? getChapterByNumber(projectId, chapterNumber + 1) : null;
  const nextBeatSheet = next?.beatSheet ?? null;
  const nextChapter = nextBeatSheet
    ? {
        number: next!.chapterNumber,
        title: nextBeatSheet.title,
        povCharacter: nextBeatSheet.pov_character,
        timelineMarker: nextBeatSheet.timeline_marker,
        beats: nextBeatSheet.beats,
        threadsAdvanced: nextBeatSheet.plot_threads_advanced,
        threadsResolved: nextBeatSheet.plot_threads_resolved,
        endingHook: nextBeatSheet.ending_hook,
      }
    : null;

  // Pairwise relationships among the active cast, so the writer stages interactions deliberately.
  const interactions: NonNullable<ChapterContext['interactions']> = [];
  for (const character of activeCharacters) {
    for (const relation of character.relationships || []) {
      const target = activeCharacters.find((c) => c.name.trim().toLowerCase() === relation.name.trim().toLowerCase());
      if (!target || target.id === character.id) continue;
      const key = [character.name, target.name].sort().join('|');
      if (interactions.some((item) => [item.characters[0], item.characters[1]].sort().join('|') === key)) continue;
      interactions.push({ characters: [character.name, target.name], relationship: relation.relationship });
    }
  }

  // Lore turned into incident seeds: entries that touch the active cast or the threads this chapter advances.
  const activeNames = activeCharacters.map((c) => c.name);
  const advancedThreads = chapter.beatSheet?.plot_threads_advanced || [];
  const scoredLore = priorLore
    .map((lore) => {
      const haystack = `${lore.title} ${lore.details}`.toLowerCase();
      const relatedCharacters = activeNames.filter((name) => name.length >= 4 && haystack.includes(name.toLowerCase()));
      const threadHit = advancedThreads.some((thread) => haystack.includes(thread.toLowerCase()));
      return { lore, relatedCharacters, score: relatedCharacters.length * 2 + (threadHit ? 3 : 0) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  const incidentSeeds = (scoredLore.length ? scoredLore : priorLore.slice(-3).map((lore) => ({ lore, relatedCharacters: [] }))).map(
    ({ lore, relatedCharacters }) => ({
      title: lore.title,
      category: lore.category,
      details: lore.details,
      relatedCharacters,
    }),
  );

  // The book guide is derived on every call: no extra table and no extra LLM call.
  // Additions come only from the last 3 completed chapters; the seed comes from the previous chapter.
  const recentGuideAdditions = completedBefore
    .slice(-3)
    .map((c) => ({
      chapterNumber: c.chapterNumber,
      title: c.title,
      additions: (c.memoryDiff?.guide_additions || []).map((a) => a.trim()).filter(Boolean),
    }))
    .filter((c) => c.additions.length > 0);
  const previousSeed = previous?.memoryDiff?.next_chapter_seed?.trim() || '';

  const context: ChapterContext = {
    project: {
      title: project.title,
      genre: project.genre,
      subGenre: project.subGenre,
      tone: project.tone,
      pov: project.pov,
      tense: project.tense,
      premise: project.premise,
      notes: project.notes || '',
      targetChapters: project.targetChapters,
      wordsPerChapter: project.wordsPerChapter,
    },
    chapter: {
      number: chapter.chapterNumber,
      totalChapters: project.targetChapters,
      povCharacter: povCharacter?.name || chapter.beatSheet?.pov_character || 'Unknown',
      beatSheet: chapter.beatSheet,
    },
    storyBible: {
      worldRules: bible.worldRules,
      magicOrTechSystem: bible.magicOrTechSystem,
      geographyAndLocations: bible.geographyAndLocations,
      factionsAndCulture: bible.factionsAndCulture,
      coreThemes: bible.coreThemes,
      styleGuidelines: bible.styleGuidelines,
      plotOutline: bible.plotOutline,
    },
    activeCharacters: activeCharacters.map(trimCharacterForContext),
    rollingMemory,
    openPlotThreads,
    relevantLore: relevantLore.map((l) => ({
      id: l.id,
      category: l.category,
      title: l.title,
      details: l.details,
      firstIntroducedChapter: l.firstIntroducedChapter,
    })),
    previousChapter: {
      number: previous ? previous.chapterNumber : null,
      final_600_words: previousTail,
    },
    bookGuide: {
      position: `Chapter ${chapterNumber} of ${project.targetChapters}`,
      recentAdditions: recentGuideAdditions,
      previousSeed,
    },
    nextChapter,
    interactions,
    incidentSeeds,
  };

  if (options.instructions && options.instructions.trim()) {
    context.instructions = options.instructions.trim();
  }
  return context;
}

function selectRelevantLore(
  priorLore: LoreEntry[],
  beatText: string,
  activeCharacters: ChapterContext['activeCharacters'],
  allCharacters: Character[],
  chapterNumber: number,
): LoreEntry[] {
  const MAX_LORE = 36;
  if (priorLore.length <= MAX_LORE) return priorLore;

  const haystack = `${beatText}\n${activeCharacters.map((c) => c.name).join(' ')}`.toLowerCase();
  const keywords = new Set(
    haystack
      .split(/[^a-z0-9']+/)
      .filter((word) => word.length >= 5)
      .slice(0, 200),
  );
  const characterNames = allCharacters.map((c) => c.name.toLowerCase());

  const scored = priorLore.map((lore, index) => {
    let score = 0;
    const title = lore.title.toLowerCase();
    if (haystack.includes(title)) score += 12;
    for (const keyword of keywords) {
      if (title.includes(keyword)) score += 3;
    }
    if (characterNames.some((name) => lore.details.toLowerCase().includes(name))) score += 1;
    const intro = lore.firstIntroducedChapter ?? 0;
    if (intro === chapterNumber - 1) score += 4;
    if (intro === chapterNumber - 2) score += 2;
    // Stable tie-breaker: original order.
    return { lore, score, index };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored
    .slice(0, MAX_LORE)
    .sort((a, b) => {
      const ai = a.lore.firstIntroducedChapter ?? 0;
      const bi = b.lore.firstIntroducedChapter ?? 0;
      return ai - bi || a.index - b.index;
    })
    .map((item) => item.lore);
}

/** Human-readable estimate used in the Memory Inspector. */
export function estimateContextTokens(context: ChapterContext): number {
  return Math.max(1, Math.ceil(JSON.stringify(context).length / 4));
}

export function projectFromContext(context: ChapterContext): Pick<Project, 'title' | 'genre' | 'subGenre' | 'tone' | 'pov' | 'tense' | 'premise' | 'targetChapters' | 'wordsPerChapter'> {
  return context.project;
}
