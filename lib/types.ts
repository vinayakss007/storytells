// Shared domain types for Storyloom.

export type ProviderId =
  | 'demo'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'mistral'
  | 'groq'
  | 'xai'
  | 'openrouter'
  | 'together'
  | 'perplexity'
  | 'ollama'
  | 'custom';

export interface ModelConfig {
  provider: ProviderId;
  baseUrl?: string;
  blueprintModel: string;
  writingModel: string;
  auditModel: string;
  memoryModel: string;
  inlineModel?: string;
  writingTemperature?: number;
  /** Model context window in tokens. Used to cap the output budget. */
  contextWindow?: number;
  maxOutputTokens?: number;
}

export type ProjectStatus = 'draft' | 'planned' | 'ready' | 'writing' | 'paused' | 'completed';
export type ChapterStatus = 'planned' | 'writing' | 'auditing' | 'completed';
export type ThreadStatus = 'open' | 'escalating' | 'resolved';
export type CharacterRole = 'protagonist' | 'antagonist' | 'supporting';
export type PovMode = '1st' | '3rd limited' | '3rd omniscient';
export type Tense = 'past' | 'present';
export type LoreCategory = 'fact' | 'object' | 'event' | 'location' | 'rule';

export interface Project {
  id: string;
  title: string;
  genre: string;
  subGenre: string;
  tone: string;
  pov: PovMode;
  tense: Tense;
  premise: string;
  /** Author notes that guide every chapter and blueprint regeneration. */
  notes: string;
  targetChapters: number;
  wordsPerChapter: number;
  status: ProjectStatus;
  modelConfig: ModelConfig;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  /** Account that created the project, or null for legacy/guest projects. */
  ownerId: string | null;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
}

export interface Relationship {
  name: string;
  relationship: string;
}

export interface Subplot {
  title: string;
  description: string;
}

export interface ChekhovsGun {
  item: string;
  setup: string;
  payoff: string;
}

export interface PlotOutline {
  setup: string;
  inciting_incident: string;
  rising_action: string;
  midpoint_twist: string;
  dark_night_of_the_soul: string;
  climax: string;
  resolution: string;
  subplots: Subplot[];
  chekhovs_guns: ChekhovsGun[];
}

export interface StoryBible {
  id: string;
  projectId: string;
  worldRules: string;
  magicOrTechSystem: string;
  geographyAndLocations: string;
  factionsAndCulture: string;
  coreThemes: string;
  styleGuidelines: string;
  plotOutline: PlotOutline;
  updatedAt: string;
}

