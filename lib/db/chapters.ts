import { getDb, nowIso } from './index';
import type {
  Chapter,
  ChapterBeatSheet,
  ChapterContext,
  ChapterDetail,
  ChapterStatus,
  ChapterSummary,
  ChapterVersion,
  ContinuityReport,
  MemoryExtraction,
  MemoryState,
} from '@/lib/types';
import { randomUUID } from 'node:crypto';
import { safeJsonParse, wordCount as countWords } from '@/lib/utils';

interface ChapterRow {
  id: string;
  project_id: string;
  chapter_number: number;
  title: string;
  pov_character_id: string | null;
  beat_sheet: string;
  content: string;
  word_count: number;
  summary_150_words: string | null;
  timeline_marker: string | null;
  status: string;
  continuity_report: string | null;
  audit_passed: number | null;
  context_snapshot: string | null;
  memory_diff: string | null;
  memory_before: string | null;
  memory_after: string | null;
  memory_stale: number;
  created_at: string;
  updated_at: string;
}

function rowToChapter(row: ChapterRow): Chapter {
  return {
    id: row.id,
    projectId: row.project_id,
    chapterNumber: Number(row.chapter_number),
    title: row.title,
    povCharacterId: row.pov_character_id,
    beatSheet: safeJsonParse<ChapterBeatSheet | null>(row.beat_sheet, null),
    content: row.content,
    wordCount: Number(row.word_count || 0),
    summary150Words: row.summary_150_words,
    timelineMarker: row.timeline_marker,
    status: row.status as ChapterStatus,
    continuityReport: safeJsonParse<ContinuityReport | null>(row.continuity_report, null),
    auditPassed: row.audit_passed === null ? null : Boolean(row.audit_passed),
    contextSnapshot: safeJsonParse<ChapterContext | null>(row.context_snapshot, null),
    memoryDiff: safeJsonParse<MemoryExtraction | null>(row.memory_diff, null),
    memoryBefore: safeJsonParse<MemoryState | null>(row.memory_before, null),
    memoryAfter: safeJsonParse<MemoryState | null>(row.memory_after, null),
    memoryStale: Boolean(row.memory_stale),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listChapters(projectId: string): Chapter[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM chapters WHERE project_id = ? ORDER BY chapter_number ASC')
    .all(projectId) as unknown as ChapterRow[];
  return rows.map(rowToChapter);
}

export function listCompletedChapters(projectId: string): Chapter[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM chapters WHERE project_id = ? AND status = 'completed' ORDER BY chapter_number ASC`)
    .all(projectId) as unknown as ChapterRow[];
  return rows.map(rowToChapter);
}

export function getChapterByNumber(projectId: string, chapterNumber: number): Chapter | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM chapters WHERE project_id = ? AND chapter_number = ?')
    .get(projectId, chapterNumber) as unknown as ChapterRow | undefined;
  return row ? rowToChapter(row) : null;
}

export function getChapterById(id: string): Chapter | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM chapters WHERE id = ?').get(id) as unknown as ChapterRow | undefined;
  return row ? rowToChapter(row) : null;
}

export function getNextIncompleteChapter(projectId: string): Chapter | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM chapters WHERE project_id = ? AND status != 'completed' ORDER BY chapter_number ASC LIMIT 1`,
    )
    .get(projectId) as unknown as ChapterRow | undefined;
  return row ? rowToChapter(row) : null;
}

export function getFirstStaleChapter(projectId: string): Chapter | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM chapters WHERE project_id = ? AND status = 'completed' AND memory_stale = 1 ORDER BY chapter_number ASC LIMIT 1`,
    )
    .get(projectId) as unknown as ChapterRow | undefined;
  return row ? rowToChapter(row) : null;
}

export function listChapterSummaries(projectId: string): ChapterSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.id, c.project_id, c.chapter_number, c.title, c.pov_character_id, c.beat_sheet,
              CASE WHEN length(c.content) > 0 THEN 1 ELSE 0 END AS has_content,
              c.word_count, c.summary_150_words, c.timeline_marker, c.status,
              c.audit_passed,
              CASE WHEN c.continuity_report IS NULL THEN 0
                   ELSE COALESCE(json_array_length(json_extract(c.continuity_report, '$.issues')), 0) END AS issue_count,
              c.memory_stale, c.created_at, c.updated_at,
              ch.name AS pov_character_name
       FROM chapters c
       LEFT JOIN characters ch ON ch.id = c.pov_character_id
       WHERE c.project_id = ?
       ORDER BY c.chapter_number ASC`,
    )
    .all(projectId) as unknown as Array<{
    id: string;
    project_id: string;
    chapter_number: number;
    title: string;
    pov_character_id: string | null;
    beat_sheet: string;
    has_content: number;
    word_count: number;
    summary_150_words: string | null;
    timeline_marker: string | null;
    status: string;
    audit_passed: number | null;
    issue_count: number;
    memory_stale: number;
    created_at: string;
    updated_at: string;
    pov_character_name: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    chapterNumber: Number(row.chapter_number),
    title: row.title,
    povCharacterId: row.pov_character_id,
    beatSheet: safeJsonParse<ChapterBeatSheet | null>(row.beat_sheet, null),
    povCharacterName: row.pov_character_name,
    wordCount: Number(row.word_count || 0),
    summary150Words: row.summary_150_words,
    timelineMarker: row.timeline_marker,
    status: row.status as ChapterStatus,
    auditPassed: row.audit_passed === null ? null : Boolean(row.audit_passed),
    issueCount: Number(row.issue_count || 0),
    hasContent: Boolean(row.has_content),
    memoryStale: Boolean(row.memory_stale),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export type ChapterPatch = Partial<
  Pick<
    Chapter,
    | 'title'
    | 'povCharacterId'
    | 'beatSheet'
    | 'content'
    | 'wordCount'
    | 'summary150Words'
    | 'timelineMarker'
    | 'status'
    | 'continuityReport'
    | 'auditPassed'
    | 'contextSnapshot'
    | 'memoryDiff'
    | 'memoryBefore'
    | 'memoryAfter'
    | 'memoryStale'
  >
>;

const CHAPTER_COLUMNS: Record<keyof ChapterPatch, string> = {
  title: 'title',
  povCharacterId: 'pov_character_id',
  beatSheet: 'beat_sheet',
  content: 'content',
  wordCount: 'word_count',
  summary150Words: 'summary_150_words',
  timelineMarker: 'timeline_marker',
  status: 'status',
  continuityReport: 'continuity_report',
  auditPassed: 'audit_passed',
  contextSnapshot: 'context_snapshot',
  memoryDiff: 'memory_diff',
  memoryBefore: 'memory_before',
  memoryAfter: 'memory_after',
  memoryStale: 'memory_stale',
};

const CHAPTER_JSON_FIELDS = new Set([
  'beatSheet',
  'continuityReport',
  'contextSnapshot',
  'memoryDiff',
  'memoryBefore',
  'memoryAfter',
]);

export function updateChapter(id: string, patch: ChapterPatch): Chapter | null {
  const db = getDb();
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(CHAPTER_COLUMNS) as Array<[keyof ChapterPatch, string]>) {
    if (!(key in patch) || patch[key] === undefined) continue;
    let value: any = patch[key];
    if (key === 'auditPassed') value = value === null ? null : value ? 1 : 0;
    else if (key === 'memoryStale') value = value ? 1 : 0;
    else if (CHAPTER_JSON_FIELDS.has(key)) value = value === null ? null : JSON.stringify(value);
    sets.push(`${column} = ?`);
    values.push(value ?? null);
  }
  if (sets.length === 0) return getChapterById(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE chapters SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getChapterById(id);
}

export interface CreateChapterInput {
  chapterNumber: number;
  title: string;
  povCharacterId: string | null;
  beatSheet: ChapterBeatSheet;
}

export function insertChapter(projectId: string, input: CreateChapterInput): Chapter {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO chapters (id, project_id, chapter_number, title, pov_character_id, beat_sheet, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'planned', ?, ?)`,
  ).run(
    id,
    projectId,
    input.chapterNumber,
    input.title,
    input.povCharacterId,
    JSON.stringify(input.beatSheet),
    now,
    now,
  );
  return getChapterById(id)!;
}

/** Remove chapters above the new target count when a blueprint is regenerated. */
export function deleteChaptersAbove(projectId: string, maxChapterNumber: number): void {
  const db = getDb();
  db.prepare(`DELETE FROM chapters WHERE project_id = ? AND chapter_number > ?`).run(projectId, maxChapterNumber);
}

export function deleteChaptersByProject(projectId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM chapters WHERE project_id = ?').run(projectId);
}

export function markChaptersStaleFrom(projectId: string, fromChapter: number): void {
  const db = getDb();
  db.prepare(
    `UPDATE chapters SET memory_stale = 1, updated_at = ? WHERE project_id = ? AND chapter_number >= ? AND status = 'completed'`,
  ).run(nowIso(), projectId, fromChapter);
}

export function countStaleChapters(projectId: string, fromChapter: number): number {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM chapters WHERE project_id = ? AND chapter_number >= ? AND status = 'completed' AND memory_stale = 1`,
    )
    .get(projectId, fromChapter) as { count: number } | undefined;
  return Number(row?.count || 0);
}

