import { getDb, nowIso, transaction, WORKER_LEASE_MS } from './index';
import type {
  Job,
  JobEvent,
  JobSource,
  JobStatus,
  JobType,
  TaskDetail,
  TaskListItem,
  UsageSummary,
  WorkerStatus,
} from '@/lib/types';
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
  auto_resume: number;
  auto_retries: number;
  used_input_tokens: number;
  used_output_tokens: number;
  used_cost_usd: number;
  requested_by_id: string | null;
  requested_by_name: string | null;
  source: string | null;
  phase: string | null;
  heartbeat_at: string | null;
  worker_id: string | null;
}

const JOB_SELECT = `
  SELECT j.*,
    COALESCE((SELECT SUM(u.input_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_input_tokens,
    COALESCE((SELECT SUM(u.output_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_output_tokens,
    COALESCE((SELECT SUM(u.cost_usd) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_cost_usd,
    COALESCE(actor.display_name, '') AS requested_by_name
  FROM jobs j
  LEFT JOIN users actor ON actor.id = j.requested_by_id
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
    autoResume: Boolean(row.auto_resume),
    autoRetries: Number(row.auto_retries || 0),
    inputTokens: Number(row.used_input_tokens || 0),
    outputTokens: Number(row.used_output_tokens || 0),
    costUsd: Number(row.used_cost_usd || 0),
    requestedById: row.requested_by_id || null,
    requestedByName: row.requested_by_name || 'Guest',
    source: (row.source || 'workspace') as JobSource,
    phase: row.phase || null,
    heartbeatAt: row.heartbeat_at || null,
    workerId: row.worker_id || null,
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

export function listActiveJobs(): Job[] {
  const db = getDb();
  const rows = db
    .prepare(`${JOB_SELECT} WHERE j.status IN ('pending', 'running', 'paused') ORDER BY j.created_at DESC`)
    .all() as unknown as JobRow[];
  return rows.map(rowToJob);
}

export interface CreateJobInput {
  projectId: string;
  type: JobType;
  status?: JobStatus;
  currentChapter?: number | null;
  totalChapters?: number | null;
  progress?: number;
  /** Defaults to true so the supervisor can resume or retry the job without user action. */
  autoResume?: boolean;
  requestedById?: string | null;
  source?: JobSource;
  phase?: string | null;
}

export function createJob(input: CreateJobInput): Job {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO jobs (id, project_id, type, status, current_chapter, total_chapters, progress, auto_resume, auto_retries,
       requested_by_id, source, phase, heartbeat_at, worker_id, last_progress_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
  ).run(
    id,
    input.projectId,
    input.type,
    input.status ?? 'running',
    input.currentChapter ?? null,
    input.totalChapters ?? null,
    input.progress ?? 0,
    input.autoResume === false ? 0 : 1,
    input.requestedById ?? null,
    input.source ?? 'workspace',
    input.phase ?? null,
    now,
    now,
    now,
  );
  return getJob(id)!;
}

/** Old failed or stopped jobs stay stopped when a new job starts for the same project. */
export function retireAutoResumeJobs(projectId: string): void {
  getDb()
    .prepare(
      `UPDATE jobs SET auto_resume = 0 WHERE project_id = ? AND status IN ('failed', 'stopped') AND auto_resume = 1`,
    )
    .run(projectId);
}

export type JobPatch = Partial<{
  status: JobStatus;
  currentChapter: number | null;
  totalChapters: number | null;
  progress: number;
  error: string | null;
  finishedAt: string | null;
  autoResume: boolean;
  autoRetries: number;
  phase: string | null;
  heartbeatAt: string | null;
  workerId: string | null;
}>;

const JOB_PATCH_COLUMNS: Record<keyof JobPatch, string> = {
  status: 'status',
  currentChapter: 'current_chapter',
  totalChapters: 'total_chapters',
  progress: 'progress',
  error: 'error',
  finishedAt: 'finished_at',
  autoResume: 'auto_resume',
  autoRetries: 'auto_retries',
  phase: 'phase',
  heartbeatAt: 'heartbeat_at',
  workerId: 'worker_id',
};

function buildJobPatch(patch: JobPatch): { sets: string[]; values: any[] } {
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(JOB_PATCH_COLUMNS) as Array<[keyof JobPatch, string]>) {
    if (!(key in patch) || patch[key] === undefined) continue;
    sets.push(`${column} = ?`);
    const raw = patch[key];
    values.push(key === 'autoResume' ? (raw ? 1 : 0) : raw);
  }
  return { sets, values };
}

export function updateJob(id: string, patch: JobPatch): Job | null {
  const { sets, values } = buildJobPatch(patch);
  if (sets.length === 0) return getJob(id);
  sets.push('updated_at = ?', 'last_progress_at = ?');
  values.push(nowIso(), nowIso(), id);
  getDb().prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getJob(id);
}

/**
 * Apply a patch only if the job is still in one of `from` (and optionally still
 * auto-resumable). This is the compare-and-swap used by user controls and the
 * supervisor so a stale read can never resurrect a stopped/completed job or
 * clobber another worker's lease.
 */
export function transitionJob(
  id: string,
  from: JobStatus[],
  patch: JobPatch,
  options: { autoResume?: boolean } = {},
): Job | null {
  if (from.length === 0) return null;
  const { sets, values } = buildJobPatch(patch);
  if (sets.length === 0) return getJob(id);
  const conditions = [`id = ?`, `status IN (${from.map(() => '?').join(', ')})`];
  const conditionValues: any[] = [id, ...from];
  if (options.autoResume !== undefined) {
    conditions.push('auto_resume = ?');
    conditionValues.push(options.autoResume ? 1 : 0);
  }
  sets.push('updated_at = ?', 'last_progress_at = ?');
  values.push(nowIso(), nowIso(), ...conditionValues);
  const result = getDb()
    .prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE ${conditions.join(' AND ')}`)
    .run(...values);
  return Number(result.changes) > 0 ? getJob(id) : null;
}

