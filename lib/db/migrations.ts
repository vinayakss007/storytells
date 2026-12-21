// Database migrations. Each entry runs once, in order, tracked via PRAGMA user_version.
// Every relationship uses an explicit foreign key — there are no polymorphic joins.

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  genre TEXT NOT NULL,
  sub_genre TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT '',
  pov TEXT NOT NULL CHECK (pov IN ('1st', '3rd limited', '3rd omniscient')),
  tense TEXT NOT NULL CHECK (tense IN ('past', 'present')),
  premise TEXT NOT NULL,
  target_chapters INTEGER NOT NULL CHECK (target_chapters BETWEEN 1 AND 200),
  words_per_chapter INTEGER NOT NULL DEFAULT 3000 CHECK (words_per_chapter BETWEEN 300 AND 20000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'planned', 'ready', 'writing', 'paused', 'completed')),
  model_config TEXT NOT NULL,
  total_input_tokens INTEGER NOT NULL DEFAULT 0,
  total_output_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE story_bibles (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  world_rules TEXT NOT NULL,
  magic_or_tech_system TEXT NOT NULL,
  geography_and_locations TEXT NOT NULL,
  factions_and_culture TEXT NOT NULL,
  core_themes TEXT NOT NULL,
  style_guidelines TEXT NOT NULL,
  plot_outline TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE characters (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('protagonist', 'antagonist', 'supporting')),
  personality TEXT NOT NULL,
  core_desire TEXT NOT NULL,
  fatal_flaw TEXT NOT NULL,
  secret TEXT NOT NULL,
  voice_and_speech_pattern TEXT NOT NULL,
  arc_beginning TEXT NOT NULL,
  arc_turning_point TEXT NOT NULL,
  arc_climax TEXT NOT NULL,
  arc_resolution TEXT NOT NULL,
  current_location TEXT NOT NULL DEFAULT '',
  current_physical_state TEXT NOT NULL DEFAULT '',
  current_emotional_state TEXT NOT NULL DEFAULT '',
  current_knowledge TEXT NOT NULL DEFAULT '[]',
  inventory TEXT NOT NULL DEFAULT '[]',
  relationships TEXT NOT NULL DEFAULT '[]',
  is_alive INTEGER NOT NULL DEFAULT 1 CHECK (is_alive IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_characters_project ON characters(project_id);

CREATE TABLE plot_threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  introduced_in_chapter INTEGER NOT NULL,
  target_resolution_chapter INTEGER,
  resolved_in_chapter INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'escalating', 'resolved')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_threads_project ON plot_threads(project_id);

CREATE TABLE chapters (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  pov_character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
  beat_sheet TEXT NOT NULL DEFAULT '{}',
  content TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  summary_150_words TEXT,
  timeline_marker TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'writing', 'auditing', 'completed')),
  continuity_report TEXT,
  audit_passed INTEGER,
  context_snapshot TEXT,
  memory_diff TEXT,
  memory_before TEXT,
  memory_after TEXT,
  memory_stale INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, chapter_number)
);
CREATE INDEX idx_chapters_project ON chapters(project_id, chapter_number);

CREATE TABLE lore_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('fact', 'object', 'event', 'location', 'rule')),
  title TEXT NOT NULL,
  details TEXT NOT NULL,
  first_introduced_chapter INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_lore_project ON lore_entries(project_id);

CREATE TABLE chapter_versions (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL,
  version_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'Draft',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (chapter_id, version_number)
);
CREATE INDEX idx_versions_chapter ON chapter_versions(chapter_id, version_number);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('auto_write', 'resync')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'paused', 'stopped', 'completed', 'failed')),
  current_chapter INTEGER,
  total_chapters INTEGER,
  progress REAL NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX idx_jobs_project ON jobs(project_id, created_at);
CREATE UNIQUE INDEX idx_one_active_job ON jobs(project_id) WHERE status IN ('pending', 'running', 'paused');

CREATE TABLE usage_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  chapter_number INTEGER,
  stage TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_usage_project ON usage_events(project_id);
CREATE INDEX idx_usage_job ON usage_events(job_id);
`,
  },
  {
    version: 2,
    name: 'app_settings',
    sql: `
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`,
  },
  {
    version: 3,
    name: 'project_author_notes',
    sql: `ALTER TABLE projects ADD COLUMN author_notes TEXT NOT NULL DEFAULT '';`,
  },
  {
    version: 4,
    name: 'background_autopilot',
    sql: `
ALTER TABLE jobs ADD COLUMN auto_resume INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN auto_retries INTEGER NOT NULL DEFAULT 0;
-- Jobs paused or stopped before autopilot existed were stopped by the user; keep them stopped.
UPDATE jobs SET auto_resume = 0 WHERE status IN ('paused', 'stopped', 'failed', 'completed');
`,
  },
  {
    version: 5,
    name: 'accounts_task_history_and_worker',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

ALTER TABLE projects ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE jobs ADD COLUMN requested_by_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE jobs ADD COLUMN source TEXT NOT NULL DEFAULT 'workspace';
ALTER TABLE jobs ADD COLUMN phase TEXT;
ALTER TABLE jobs ADD COLUMN heartbeat_at TEXT;
ALTER TABLE jobs ADD COLUMN worker_id TEXT;
ALTER TABLE jobs ADD COLUMN last_progress_at TEXT;

UPDATE jobs SET last_progress_at = updated_at WHERE last_progress_at IS NULL;

CREATE TABLE job_events (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_job_events_job ON job_events(job_id, created_at);
CREATE INDEX idx_job_events_project ON job_events(project_id, created_at);
`,
  },
  {
    version: 6,
    name: 'project_pipeline_locks',
    sql: `
-- One writer per project across web, worker, and interactive writes.
CREATE TABLE project_locks (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);
`,
  },
];
