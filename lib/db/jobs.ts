import { getDb, nowIso, transaction } from './index';
import type { Job, JobStatus, JobType, UsageSummary } from '@/lib/types';
import { randomUUID } from 'node:crypto';

interface JobRow {
  id: string;
  project_id: string;
  type: string;
  status: string;
  current_chapter: number | null;
  total_chapters: number | null;
  progress: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
  used_input_tokens: number;
  used_output_tokens: number;
  used_cost_usd: number;
}

const JOB_SELECT = `
  SELECT j.*,
    COALESCE((SELECT SUM(u.input_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_input_tokens,
    COALESCE((SELECT SUM(u.output_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_output_tokens,
    COALESCE((SELECT SUM(u.cost_usd) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_cost_usd
  FROM jobs j
`;

function rowToJob(row: JobRow): Job {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type as JobType,
    status: row.status as JobStatus,
    currentChapter: row.current_chapter === null ? null : Number(row.current_chapter),
    totalChapters: row.total_chapters === null ? null : Number(row.total_chapters),
    progress: Number(row.progress || 0),
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
    inputTokens: Number(row.used_input_tokens || 0),
    outputTokens: Number(row.used_output_tokens || 0),
    costUsd: Number(row.used_cost_usd || 0),
  };
}

export function getJob(id: string): Job | null {
  const db = getDb();
  const row = db.prepare(`${JOB_SELECT} WHERE j.id = ?`).get(id) as unknown as JobRow | undefined;
  return row ? rowToJob(row) : null;
}

export function getActiveJob(projectId: string): Job | null {
  const db = getDb();
  const row = db
    .prepare(`${JOB_SELECT} WHERE j.project_id = ? AND j.status IN ('pending', 'running', 'paused') ORDER BY j.created_at DESC LIMIT 1`)
    .get(projectId) as unknown as JobRow | undefined;
  return row ? rowToJob(row) : null;
}

export function getLatestJob(projectId: string): Job | null {
  const db = getDb();
  const row = db
    .prepare(`${JOB_SELECT} WHERE j.project_id = ? ORDER BY j.created_at DESC LIMIT 1`)
    .get(projectId) as unknown as JobRow | undefined;
  return row ? rowToJob(row) : null;
}

export function getNextRunningJob(projectId: string): Job | null {
  const db = getDb();
  const row = db
    .prepare(`${JOB_SELECT} WHERE j.project_id = ? AND j.status = 'running' ORDER BY j.created_at ASC LIMIT 1`)
    .get(projectId) as unknown as JobRow | undefined;
  return row ? rowToJob(row) : null;
}

export function hasActiveJob(projectId: string): boolean {
  const row = getActiveJob(projectId);
  return Boolean(row);
}

export interface CreateJobInput {
  projectId: string;
  type: JobType;
  status?: JobStatus;
  currentChapter?: number | null;
  totalChapters?: number | null;
  progress?: number;
}

export function createJob(input: CreateJobInput): Job {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO jobs (id, project_id, type, status, current_chapter, total_chapters, progress, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.projectId,
    input.type,
    input.status ?? 'running',
    input.currentChapter ?? null,
    input.totalChapters ?? null,
    input.progress ?? 0,
    now,
    now,
  );
  return getJob(id)!;
}

export function updateJob(
  id: string,
  patch: Partial<{
    status: JobStatus;
    currentChapter: number | null;
    totalChapters: number | null;
    progress: number;
    error: string | null;
    finishedAt: string | null;
  }>,
): Job | null {
  const db = getDb();
  const map: Record<string, string> = {
    status: 'status',
    currentChapter: 'current_chapter',
    totalChapters: 'total_chapters',
    progress: 'progress',
    error: 'error',
    finishedAt: 'finished_at',
  };
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(map)) {
    if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push((patch as Record<string, unknown>)[key]);
    }
  }
  if (sets.length === 0) return getJob(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getJob(id);
}

export function getRunningJobCount(): number {
  const db = getDb();
  const row = db.prepare(`SELECT COUNT(*) AS count FROM jobs WHERE status = 'running'`).get() as
    | { count: number }
    | undefined;
  return Number(row?.count || 0);
}

// ---------------------------------------------------------------------------
// Usage accounting
// ---------------------------------------------------------------------------

export interface RecordUsageInput {
  projectId: string;
  jobId?: string | null;
  chapterNumber?: number | null;
  stage: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export function recordUsage(input: RecordUsageInput): void {
  const db = getDb();
  transaction(db, () => {
    db.prepare(
      `INSERT INTO usage_events (id, project_id, job_id, chapter_number, stage, provider, model, input_tokens, output_tokens, cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      input.projectId,
      input.jobId ?? null,
      input.chapterNumber ?? null,
      input.stage,
      input.provider,
      input.model,
      Math.round(input.inputTokens || 0),
      Math.round(input.outputTokens || 0),
      input.costUsd || 0,
      nowIso(),
    );
    db.prepare(
      `UPDATE projects SET total_input_tokens = total_input_tokens + ?, total_output_tokens = total_output_tokens + ?,
        total_cost_usd = total_cost_usd + ?, updated_at = ? WHERE id = ?`,
    ).run(
      Math.round(input.inputTokens || 0),
      Math.round(input.outputTokens || 0),
      input.costUsd || 0,
      nowIso(),
      input.projectId,
    );
  });
}

export function getProjectUsage(projectId: string): UsageSummary {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(input_tokens), 0) AS input_tokens, COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(cost_usd), 0) AS cost_usd FROM usage_events WHERE project_id = ?`,
    )
    .get(projectId) as { input_tokens: number; output_tokens: number; cost_usd: number } | undefined;
  return {
    inputTokens: Number(row?.input_tokens || 0),
    outputTokens: Number(row?.output_tokens || 0),
    costUsd: Number(row?.cost_usd || 0),
  };
}