export interface Character {
  id: string;
  projectId: string;
  name: string;
  role: CharacterRole;
  personality: string;
  coreDesire: string;
  fatalFlaw: string;
  secret: string;
  voiceAndSpeechPattern: string;
  arcBeginning: string;
  arcTurningPoint: string;
  arcClimax: string;
  arcResolution: string;
  currentLocation: string;
  currentPhysicalState: string;
  currentEmotionalState: string;
  currentKnowledge: string[];
  inventory: string[];
  relationships: Relationship[];
  isAlive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlotThread {
  id: string;
  projectId: string;
  title: string;
  description: string;
  introducedInChapter: number;
  targetResolutionChapter: number | null;
  resolvedInChapter: number | null;
  status: ThreadStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SceneBeat {
  goal: string;
  conflict: string;
  outcome: string;
}

export interface ChapterBeatSheet {
  chapter_number: number;
  title: string;
  pov_character: string;
  timeline_marker: string;
  beats: SceneBeat[];
  character_arc_progression: string;
  plot_threads_advanced: string[];
  plot_threads_resolved: string[];
  ending_hook: string;
}

export interface LoreEntry {
  id: string;
  projectId: string;
  category: LoreCategory;
  title: string;
  details: string;
  firstIntroducedChapter: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContinuityIssue {
  severity: 'critical' | 'minor';
  category: 'plot_hole' | 'character_knowledge' | 'timeline' | 'world_rule' | 'tone';
  quote: string;
  explanation: string;
  suggested_fix: string;
}

export interface ContinuityReport {
  passed: boolean;
  issues: ContinuityIssue[];
  initial_passed?: boolean;
  rewrite_attempts?: number;
  audit_passes?: number;
  unresolved_critical?: number;
  rewritten?: boolean;
  /** Set when the continuity audit could not run or return a verdict. */
  audit_error?: string;
}

export interface AuditedIssueRef {
  issue: ContinuityIssue;
  resolved: boolean;
}

export interface ChapterContext {
  project: {
    title: string;
    genre: string;
    subGenre: string;
    tone: string;
    pov: PovMode;
    tense: Tense;
    premise: string;
    notes?: string;
    targetChapters: number;
    wordsPerChapter: number;
  };
  chapter: {
    number: number;
    totalChapters: number;
    povCharacter: string;
    beatSheet: ChapterBeatSheet | null;
  };
  storyBible: Omit<StoryBible, 'id' | 'projectId' | 'updatedAt'>;
  activeCharacters: Array<{
    id: string;
    name: string;
    role: CharacterRole;
    personality: string;
    coreDesire: string;
    fatalFlaw: string;
    secret: string;
    voiceAndSpeechPattern: string;
    arcBeginning: string;
    arcTurningPoint: string;
    arcClimax: string;
    arcResolution: string;
    currentLocation: string;
    currentPhysicalState: string;
    currentEmotionalState: string;
    currentKnowledge: string[];
    inventory: string[];
    relationships: Relationship[];
    isAlive: boolean;
  }>;
  rollingMemory: Array<{ chapterNumber: number; title: string; summary: string }>;
  openPlotThreads: Array<{
    id: string;
    title: string;
    description: string;
    introducedInChapter: number;
    targetResolutionChapter: number | null;
    status: ThreadStatus;
  }>;
  relevantLore: Array<{
    id: string;
    category: LoreCategory;
    title: string;
    details: string;
    firstIntroducedChapter: number | null;
  }>;
  previousChapter: {
    number: number | null;
    final_600_words: string;
  };
  bookGuide: {
    position: string;
    recentAdditions: Array<{ chapterNumber: number; title: string; additions: string[] }>;
    previousSeed: string;
  };
  /** The next chapter's planned beat sheet, so this chapter can plant setups for it. */
  nextChapter?: {
    number: number;
    title: string;
    povCharacter: string;
    timelineMarker: string;
    beats: SceneBeat[];
    threadsAdvanced: string[];
    threadsResolved: string[];
    endingHook: string;
  } | null;
  /** Pairwise relationships among the active cast, to stage interactions deliberately. */
  interactions?: Array<{
    characters: [string, string];
    relationship: string;
  }>;
  /** Lore entries turned into possible incidents, with a nudge to twist them. */
  incidentSeeds?: Array<{
    title: string;
    category: LoreCategory;
    details: string;
    relatedCharacters: string[];
  }>;
  instructions?: string;
}

export interface CharacterSnapshot {
  id: string;
  currentLocation: string;
  currentPhysicalState: string;
  currentEmotionalState: string;
  currentKnowledge: string[];
  inventory: string[];
  relationships: Relationship[];
  isAlive: boolean;
}

export interface MemoryState {
  characters: CharacterSnapshot[];
  plotThreads: PlotThread[];
  loreEntries: LoreEntry[];
}

export interface CharacterUpdate {
  character_id?: string;
  name: string;
  location?: string | null;
  physical_state?: string | null;
  emotional_state?: string | null;
  inventory?: { add: string[]; remove: string[] };
  relationships?: Relationship[];
  new_knowledge_gained?: string[];
  is_alive?: boolean;
}

export interface NewLore {
  category: LoreCategory;
  title: string;
  details: string;
}

export interface OpenedThread {
  title: string;
  description: string;
  target_resolution_chapter?: number | null;
}

export interface MemoryExtraction {
  chapter_summary: string;
  timeline_marker: string;
  character_updates: CharacterUpdate[];
  new_lore: NewLore[];
  plot_threads_opened: OpenedThread[];
  plot_threads_resolved: string[];
  guide_additions?: string[];
  next_chapter_seed?: string;
}

export interface Chapter {
  id: string;
  projectId: string;
  chapterNumber: number;
  title: string;
  povCharacterId: string | null;
  beatSheet: ChapterBeatSheet | null;
  content: string;
  wordCount: number;
  summary150Words: string | null;
  timelineMarker: string | null;
  status: ChapterStatus;
  continuityReport: ContinuityReport | null;
  auditPassed: boolean | null;
  contextSnapshot: ChapterContext | null;
  memoryDiff: MemoryExtraction | null;
  memoryBefore: MemoryState | null;
  memoryAfter: MemoryState | null;
  memoryStale: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ChapterSummary = Omit<
  Chapter,
  'content' | 'contextSnapshot' | 'memoryDiff' | 'memoryBefore' | 'memoryAfter' | 'continuityReport'
> & {
  hasContent: boolean;
  povCharacterName: string | null;
  issueCount: number;
};

export interface ChapterVersion {
  id: string;
  chapterId: string;
  projectId: string;
  chapterNumber: number;
  versionNumber: number;
  content: string;
  wordCount: number;
  label: string;
  createdAt: string;
  isActive: boolean;
}

export interface ChapterDetail extends Chapter {
  versions: ChapterVersion[];
  povCharacterName: string | null;
}

export type JobType = 'auto_write' | 'resync';
export type JobStatus = 'pending' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed';
export type JobSource = 'quick_start' | 'workspace' | 'resync' | 'system' | 'retry';

export interface Job {
  id: string;
  projectId: string;
  type: JobType;
  status: JobStatus;
  currentChapter: number | null;
  totalChapters: number | null;
  progress: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  /** True while the background supervisor may resume or retry this job without user action. */
  autoResume: boolean;
  /** Number of automatic job-level retries after a failure. */
  autoRetries: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Account that requested the task, or null for legacy/guest tasks. */
  requestedById: string | null;
  requestedByName: string;
  source: JobSource;
  phase: string | null;
  heartbeatAt: string | null;
  workerId: string | null;
}

export interface JobEvent {
  id: string;
  jobId: string;
  projectId: string;
  type: string;
  message: string;
  createdAt: string;
}

export interface TaskListItem extends Job {
  projectTitle: string;
  projectStatus: ProjectStatus;
  projectOwnerName: string;
}

export interface TaskDetail extends TaskListItem {
  events: JobEvent[];
}

export interface WorkerStatus {
  online: boolean;
  workerId: string | null;
  pid: number | null;
  startedAt: string | null;
  lastHeartbeatAt: string | null;
  activeProjects: number;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface ProjectOverview {
  project: Project;
  storyBible: StoryBible | null;
  characters: Character[];
  plotThreads: PlotThread[];
  loreEntries: LoreEntry[];
  chapters: ChapterSummary[];
  activeJob: Job | null;
  latestJob: Job | null;
  usage: UsageSummary;
}

export interface BlueprintPayload {
  story_bible: {
    world_rules: string;
    magic_or_tech_system: string;
    geography_and_locations: string;
    factions_and_culture: string;
    core_themes: string;
    style_guidelines: string;
  };
  characters: Array<{
    name: string;
    role: CharacterRole;
    personality: string;
    core_desire: string;
    fatal_flaw: string;
    secret: string;
    voice_and_speech_pattern: string;
    arc_beginning: string;
    arc_turning_point: string;
    arc_climax: string;
    arc_resolution: string;
    relationships: Relationship[];
  }>;
  plot_outline: PlotOutline;
  plot_threads: Array<{
    title: string;
    description: string;
    introduced_in_chapter: number;
    target_resolution_chapter: number;
  }>;
  chapter_beats: ChapterBeatSheet[];
}

export type DemoInlineAction = 'rewrite' | 'expand' | 'deepen-dialogue' | 'fix-pacing' | 'change-tone';

export type InlineAction = DemoInlineAction;

export type SSEEvent =
  | { type: 'status'; stage: string; message: string; chapter?: number }
  | { type: 'context'; context: ChapterContext }
  | { type: 'token'; text: string }
  | { type: 'draft'; content: string; wordCount: number }
  | { type: 'audit'; report: ContinuityReport }
  | { type: 'rewrite'; content: string; wordCount: number; attempts: number }
  | { type: 'memory'; diff: MemoryExtraction | null; summary: string | null }
  | { type: 'resync'; chapter: number; completed: number; total: number }
  | { type: 'done'; chapterNumber: number; warning?: string }
  | { type: 'error'; message: string; partial?: boolean };