/** Lightweight liveness marker written while a job is actively executing. */
export function heartbeatJob(id: string, workerId: string): void {
  try {
    // Keep the lease alive while a paused job is still finishing its current model call.
    // This prevents another process from claiming the job while this worker is winding down.
    getDb()
      .prepare(`UPDATE jobs SET heartbeat_at = ?, worker_id = ? WHERE id = ? AND status IN ('running', 'paused')`)
      .run(nowIso(), workerId, id);
  } catch {
    // Heartbeat failures must never crash the runner.
  }
}

/**
 * Atomically take ownership of a running job. A job is claimable when it has no owner,
 * the same worker already owns it, or the previous owner's heartbeat is stale. The
 * conditional UPDATE is the cross-process lock that keeps web and worker processes
 * from writing the same project twice.
 */
export function claimJob(jobId: string, workerId: string): boolean {
  const now = nowIso();
  const staleBefore = new Date(Date.now() - WORKER_LEASE_MS).toISOString();
  const result = getDb()
    .prepare(
      `UPDATE jobs SET worker_id = ?, heartbeat_at = ?, updated_at = ?, last_progress_at = ?
       WHERE id = ? AND status = 'running'
         AND (worker_id IS NULL OR worker_id = ? OR heartbeat_at IS NULL OR heartbeat_at < ?)`,
    )
    .run(workerId, now, now, now, jobId, workerId, staleBefore);
  return Number(result.changes) > 0;
}

/**
 * Graceful-shutdown hook: pause every job this worker owns and clear its lease so a
 * restarted worker can resume immediately instead of waiting for the lease to expire.
 * Returns the affected project IDs.
 */
export function pauseRunningJobsForWorker(workerId: string): string[] {
  const db = getDb();
  const now = nowIso();
  const projects = db
    .prepare(`SELECT DISTINCT project_id FROM jobs WHERE worker_id = ? AND status = 'running'`)
    .all(workerId) as unknown as Array<{ project_id: string }>;
  db.prepare(
    `UPDATE jobs SET status = 'paused', heartbeat_at = NULL, updated_at = ?, last_progress_at = ?
     WHERE worker_id = ? AND status = 'running'`,
  ).run(now, now, workerId);
  return projects.map((row) => row.project_id);
}

