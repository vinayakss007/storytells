import type { ProjectOverview } from '@/lib/types';
import { getProject } from './projects';
import { listCharacters, listLoreEntries, listPlotThreads, getStoryBible } from './story';
import { listChapterSummaries } from './chapters';
import { getActiveJob, getLatestJob, getProjectUsage } from './jobs';

export function getProjectOverview(projectId: string): ProjectOverview | null {
  const project = getProject(projectId);
  if (!project) return null;
  const activeJob = getActiveJob(projectId);
  return {
    project,
    storyBible: getStoryBible(projectId),
    characters: listCharacters(projectId),
    plotThreads: listPlotThreads(projectId),
    loreEntries: listLoreEntries(projectId),
    chapters: listChapterSummaries(projectId),
    activeJob,
    latestJob: activeJob ?? getLatestJob(projectId),
    usage: getProjectUsage(projectId),
  };
}
