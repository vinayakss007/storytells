import { getDb, nowIso } from './index';
import type { Job, ModelConfig, PovMode, Project, ProjectStatus, Tense } from '@/lib/types';
import { randomUUID } from 'node:crypto';
import { safeJsonParse } from '@/lib/utils';
import { listActiveJobs } from './jobs';

export interface ProjectListItem extends Project {
  completedChapters: number;
  totalWords: number;
  activeJob: Job | null;
}

interface ProjectRow {
  id: string;
  title: string;
  genre: string;
  sub_genre: string;
  tone: string;
  pov: string;
  tense: string;
  premise: string;
  author_notes: string;
  target_chapters: number;
  words_per_chapter: number;
  status: string;
  model_config: string;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cost_usd: number;
  owner_id: string | null;
  owner_name?: string | null;
  created_at: string;
  updated_at: string;
}

export function rowToProject(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    genre: row.genre,
    subGenre: row.sub_genre,
    tone: row.tone,
    pov: row.pov as PovMode,
    tense: row.tense as Tense,
    premise: row.premise,
    notes: row.author_notes || '',
    targetChapters: Number(row.target_chapters),
    wordsPerChapter: Number(row.words_per_chapter),
    status: row.status as ProjectStatus,
    modelConfig: safeJsonParse<ModelConfig>(row.model_config, {
      provider: 'demo',
      blueprintModel: 'demo-storyteller',
      writingModel: 'demo-storyteller',
      auditModel: 'demo-storyteller',
      memoryModel: 'demo-storyteller',
    }),
    totalInputTokens: Number(row.total_input_tokens || 0),
    totalOutputTokens: Number(row.total_output_tokens || 0),
    totalCostUsd: Number(row.total_cost_usd || 0),
    ownerId: row.owner_id || null,
    ownerName: row.owner_name || 'Guest',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateProjectInput {
  title: string;
  genre: string;
  subGenre: string;
  tone: string;
  pov: PovMode;
  tense: Tense;
  premise: string;
  targetChapters: number;
  wordsPerChapter: number;
  modelConfig: ModelConfig;
  ownerId?: string | null;
}

export function listProjects(): ProjectListItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.*, COALESCE(owner.display_name, '') AS owner_name,
        (SELECT COUNT(*) FROM chapters c WHERE c.project_id = p.id AND c.status = 'completed') AS completed_chapters,
        (SELECT COALESCE(SUM(c.word_count), 0) FROM chapters c WHERE c.project_id = p.id AND c.status = 'completed') AS total_words
       FROM projects p
       LEFT JOIN users owner ON owner.id = p.owner_id
       ORDER BY p.updated_at DESC`,
    )
    .all() as unknown as Array<ProjectRow & { completed_chapters: number; total_words: number }>;
  const activeByProject = new Map<string, Job>();
  for (const job of listActiveJobs()) {
    if (!activeByProject.has(job.projectId)) activeByProject.set(job.projectId, job);
  }
  return rows.map((row) => ({
    ...rowToProject(row),
    completedChapters: Number(row.completed_chapters || 0),
    totalWords: Number(row.total_words || 0),
    activeJob: activeByProject.get(row.id) || null,
  }));
}

export function getProject(id: string): Project | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.*, COALESCE(owner.display_name, '') AS owner_name
       FROM projects p LEFT JOIN users owner ON owner.id = p.owner_id
       WHERE p.id = ?`,
    )
    .get(id) as unknown as ProjectRow | undefined;
  return row ? rowToProject(row) : null;
}

export function createProject(input: CreateProjectInput): Project {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO projects (id, title, genre, sub_genre, tone, pov, tense, premise, target_chapters, words_per_chapter, status, model_config, owner_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
  ).run(
    id,
    input.title.trim(),
    input.genre.trim(),
    input.subGenre.trim(),
    input.tone.trim(),
    input.pov,
    input.tense,
    input.premise.trim(),
    input.targetChapters,
    input.wordsPerChapter,
    JSON.stringify(input.modelConfig),
    input.ownerId ?? null,
    now,
    now,
  );
  return getProject(id)!;
}

export function updateProject(
  id: string,
  patch: { title?: string; status?: ProjectStatus; modelConfig?: ModelConfig; premise?: string; notes?: string },
): Project | null {
  const db = getDb();
  const sets: string[] = [];
  const values: any[] = [];
  if (patch.title !== undefined) {
    sets.push('title = ?');
    values.push(patch.title);
  }
  if (patch.status !== undefined) {
    sets.push('status = ?');
    values.push(patch.status);
  }
  if (patch.premise !== undefined) {
    sets.push('premise = ?');
    values.push(patch.premise);
  }
  if (patch.notes !== undefined) {
    sets.push('author_notes = ?');
    values.push(patch.notes);
  }
  if (patch.modelConfig !== undefined) {
    sets.push('model_config = ?');
    values.push(JSON.stringify(patch.modelConfig));
  }
  if (sets.length === 0) return getProject(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getProject(id);
}

export function setProjectStatus(id: string, status: ProjectStatus): void {
  const db = getDb();
  db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), id);
}

export function touchProject(id: string): void {
  const db = getDb();
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(nowIso(), id);
}

export function deleteProject(id: string): boolean {
  const db = getDb();
  const result = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function countCompletedChapters(projectId: string): number {
  const db = getDb();
  const row = db
    .prepare(`SELECT COUNT(*) AS count FROM chapters WHERE project_id = ? AND status = 'completed'`)
    .get(projectId) as { count: number } | undefined;
  return Number(row?.count ?? 0);
}
