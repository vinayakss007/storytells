import { getDb, nowIso } from './index';
import type {
  BlueprintPayload,
  Character,
  CharacterRole,
  LoreCategory,
  LoreEntry,
  PlotOutline,
  PlotThread,
  Relationship,
  StoryBible,
  ThreadStatus,
} from '@/lib/types';
import { randomUUID } from 'node:crypto';
import { safeJsonParse } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Story bible
// ---------------------------------------------------------------------------

interface BibleRow {
  id: string;
  project_id: string;
  world_rules: string;
  magic_or_tech_system: string;
  geography_and_locations: string;
  factions_and_culture: string;
  core_themes: string;
  style_guidelines: string;
  plot_outline: string;
  updated_at: string;
}

export const EMPTY_PLOT_OUTLINE: PlotOutline = {
  setup: '',
  inciting_incident: '',
  rising_action: '',
  midpoint_twist: '',
  dark_night_of_the_soul: '',
  climax: '',
  resolution: '',
  subplots: [],
  chekhovs_guns: [],
};

function rowToBible(row: BibleRow): StoryBible {
  return {
    id: row.id,
    projectId: row.project_id,
    worldRules: row.world_rules,
    magicOrTechSystem: row.magic_or_tech_system,
    geographyAndLocations: row.geography_and_locations,
    factionsAndCulture: row.factions_and_culture,
    coreThemes: row.core_themes,
    styleGuidelines: row.style_guidelines,
    plotOutline: { ...EMPTY_PLOT_OUTLINE, ...safeJsonParse<Partial<PlotOutline>>(row.plot_outline, {}) },
    updatedAt: row.updated_at,
  };
}

export function getStoryBible(projectId: string): StoryBible | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM story_bibles WHERE project_id = ?').get(projectId) as unknown as
    | BibleRow
    | undefined;
  return row ? rowToBible(row) : null;
}

export interface StoryBibleWriteInput {
  world_rules: string;
  magic_or_tech_system: string;
  geography_and_locations: string;
  factions_and_culture: string;
  core_themes: string;
  style_guidelines: string;
}

