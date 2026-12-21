import { randomUUID } from 'node:crypto';
import { getDb, nowIso } from '@/lib/db/index';

/**
 * Cross-process mutex for everything that writes one project's story state:
 * background jobs, interactive chapter writes, and blueprint generation.
 *
 * The holder renews `heartbeat_at`; a crashed holder's lease expires and can be
 * taken over. Owners are checked before releasing, so a worker that lost its
 * lease can never delete the new holder's lock.
 */
export const PROJECT_LOCK_LEASE_MS = 90_000;
export const PROJECT_LOCK_HEARTBEAT_MS = 20_000;

export type ProjectLockKind = 'job' | 'write' | 'blueprint';

export interface ProjectLockInfo {
  ownerId: string;
  kind: ProjectLockKind;
  heartbeatAt: string;
  acquiredAt: string;
}

function staleBefore(): string {
  return new Date(Date.now() - PROJECT_LOCK_LEASE_MS).toISOString();
}

/** Unique owner for one pipeline run, for example `write:3f2a...`. */
export function newLockOwner(prefix: ProjectLockKind): string {
  return `${prefix}:${randomUUID()}`;
}

/**
 * Take the project lock atomically. Succeeds when the project is free, the
 * lease is stale, or this owner already holds it (re-entrant renewal).
 */
export function acquireProjectLock(projectId: string, ownerId: string, kind: ProjectLockKind): boolean {
  const now = nowIso();
  const result = getDb()
    .prepare(
      `INSERT INTO project_locks (project_id, owner_id, kind, heartbeat_at, acquired_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         owner_id = excluded.owner_id,
         kind = excluded.kind,
         heartbeat_at = excluded.heartbeat_at,
         acquired_at = CASE
           WHEN project_locks.owner_id = excluded.owner_id THEN project_locks.acquired_at
           ELSE excluded.acquired_at
         END
       WHERE project_locks.owner_id = excluded.owner_id
          OR project_locks.heartbeat_at < ?`,
    )
    .run(projectId, ownerId, kind, now, now, staleBefore());
  return Number(result.changes) > 0;
}

/** Renew the lease. Returns false when another owner has taken the lock. */
export function heartbeatProjectLock(projectId: string, ownerId: string): boolean {
  const result = getDb()
    .prepare('UPDATE project_locks SET heartbeat_at = ? WHERE project_id = ? AND owner_id = ?')
    .run(nowIso(), projectId, ownerId);
  return Number(result.changes) > 0;
}

/** True while this owner still holds the lock (used as a fencing check). */
export function ownsProjectLock(projectId: string, ownerId: string): boolean {
  const row = getDb()
    .prepare('SELECT 1 AS found FROM project_locks WHERE project_id = ? AND owner_id = ?')
    .get(projectId, ownerId) as { found?: number } | undefined;
  return Boolean(row?.found);
}

/** Release only if this owner still holds it. */
export function releaseProjectLock(projectId: string, ownerId: string): void {
  getDb().prepare('DELETE FROM project_locks WHERE project_id = ? AND owner_id = ?').run(projectId, ownerId);
}

/** Current lock, ignoring expired leases. */
export function getProjectLock(projectId: string): ProjectLockInfo | null {
  const row = getDb()
    .prepare(
      `SELECT owner_id, kind, heartbeat_at, acquired_at FROM project_locks
       WHERE project_id = ? AND heartbeat_at >= ?`,
    )
    .get(projectId, staleBefore()) as
    | { owner_id: string; kind: string; heartbeat_at: string; acquired_at: string }
    | undefined;
  if (!row) return null;
  return {
    ownerId: row.owner_id,
    kind: row.kind as ProjectLockKind,
    heartbeatAt: row.heartbeat_at,
    acquiredAt: row.acquired_at,
  };
}

/** True when a live pipeline currently owns this project. */
export function isProjectLocked(projectId: string): boolean {
  return getProjectLock(projectId) !== null;
}
