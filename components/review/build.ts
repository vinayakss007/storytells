import type { PlotOutline, ProjectOverview } from '@/lib/types';
import type { DraftBeat, DraftCharacter, DraftState, DraftThread } from './types';
import { newThreadKey } from './types';

const EMPTY_PLOT_OUTLINE: PlotOutline = {
  setup: '',
  inciting_incident: '',
  rising_action: '',
  midpoint_twist: '',
  dark_night_of_the_soul: '',
  climax: '',
  resolution: '',
  subplots: [],
  chekhovs_guns: [],
};

export function buildDraftFromOverview(overview: ProjectOverview): { draft: DraftState | null; threads: DraftThread[] } {
  const threads: DraftThread[] = overview.plotThreads.map((thread) => ({
    id: thread.id,
    clientKey: thread.id,
    title: thread.title,
    description: thread.description,
    introducedInChapter: thread.introducedInChapter,
    targetResolutionChapter: thread.targetResolutionChapter,
    originalStatus: thread.status,
    resolvedInChapter: thread.resolvedInChapter,
  }));

  const bible = overview.storyBible;
  if (!bible) return { draft: null, threads };

  const characters: DraftCharacter[] = overview.characters.map((character) => ({
    id: character.id,
    name: character.name,
    role: character.role,
    personality: character.personality,
    core_desire: character.coreDesire,
    fatal_flaw: character.fatalFlaw,
    secret: character.secret,
    voice_and_speech_pattern: character.voiceAndSpeechPattern,
    arc_beginning: character.arcBeginning,
    arc_turning_point: character.arcTurningPoint,
    arc_climax: character.arcClimax,
    arc_resolution: character.arcResolution,
    relationships: character.relationships.map((rel) => ({ ...rel })),
  }));

  const chapters = [...overview.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  const chapterBeats: DraftBeat[] = chapters.map((chapter, index) => {
    const sheet = chapter.beatSheet;
    if (sheet) {
      return {
        id: chapter.id,
        chapter_number: chapter.chapterNumber,
        title: sheet.title || chapter.title,
        pov_character: sheet.pov_character || chapter.povCharacterName || characters[0]?.name || '',
        timeline_marker: sheet.timeline_marker,
        beats: sheet.beats.map((beat) => ({ ...beat })),
        character_arc_progression: sheet.character_arc_progression,
        plot_threads_advanced: [...sheet.plot_threads_advanced],
        plot_threads_resolved: [...sheet.plot_threads_resolved],
        ending_hook: sheet.ending_hook,
      };
    }
    return {
      id: chapter.id,
      chapter_number: chapter.chapterNumber ?? index + 1,
      title: chapter.title,
      pov_character: chapter.povCharacterName || characters[0]?.name || '',
      timeline_marker: '',
      beats: [],
      character_arc_progression: '',
      plot_threads_advanced: [],
      plot_threads_resolved: [],
      ending_hook: '',
    };
  });

  return {
    draft: {
      story_bible: {
        world_rules: bible.worldRules,
        magic_or_tech_system: bible.magicOrTechSystem,
        geography_and_locations: bible.geographyAndLocations,
        factions_and_culture: bible.factionsAndCulture,
        core_themes: bible.coreThemes,
        style_guidelines: bible.styleGuidelines,
      },
      plot_outline: {
        ...EMPTY_PLOT_OUTLINE,
        ...bible.plotOutline,
        subplots: (bible.plotOutline.subplots || []).map((item) => ({ ...item })),
        chekhovs_guns: (bible.plotOutline.chekhovs_guns || []).map((item) => ({ ...item })),
      },
      characters,
      chapter_beats: chapterBeats,
    },
    threads,
  };
}

export function makeEmptyThread(introducedInChapter: number, targetChapters: number): DraftThread {
  return {
    clientKey: newThreadKey(),
    title: 'New plot thread',
    description: '',
    introducedInChapter,
    targetResolutionChapter: Math.min(targetChapters, Math.max(introducedInChapter, introducedInChapter + 3)),
  };
}