export function saveStoryBible(
  projectId: string,
  input: StoryBibleWriteInput,
  plotOutline?: PlotOutline,
): StoryBible {
  const db = getDb();
  const now = nowIso();
  const existing = getStoryBible(projectId);
  const outline = plotOutline ?? existing?.plotOutline ?? EMPTY_PLOT_OUTLINE;
  if (existing) {
    db.prepare(
      `UPDATE story_bibles SET world_rules = ?, magic_or_tech_system = ?, geography_and_locations = ?,
       factions_and_culture = ?, core_themes = ?, style_guidelines = ?, plot_outline = ?, updated_at = ?
       WHERE project_id = ?`,
    ).run(
      input.world_rules,
      input.magic_or_tech_system,
      input.geography_and_locations,
      input.factions_and_culture,
      input.core_themes,
      input.style_guidelines,
      JSON.stringify(outline),
      now,
      projectId,
    );
  } else {
    db.prepare(
      `INSERT INTO story_bibles (id, project_id, world_rules, magic_or_tech_system, geography_and_locations, factions_and_culture, core_themes, style_guidelines, plot_outline, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      projectId,
      input.world_rules,
      input.magic_or_tech_system,
      input.geography_and_locations,
      input.factions_and_culture,
      input.core_themes,
      input.style_guidelines,
      JSON.stringify(outline),
      now,
    );
  }
  return getStoryBible(projectId)!;
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

interface CharacterRow {
  id: string;
  project_id: string;
  name: string;
  role: string;
  personality: string;
  core_desire: string;
  fatal_flaw: string;
  secret: string;
  voice_and_speech_pattern: string;
  arc_beginning: string;
  arc_turning_point: string;
  arc_climax: string;
  arc_resolution: string;
  current_location: string;
  current_physical_state: string;
  current_emotional_state: string;
  current_knowledge: string;
  inventory: string;
  relationships: string;
  is_alive: number;
  created_at: string;
  updated_at: string;
}

function rowToCharacter(row: CharacterRow): Character {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    role: row.role as CharacterRole,
    personality: row.personality,
    coreDesire: row.core_desire,
    fatalFlaw: row.fatal_flaw,
    secret: row.secret,
    voiceAndSpeechPattern: row.voice_and_speech_pattern,
    arcBeginning: row.arc_beginning,
    arcTurningPoint: row.arc_turning_point,
    arcClimax: row.arc_climax,
    arcResolution: row.arc_resolution,
    currentLocation: row.current_location,
    currentPhysicalState: row.current_physical_state,
    currentEmotionalState: row.current_emotional_state,
    currentKnowledge: safeJsonParse<string[]>(row.current_knowledge, []),
    inventory: safeJsonParse<string[]>(row.inventory, []),
    relationships: safeJsonParse<Relationship[]>(row.relationships, []),
    isAlive: Boolean(row.is_alive),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listCharacters(projectId: string): Character[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM characters WHERE project_id = ? ORDER BY rowid ASC')
    .all(projectId) as unknown as CharacterRow[];
  return rows.map(rowToCharacter);
}

export function getCharacter(id: string): Character | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as unknown as CharacterRow | undefined;
  return row ? rowToCharacter(row) : null;
}

export type CharacterBlueprintInput = BlueprintPayload['characters'][number];

export function insertCharacter(projectId: string, input: CharacterBlueprintInput): Character {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO characters (id, project_id, name, role, personality, core_desire, fatal_flaw, secret, voice_and_speech_pattern,
      arc_beginning, arc_turning_point, arc_climax, arc_resolution, current_location, current_physical_state,
      current_emotional_state, current_knowledge, inventory, relationships, is_alive, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '[]', '[]', ?, 1, ?, ?)`,
  ).run(
    id,
    projectId,
    input.name,
    input.role,
    input.personality,
    input.core_desire,
    input.fatal_flaw,
    input.secret,
    input.voice_and_speech_pattern,
    input.arc_beginning,
    input.arc_turning_point,
    input.arc_climax,
    input.arc_resolution,
    JSON.stringify(input.relationships ?? []),
    now,
    now,
  );
  return getCharacter(id)!;
}

/**
 * Whitelisted character updates. JSON columns are passed as JS values and
 * serialized here; is_alive is stored as 0/1.
 */
export type CharacterPatch = Partial<
  Omit<Character, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>
>;

const CHARACTER_COLUMNS: Record<keyof CharacterPatch, string> = {
  name: 'name',
  role: 'role',
  personality: 'personality',
  coreDesire: 'core_desire',
  fatalFlaw: 'fatal_flaw',
  secret: 'secret',
  voiceAndSpeechPattern: 'voice_and_speech_pattern',
  arcBeginning: 'arc_beginning',
  arcTurningPoint: 'arc_turning_point',
  arcClimax: 'arc_climax',
  arcResolution: 'arc_resolution',
  currentLocation: 'current_location',
  currentPhysicalState: 'current_physical_state',
  currentEmotionalState: 'current_emotional_state',
  currentKnowledge: 'current_knowledge',
  inventory: 'inventory',
  relationships: 'relationships',
  isAlive: 'is_alive',
};

const CHARACTER_JSON_FIELDS = new Set(['currentKnowledge', 'inventory', 'relationships']);

export function updateCharacter(id: string, patch: CharacterPatch): Character | null {
  const db = getDb();
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(CHARACTER_COLUMNS) as Array<[keyof CharacterPatch, string]>) {
    if (!(key in patch) || patch[key] === undefined) continue;
    let value: any = patch[key];
    if (key === 'isAlive') value = value ? 1 : 0;
    else if (CHARACTER_JSON_FIELDS.has(key)) value = JSON.stringify(value ?? []);
    sets.push(`${column} = ?`);
    values.push(value);
  }
  if (sets.length === 0) return getCharacter(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE characters SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getCharacter(id);
}

export function deleteCharacter(id: string): boolean {
  const db = getDb();
  return Number(db.prepare('DELETE FROM characters WHERE id = ?').run(id).changes) > 0;
}

export function findCharacterByName(projectId: string, name: string): Character | null {
  const target = (name || '').trim().toLowerCase();
  if (!target) return null;
  const characters = listCharacters(projectId);
  return (
    characters.find((c) => c.name.trim().toLowerCase() === target) ||
    characters.find((c) => c.name.trim().toLowerCase().split(/\s+/)[0] === target.split(/\s+/)[0]) ||
    null
  );
}

// ---------------------------------------------------------------------------
// Plot threads
// ---------------------------------------------------------------------------

interface ThreadRow {
  id: string;
  project_id: string;
  title: string;
  description: string;
  introduced_in_chapter: number;
  target_resolution_chapter: number | null;
  resolved_in_chapter: number | null;
  status: string;
  created_at: string;
  updated_at: string;
}

function rowToThread(row: ThreadRow): PlotThread {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    introducedInChapter: Number(row.introduced_in_chapter),
    targetResolutionChapter: row.target_resolution_chapter === null ? null : Number(row.target_resolution_chapter),
    resolvedInChapter: row.resolved_in_chapter === null ? null : Number(row.resolved_in_chapter),
    status: row.status as ThreadStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listPlotThreads(projectId: string): PlotThread[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM plot_threads WHERE project_id = ? ORDER BY introduced_in_chapter ASC, rowid ASC')
    .all(projectId) as unknown as ThreadRow[];
  return rows.map(rowToThread);
}

export function getPlotThread(id: string): PlotThread | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM plot_threads WHERE id = ?').get(id) as unknown as ThreadRow | undefined;
  return row ? rowToThread(row) : null;
}

export interface PlotThreadInput {
  title: string;
  description: string;
  introducedInChapter?: number;
  targetResolutionChapter?: number | null;
}

export function insertPlotThread(projectId: string, input: PlotThreadInput): PlotThread {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO plot_threads (id, project_id, title, description, introduced_in_chapter, target_resolution_chapter, resolved_in_chapter, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'open', ?, ?)`,
  ).run(
    id,
    projectId,
    input.title.trim(),
    input.description.trim(),
    input.introducedInChapter ?? 1,
    input.targetResolutionChapter ?? null,
    now,
    now,
  );
  return getPlotThread(id)!;
}

export function updatePlotThread(
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    introducedInChapter: number;
    targetResolutionChapter: number | null;
    resolvedInChapter: number | null;
    status: ThreadStatus;
  }>,
): PlotThread | null {
  const db = getDb();
  const map: Record<string, string> = {
    title: 'title',
    description: 'description',
    introducedInChapter: 'introduced_in_chapter',
    targetResolutionChapter: 'target_resolution_chapter',
    resolvedInChapter: 'resolved_in_chapter',
    status: 'status',
  };
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(map)) {
    if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push((patch as Record<string, unknown>)[key]);
    }
  }
  if (sets.length === 0) return getPlotThread(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE plot_threads SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getPlotThread(id);
}

export function deletePlotThread(id: string): boolean {
  const db = getDb();
  return Number(db.prepare('DELETE FROM plot_threads WHERE id = ?').run(id).changes) > 0;
}

// ---------------------------------------------------------------------------
// Lore entries
// ---------------------------------------------------------------------------

interface LoreRow {
  id: string;
  project_id: string;
  category: string;
  title: string;
  details: string;
  first_introduced_chapter: number | null;
  created_at: string;
  updated_at: string;
}

function rowToLore(row: LoreRow): LoreEntry {
  return {
    id: row.id,
    projectId: row.project_id,
    category: row.category as LoreCategory,
    title: row.title,
    details: row.details,
    firstIntroducedChapter: row.first_introduced_chapter === null ? null : Number(row.first_introduced_chapter),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listLoreEntries(projectId: string): LoreEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM lore_entries WHERE project_id = ? ORDER BY COALESCE(first_introduced_chapter, 9999) ASC, rowid ASC')
    .all(projectId) as unknown as LoreRow[];
  return rows.map(rowToLore);
}

export function getLoreEntry(id: string): LoreEntry | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM lore_entries WHERE id = ?').get(id) as unknown as LoreRow | undefined;
  return row ? rowToLore(row) : null;
}

export interface LoreInput {
  category: LoreCategory;
  title: string;
  details: string;
  firstIntroducedChapter?: number | null;
}

export function insertLoreEntry(projectId: string, input: LoreInput): LoreEntry {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO lore_entries (id, project_id, category, title, details, first_introduced_chapter, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    input.category,
    input.title.trim(),
    input.details.trim(),
    input.firstIntroducedChapter ?? null,
    now,
    now,
  );
  return getLoreEntry(id)!;
}

export function updateLoreEntry(
  id: string,
  patch: Partial<{ category: LoreCategory; title: string; details: string; firstIntroducedChapter: number | null }>,
): LoreEntry | null {
  const db = getDb();
  const map: Record<string, string> = {
    category: 'category',
    title: 'title',
    details: 'details',
    firstIntroducedChapter: 'first_introduced_chapter',
  };
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(map)) {
    if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push((patch as Record<string, unknown>)[key]);
    }
  }
  if (sets.length === 0) return getLoreEntry(id);
  sets.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE lore_entries SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getLoreEntry(id);
}

export function deleteLoreEntry(id: string): boolean {
  const db = getDb();
  return Number(db.prepare('DELETE FROM lore_entries WHERE id = ?').run(id).changes) > 0;
}
