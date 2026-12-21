import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MIGRATIONS } from './migrations';
import { INTERRUPTED_DRAFT_LABEL, wordCount } from '../utils';

declare global {
  // eslint-disable-next-line no-var
  var __storyloomDb: DatabaseSync | undefined;
}

function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured) {
    // turbopackIgnore keeps the bundler from tracing the whole project for a runtime-selected path.
    return path.isAbsolute(configured) ? configured : path.join(/* turbopackIgnore: true */ process.cwd(), configured);
  }
  return path.join(/* turbopackIgnore: true */ process.cwd(), 'data', 'storyloom.db');
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const current = Number(row?.user_version ?? 0);
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

/** How long a job may go without a worker heartbeat before another process may take it. */
export const WORKER_LEASE_MS = 45_000;

function resetChapterRow(db: DatabaseSync, chapterId: string, now: string): void {
  db.prepare(
    `UPDATE chapters SET status = 'planned', content = '', word_count = 0, summary_150_words = NULL,
      timeline_marker = NULL, continuity_report = NULL, audit_passed = NULL, context_snapshot = NULL,
      memory_diff = NULL, memory_before = NULL, memory_after = NULL, memory_stale = 0, updated_at = ?
     WHERE id = ?`,
  ).run(now, chapterId);
}

/**
 * Preserve a chapter caught mid-generation as a version before clearing the live row.
 * The row content is the latest complete draft the pipeline had written; the version can
 * be restored later, so a crash during audit/memory extraction no longer loses the prose.
 */
function preserveInterruptedDraft(
  db: DatabaseSync,
  row: { id: string; project_id: string; chapter_number: number; content: string },
  now: string,
): void {
  const content = row.content.trim();
  if (!content) return;
  const duplicate = db
    .prepare(`SELECT 1 AS found FROM chapter_versions WHERE chapter_id = ? AND content = ? LIMIT 1`)
    .get(row.id, row.content) as { found?: number } | undefined;
  if (duplicate?.found) return;
  const max = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_version FROM chapter_versions WHERE chapter_id = ?')
    .get(row.id) as { max_version?: number } | undefined;
  const versionNumber = Number(max?.max_version || 0) + 1;
  db.prepare(
    `INSERT INTO chapter_versions (id, chapter_id, project_id, chapter_number, version_number, content, word_count, label, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(
    randomUUID(),
    row.id,
    row.project_id,
    row.chapter_number,
    versionNumber,
    row.content,
    wordCount(row.content),
    INTERRUPTED_DRAFT_LABEL,
    now,
  );
}

/**
 * Recover work left behind by a dead server process without touching work that a live
 * worker (possibly another process) is still doing.
 *
 * - Running jobs with a stale or missing worker heartbeat become paused and resumable.
 * - Projects no longer backed by a live running job become paused instead of "writing".
 * - Chapters caught in writing/auditing are saved as an "Interrupted draft" version and
 *   reset to planned so the next attempt starts from a consistent memory state.
 */
function recoverInterruptedWork(db: DatabaseSync, projectId?: string): void {
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - WORKER_LEASE_MS).toISOString();

  if (!projectId) {
    db.prepare(
      `UPDATE jobs SET status = 'paused', updated_at = ?
       WHERE status = 'running'
         AND ((heartbeat_at IS NOT NULL AND heartbeat_at < ?)
           OR (heartbeat_at IS NULL AND created_at < ?))`,
    ).run(now, staleBefore, staleBefore);
    db.prepare(
      `UPDATE projects SET status = 'paused', updated_at = ?
       WHERE status = 'writing'
         AND NOT EXISTS (
           SELECT 1 FROM jobs j
           WHERE j.project_id = projects.id
             AND (
               j.status = 'running'
               OR (j.status = 'paused' AND j.heartbeat_at IS NOT NULL AND j.heartbeat_at >= ?)
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM project_locks l WHERE l.project_id = projects.id AND l.heartbeat_at >= ?
         )`,
    ).run(now, staleBefore, staleBefore);
  }

  const rows = (
    projectId
      ? db
          .prepare(
            `SELECT id, project_id, chapter_number, content FROM chapters
             WHERE status IN ('writing', 'auditing') AND project_id = ?`,
          )
          .all(projectId)
      : db
          .prepare(
            `SELECT c.id, c.project_id, c.chapter_number, c.content FROM chapters c
             WHERE c.status IN ('writing', 'auditing')
               AND NOT EXISTS (
                 SELECT 1 FROM jobs j
                 WHERE j.project_id = c.project_id AND j.status IN ('running', 'paused')
                   AND j.heartbeat_at IS NOT NULL AND j.heartbeat_at >= ?
               )
               AND NOT EXISTS (
                 SELECT 1 FROM project_locks l
                 WHERE l.project_id = c.project_id AND l.heartbeat_at >= ?
               )`,
          )
          .all(staleBefore, staleBefore)
  ) as unknown as Array<{ id: string; project_id: string; chapter_number: number; content: string }>;

  for (const row of rows) {
    preserveInterruptedDraft(db, row, now);
    resetChapterRow(db, row.id, now);
  }
}

/**
 * Force recovery for one project after a worker has claimed a job whose previous owner
 * disappeared. Called by the runner so a fast restart cannot leave a half-written chapter.
 */
export function recoverProjectInterruptedChapters(projectId: string): void {
  const db = getDb();
  try {
    recoverInterruptedWork(db, projectId);
  } catch (error) {
    console.error('[db] failed to recover interrupted chapters:', error);
  }
}

export function getDb(): DatabaseSync {
  if (globalThis.__storyloomDb) return globalThis.__storyloomDb;
  const file = resolveDatabasePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  // Chapter commits are rare and valuable; fsync every commit so a host crash cannot
  // silently lose the last saved chapter or memory snapshot.
  db.exec('PRAGMA synchronous = FULL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 10000;');
  migrate(db);
  try {
    recoverInterruptedWork(db);
  } catch (error) {
    // Tables may not exist during the very first migration; safe to ignore.
    console.error('[db] startup recovery skipped:', error);
  }
  globalThis.__storyloomDb = db;
  return db;
}

/** Run a function inside a SQLite transaction. Do not nest calls. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
