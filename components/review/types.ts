import type {
  BlueprintPayload,
  ChapterBeatSheet,
  PlotOutline,
  ThreadStatus,
} from '@/lib/types';

export type DraftCharacter = BlueprintPayload['characters'][number] & { id?: string };

export type DraftBeat = ChapterBeatSheet & { id?: string };

export interface DraftState {
  story_bible: BlueprintPayload['story_bible'];
  plot_outline: PlotOutline;
  characters: DraftCharacter[];
  chapter_beats: DraftBeat[];
}

export interface DraftThread {
  id?: string;
  clientKey: string;
  title: string;
  description: string;
  introducedInChapter: number;
  targetResolutionChapter: number | null;
  originalStatus?: ThreadStatus;
  resolvedInChapter?: number | null;
}

let threadKeyCounter = 0;

export function newThreadKey(): string {
  threadKeyCounter += 1;
  return `draft-thread-${Date.now()}-${threadKeyCounter}`;
}
