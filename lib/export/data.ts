import { getProject } from '@/lib/db/projects';
import { getStoryBible, listCharacters, listLoreEntries, listPlotThreads } from '@/lib/db/story';
import { listCompletedChapters, listChapters } from '@/lib/db/chapters';
import type { ChapterBeatSheet, Character, LoreEntry, PlotThread, Project, StoryBible } from '@/lib/types';

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

export interface NovelExportChapter {
  chapterNumber: number;
  title: string;
  content: string;
  wordCount: number;
}

export interface NovelExportData {
  project: Project;
  chapters: NovelExportChapter[];
  totalWords: number;
  generatedAt: string;
}

export interface DossierChapterSummary {
  chapterNumber: number;
  title: string;
  status: string;
  wordCount: number;
  timelineMarker: string | null;
  summary: string | null;
  beatSheet: ChapterBeatSheet | null;
  auditPassed: boolean | null;
}

export interface DossierData {
  project: Project;
  storyBible: StoryBible;
  characters: Character[];
  plotThreads: PlotThread[];
  loreEntries: LoreEntry[];
  chapters: DossierChapterSummary[];
  generatedAt: string;
}

export function getNovelExportData(projectId: string): NovelExportData {
  const project = getProject(projectId);
  if (!project) throw new ExportError('Project not found.');
  const chapters = listCompletedChapters(projectId).map((c) => ({
    chapterNumber: c.chapterNumber,
    title: c.title,
    content: c.content,
    wordCount: c.wordCount,
  }));
  if (chapters.length === 0) {
    throw new ExportError('No completed chapters to export yet. Write at least one chapter first.');
  }
  const totalWords = chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
  return { project, chapters, totalWords, generatedAt: new Date().toISOString() };
}

export function getDossierData(projectId: string): DossierData {
  const project = getProject(projectId);
  if (!project) throw new ExportError('Project not found.');
  const storyBible = getStoryBible(projectId);
  if (!storyBible) throw new ExportError('This project has no Story Bible yet. Generate the blueprint first.');
  const chapters = listChapters(projectId).map((c) => ({
    chapterNumber: c.chapterNumber,
    title: c.title,
    status: c.status,
    wordCount: c.wordCount,
    timelineMarker: c.timelineMarker,
    summary: c.summary150Words,
    beatSheet: c.beatSheet,
    auditPassed: c.auditPassed,
  }));
  return {
    project,
    storyBible,
    characters: listCharacters(projectId),
    plotThreads: listPlotThreads(projectId),
    loreEntries: listLoreEntries(projectId),
    chapters,
    generatedAt: new Date().toISOString(),
  };
}

export function subtitleFor(project: Project): string {
  const pieces = [project.genre, project.subGenre].filter(Boolean);
  return pieces.length ? pieces.join(' · ') : 'A Novel';
}

export function dossierToJson(data: DossierData): string {
  return JSON.stringify(
    {
      exported_at: data.generatedAt,
      project: {
        title: data.project.title,
        genre: data.project.genre,
        sub_genre: data.project.subGenre,
        tone: data.project.tone,
        pov: data.project.pov,
        tense: data.project.tense,
        premise: data.project.premise,
        target_chapters: data.project.targetChapters,
        words_per_chapter: data.project.wordsPerChapter,
        status: data.project.status,
      },
      story_bible: {
        world_rules: data.storyBible.worldRules,
        magic_or_tech_system: data.storyBible.magicOrTechSystem,
        geography_and_locations: data.storyBible.geographyAndLocations,
        factions_and_culture: data.storyBible.factionsAndCulture,
        core_themes: data.storyBible.coreThemes,
        style_guidelines: data.storyBible.styleGuidelines,
      },
      plot_outline: data.storyBible.plotOutline,
      characters: data.characters.map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        personality: c.personality,
        core_desire: c.coreDesire,
        fatal_flaw: c.fatalFlaw,
        secret: c.secret,
        voice_and_speech_pattern: c.voiceAndSpeechPattern,
        arc: {
          beginning: c.arcBeginning,
          turning_point: c.arcTurningPoint,
          climax: c.arcClimax,
          resolution: c.arcResolution,
        },
        live_state: {
          current_location: c.currentLocation,
          current_physical_state: c.currentPhysicalState,
          current_emotional_state: c.currentEmotionalState,
          current_knowledge: c.currentKnowledge,
          inventory: c.inventory,
          relationships: c.relationships,
          is_alive: c.isAlive,
        },
      })),
      plot_threads: data.plotThreads.map((t) => ({
        title: t.title,
        description: t.description,
        introduced_in_chapter: t.introducedInChapter,
        target_resolution_chapter: t.targetResolutionChapter,
        resolved_in_chapter: t.resolvedInChapter,
        status: t.status,
      })),
      lore_entries: data.loreEntries.map((l) => ({
        category: l.category,
        title: l.title,
        details: l.details,
        first_introduced_chapter: l.firstIntroducedChapter,
      })),
      chapters: data.chapters.map((c) => ({
        chapter_number: c.chapterNumber,
        title: c.title,
        status: c.status,
        word_count: c.wordCount,
        timeline_marker: c.timelineMarker,
        summary_150_words: c.summary,
        audit_passed: c.auditPassed,
        beat_sheet: c.beatSheet,
      })),
    },
    null,
    2,
  );
}
