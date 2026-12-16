import type { ContinuityReport, Job, MemoryExtraction, UsageSummary } from '@/lib/types';

export interface StreamState {
  chapterNumber: number;
  mode: 'write' | 'regenerate';
  stage: string;
  message: string;
  text: string;
  wordCount: number;
  audit: ContinuityReport | null;
  memory: MemoryExtraction | null;
  rewriteAttempts: number;
}

export interface JobInfo {
  job: Job | null;
  activeJob: Job | null;
  usage: UsageSummary;
  runnerActive: boolean;
}
