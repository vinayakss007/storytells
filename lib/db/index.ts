import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS } from './migrations';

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

export function getDb(): DatabaseSync {
  if (globalThis.__storyloomDb) return globalThis.__storyloomDb;
  const file = resolveDatabasePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 10000;');
  migrate(db);
  // A running job cannot survive a server restart. Make it resumable.
  try {
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE jobs SET status = 'paused', updated_at = ? WHERE status = 'running'`,
    ).run(now);
    db.prepare(
      `UPDATE projects SET status = 'paused', updated_at = ? WHERE status = 'writing'`,
    ).run(now);
    // A chapter caught mid-generation never committed memory. Reset it to planned.
    // Previous drafts stay available in chapter_versions for one-click restore.
    db.prepare(
      `UPDATE chapters SET status = 'planned', content = '', word_count = 0, summary_150_words = NULL,
        timeline_marker = NULL, continuity_report = NULL, audit_passed = NULL, context_snapshot = NULL,
        memory_diff = NULL, memory_before = NULL, memory_after = NULL, memory_stale = 0, updated_at = ?
       WHERE status IN ('writing', 'auditing')`,
    ).run(now);
  } catch {
    // Tables may not exist during the very first migration; safe to ignore.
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