export function appendJobEvent(jobId: string, projectId: string, type: string, message: string): void {
  try {
    getDb()
      .prepare(
        `INSERT INTO job_events (id, job_id, project_id, type, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), jobId, projectId, type, message.slice(0, 1000), nowIso());
  } catch (error) {
    console.error('[jobs] failed to append job event:', error);
  }
}

export function listJobEvents(jobId: string): JobEvent[] {
  const rows = getDb()
    .prepare(
      `SELECT id, job_id, project_id, type, message, created_at
       FROM job_events WHERE job_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 500`,
    )
    .all(jobId) as unknown as Array<{
    id: string;
    job_id: string;
    project_id: string;
    type: string;
    message: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    projectId: row.project_id,
    type: row.type,
    message: row.message,
    createdAt: row.created_at,
  }));
}

interface TaskRow extends JobRow {
  project_title: string;
  project_status: string;
  project_owner_name: string | null;
}

const TASK_SELECT = `
  SELECT j.*,
    COALESCE((SELECT SUM(u.input_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_input_tokens,
    COALESCE((SELECT SUM(u.output_tokens) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_output_tokens,
    COALESCE((SELECT SUM(u.cost_usd) FROM usage_events u WHERE u.job_id = j.id), 0) AS used_cost_usd,
    COALESCE(actor.display_name, '') AS requested_by_name,
    p.title AS project_title,
    p.status AS project_status,
    COALESCE(project_owner.display_name, '') AS project_owner_name
  FROM jobs j
  JOIN projects p ON p.id = j.project_id
  LEFT JOIN users actor ON actor.id = j.requested_by_id
  LEFT JOIN users project_owner ON project_owner.id = p.owner_id
`;

function rowToTask(row: TaskRow): TaskListItem {
  return {
    ...rowToJob(row),
    projectTitle: row.project_title,
    projectStatus: row.project_status as TaskListItem['projectStatus'],
    projectOwnerName: row.project_owner_name || 'Guest',
  };
}

/** All background work, active first, then newest history. */
export function listTasks(): TaskListItem[] {
  const rows = getDb()
    .prepare(
      `${TASK_SELECT}
       ORDER BY CASE WHEN j.status IN ('running', 'pending', 'paused') THEN 0 ELSE 1 END,
         j.created_at DESC
       LIMIT 200`,
    )
    .all() as unknown as TaskRow[];
  return rows.map(rowToTask);
}

export function getTaskDetail(jobId: string): TaskDetail | null {
  const row = getDb()
    .prepare(`${TASK_SELECT} WHERE j.id = ?`)
    .get(jobId) as unknown as TaskRow | undefined;
  if (!row) return null;
  return { ...rowToTask(row), events: listJobEvents(jobId) };
}

// ---------------------------------------------------------------------------
// Worker heartbeat (persisted in app_settings so the Tasks page can show liveness)
// ---------------------------------------------------------------------------

const WORKER_HEARTBEAT_KEY = 'worker:heartbeat';
const WORKER_ONLINE_WINDOW_MS = 45_000;

export interface WorkerHeartbeatInput {
  workerId: string;
  pid: number;
  startedAt: string;
  activeProjects: number;
}

export function writeWorkerHeartbeat(input: WorkerHeartbeatInput): void {
  try {
    const value = JSON.stringify({ ...input, lastHeartbeatAt: nowIso() });
    getDb()
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(WORKER_HEARTBEAT_KEY, value, nowIso());
  } catch (error) {
    console.error('[jobs] failed to write worker heartbeat:', error);
  }
}

/**
 * A running job with a stale heartbeat and no live worker (for example a web-only
 * deployment after the worker died) is set back to paused so it can be resumed.
 * Called from read-only task routes; a no-op while any worker is online.
 */
export function demoteOrphanedRunningJobs(): number {
  if (readWorkerHeartbeat().online) return 0;
  const db = getDb();
  const now = nowIso();
  const staleBefore = new Date(Date.now() - WORKER_LEASE_MS).toISOString();
  return transaction(db, () => {
    const rows = db
      .prepare(
        `SELECT id, project_id FROM jobs
         WHERE status = 'running'
           AND ((heartbeat_at IS NOT NULL AND heartbeat_at < ?)
             OR (heartbeat_at IS NULL AND created_at < ?))`,
      )
      .all(staleBefore, staleBefore) as unknown as Array<{ id: string; project_id: string }>;
    for (const row of rows) {
      db.prepare(`UPDATE jobs SET status = 'paused', updated_at = ?, last_progress_at = ? WHERE id = ? AND status = 'running'`).run(
        now,
        now,
        row.id,
      );
      db.prepare(`UPDATE projects SET status = 'paused', updated_at = ? WHERE id = ? AND status = 'writing'`).run(now, row.project_id);
    }
    return rows.length;
  });
}

export function readWorkerHeartbeat(): WorkerStatus {
  try {
    const row = getDb()
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(WORKER_HEARTBEAT_KEY) as { value: string } | undefined;
    if (!row) {
      return { online: false, workerId: null, pid: null, startedAt: null, lastHeartbeatAt: null, activeProjects: 0 };
    }
    const parsed = JSON.parse(row.value) as {
      workerId?: string;
      pid?: number;
      startedAt?: string;
      lastHeartbeatAt?: string;
      activeProjects?: number;
    };
    const last = parsed.lastHeartbeatAt || null;
    const online = Boolean(last && Date.now() - new Date(last).getTime() <= WORKER_ONLINE_WINDOW_MS);
    return {
      online,
      workerId: parsed.workerId || null,
      pid: typeof parsed.pid === 'number' ? parsed.pid : null,
      startedAt: parsed.startedAt || null,
      lastHeartbeatAt: last,
      activeProjects: Number(parsed.activeProjects || 0),
    };
  } catch {
    return { online: false, workerId: null, pid: null, startedAt: null, lastHeartbeatAt: null, activeProjects: 0 };
  }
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