// ---------------------------------------------------------------------------
// Chapter versions (history & branching)
// ---------------------------------------------------------------------------

interface VersionRow {
  id: string;
  chapter_id: string;
  project_id: string;
  chapter_number: number;
  version_number: number;
  content: string;
  word_count: number;
  label: string;
  is_active: number;
  created_at: string;
}

function rowToVersion(row: VersionRow): ChapterVersion {
  return {
    id: row.id,
    chapterId: row.chapter_id,
    projectId: row.project_id,
    chapterNumber: Number(row.chapter_number),
    versionNumber: Number(row.version_number),
    content: row.content,
    wordCount: Number(row.word_count || 0),
    label: row.label,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

export function listVersions(chapterId: string): ChapterVersion[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM chapter_versions WHERE chapter_id = ? ORDER BY version_number DESC')
    .all(chapterId) as unknown as VersionRow[];
  return rows.map(rowToVersion);
}

export function getVersion(id: string): ChapterVersion | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM chapter_versions WHERE id = ?').get(id) as unknown as VersionRow | undefined;
  return row ? rowToVersion(row) : null;
}

export function createChapterVersion(
  chapterId: string,
  label: string,
  contentOverride?: string,
  active = true,
): ChapterVersion | null {
  const db = getDb();
  const chapter = getChapterById(chapterId);
  if (!chapter) return null;
  const content = contentOverride ?? chapter.content;
  if (!content.trim()) return null;
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_version FROM chapter_versions WHERE chapter_id = ?')
    .get(chapterId) as { max_version: number } | undefined;
  const nextVersion = Number(maxRow?.max_version || 0) + 1;
  if (active) db.prepare('UPDATE chapter_versions SET is_active = 0 WHERE chapter_id = ?').run(chapterId);
  const id = randomUUID();
  db.prepare(
    `INSERT INTO chapter_versions (id, chapter_id, project_id, chapter_number, version_number, content, word_count, label, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    chapterId,
    chapter.projectId,
    chapter.chapterNumber,
    nextVersion,
    content,
    countWords(content),
    label,
    active ? 1 : 0,
    nowIso(),
  );
  return getVersion(id);
}

export function getChapterDetail(projectId: string, chapterNumber: number): ChapterDetail | null {
  const chapter = getChapterByNumber(projectId, chapterNumber);
  if (!chapter) return null;
  const db = getDb();
  let povName: string | null = null;
  if (chapter.povCharacterId) {
    const row = db.prepare('SELECT name FROM characters WHERE id = ?').get(chapter.povCharacterId) as
      | { name: string }
      | undefined;
    povName = row?.name ?? null;
  } else if (chapter.beatSheet?.pov_character) {
    povName = chapter.beatSheet.pov_character;
  }
  return { ...chapter, versions: listVersions(chapter.id), povCharacterName: povName };
}
