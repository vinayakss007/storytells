'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Globe,
  Library,
  MapPin,
  Pause,
  Pencil,
  PenLine,
  Plus,
  Save,
  ScrollText,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { ToastTone } from '@/components/Toaster';
import type {
  ChapterSummary,
  Character,
  LoreCategory,
  LoreEntry,
  PlotThread,
  Project,
  ProjectOverview,
  StoryBible,
} from '@/lib/types';
import { cn, formatNumber, relativeTime, truncate } from '@/lib/utils';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';

type LeftTab = 'chapters' | 'story' | 'cast' | 'threads' | 'lore' | 'research';

const LEFT_TABS: Array<{ id: LeftTab; label: string; short: string; icon: typeof BookOpen }> = [
  { id: 'chapters', label: 'Chapters', short: 'Chapters', icon: BookOpen },
  { id: 'story', label: 'Story Bible', short: 'Story', icon: ScrollText },
  { id: 'cast', label: 'Character Roster', short: 'Cast', icon: Users },
  { id: 'threads', label: 'Plot Threads', short: 'Threads', icon: GitBranch },
  { id: 'lore', label: 'Lore Wiki', short: 'Lore', icon: Library },
  { id: 'research', label: 'Web Research', short: 'Research', icon: Globe },
];

const LORE_LABEL: Record<LoreCategory, string> = {
  fact: 'Fact',
  object: 'Object',
  event: 'Event',
  location: 'Location',
  rule: 'Rule',
};

const BIBLE_FIELDS: Array<{ key: keyof StoryBibleDraft; label: string; rows: number }> = [
  { key: 'world_rules', label: 'World rules', rows: 4 },
  { key: 'magic_or_tech_system', label: 'Magic or technology', rows: 4 },
  { key: 'geography_and_locations', label: 'Geography & locations', rows: 3 },
  { key: 'factions_and_culture', label: 'Factions & culture', rows: 3 },
  { key: 'core_themes', label: 'Core themes', rows: 3 },
  { key: 'style_guidelines', label: 'Style guidelines', rows: 4 },
];

interface StoryBibleDraft {
  world_rules: string;
  magic_or_tech_system: string;
  geography_and_locations: string;
  factions_and_culture: string;
  core_themes: string;
  style_guidelines: string;
}

function bibleToDraft(bible: StoryBible | null): StoryBibleDraft {
  return {
    world_rules: bible?.worldRules ?? '',
    magic_or_tech_system: bible?.magicOrTechSystem ?? '',
    geography_and_locations: bible?.geographyAndLocations ?? '',
    factions_and_culture: bible?.factionsAndCulture ?? '',
    core_themes: bible?.coreThemes ?? '',
    style_guidelines: bible?.styleGuidelines ?? '',
  };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const ARC_STAGES = ['Beginning', 'Turning Point', 'Climax', 'Resolution'] as const;
type ArcStage = (typeof ARC_STAGES)[number];

function arcStageFor(progress: number): { stage: ArcStage; index: number } {
  if (progress >= 0.85) return { stage: 'Resolution', index: 3 };
  if (progress >= 0.55) return { stage: 'Climax', index: 2 };
  if (progress >= 0.25) return { stage: 'Turning Point', index: 1 };
  return { stage: 'Beginning', index: 0 };
}

export function LeftSidebar({
  projectId,
  overview,
  selectedChapter,
  nextChapter,
  allCompleted,
  jobActive,
  streamingChapter,
  canEdit,
  onSelectChapter,
  onWriteNext,
  onEditCharacter,
  onAddThread,
  onEditThread,
  onAskDeleteThread,
  onAddLore,
  onEditLore,
  onAskDeleteLore,
  onRefreshOverview,
  pushToast,
}: {
  projectId: string;
  overview: ProjectOverview;
  selectedChapter: number;
  nextChapter: ChapterSummary | null;
  allCompleted: boolean;
  jobActive: boolean;
  streamingChapter: number | null;
  canEdit: boolean;
  onSelectChapter: (chapterNumber: number) => void;
  onWriteNext: () => void;
  onEditCharacter: (character: Character) => void;
  onAddThread: () => void;
  onEditThread: (thread: PlotThread) => void;
  onAskDeleteThread: (thread: PlotThread) => void;
  onAddLore: () => void;
  onEditLore: (lore: LoreEntry) => void;
  onAskDeleteLore: (lore: LoreEntry) => void;
  onRefreshOverview: () => Promise<ProjectOverview | null>;
  pushToast: (message: string, tone?: ToastTone) => void;
}) {
  const [tab, setTab] = useState<LeftTab>('chapters');
  const { project } = overview;

  const counts: Record<LeftTab, string | null> = {
    chapters: `${overview.chapters.filter((c) => c.status === 'completed').length}/${overview.chapters.length}`,
    story: null,
    cast: String(overview.characters.length),
    threads: String(overview.plotThreads.length),
    lore: String(overview.loreEntries.length),
    research: null,
  };

  return (
    <div className="pane-left-inner">
      <div className="pane-tabs pane-tabs-left" role="tablist" aria-label="Story tools">
        {LEFT_TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn('pane-tab', active && 'active')}
              onClick={() => setTab(item.id)}
              title={item.label}
            >
              <Icon size={16} aria-hidden />
              <span>{item.short}</span>
              {counts[item.id] ? <span className="pane-tab-count">{counts[item.id]}</span> : null}
            </button>
          );
        })}
      </div>

      <div className="pane-scroll pane-scroll-left">
        {tab === 'chapters' ? (
          <div className="chapter-panel">
            {allCompleted ? (
              <div className="write-next-card write-next-done">
                <div className="write-next-icon">
                  <CheckCircle2 size={20} aria-hidden />
                </div>
                <div>
                  <strong className="serif">All chapters written</strong>
                  <p>Regenerate any chapter or export the complete manuscript.</p>
                </div>
              </div>
            ) : nextChapter ? (
              <div className="write-next-card">
                <div className="eyebrow">
                  Next up · Chapter {nextChapter.chapterNumber}
                </div>
                <strong className="serif write-next-title">{nextChapter.title}</strong>
                {jobActive ? (
                  <div className="write-next-wait">
                    {overview.activeJob?.status === 'paused' ? <Pause size={15} aria-hidden /> : <Spinner size={15} />}{' '}
                    {overview.activeJob?.status === 'paused' ? 'Auto-write is paused' : 'Auto-write is running'}
                    <span>
                      {overview.activeJob?.status === 'paused'
                        ? 'Resume or stop the job to write manually.'
                        : 'Pause or stop the job to write manually.'}
                    </span>
                  </div>
                ) : streamingChapter !== null ? (
                  <div className="write-next-wait">
                    <Spinner size={15} /> Writing Chapter {streamingChapter}…
                  </div>
                ) : (
                  <>
                    <button type="button" className="btn btn-dark btn-block" onClick={onWriteNext} disabled={!canEdit}>
                      <PenLine size={16} aria-hidden /> Write Next Chapter
                    </button>
                    <p className="write-next-note">Streams prose live, then audits continuity and extracts memory.</p>
                  </>
                )}
              </div>
            ) : null}

            <div className="chapter-list-head">
              <span className="eyebrow">Chapters</span>
              <span className="chapter-list-total">{overview.chapters.length} planned</span>
            </div>
            <div className="chapter-list">
              {overview.chapters.map((chapter) => {
                const active = chapter.chapterNumber === selectedChapter;
                const busy = chapter.status === 'writing' || chapter.status === 'auditing';
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={cn('chapter-item', active && 'active')}
                    onClick={() => onSelectChapter(chapter.chapterNumber)}
                    aria-current={active ? 'true' : undefined}
                  >
                    <span className="chapter-num">{String(chapter.chapterNumber).padStart(2, '0')}</span>
                    <span className="chapter-item-body">
                      <strong>{chapter.title}</strong>
                      <span className="chapter-item-meta">
                        {chapter.povCharacterName || 'POV not set'}
                        {chapter.wordCount > 0 ? ` · ${formatNumber(chapter.wordCount)} words` : ''}
                      </span>
                    </span>
                    <span className="chapter-item-side">
                      <StatusBadge status={chapter.status} pulse={busy} />
                      {chapter.memoryStale ? (
                        <span className="stale-flag" title="Story memory from this chapter onward needs a re-sync">
                          <AlertTriangle size={12} aria-hidden /> stale
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {tab === 'story' ? (
          <StoryTab
            projectId={projectId}
            bible={overview.storyBible}
            project={project}
            locked={jobActive || !canEdit}
            onRefreshOverview={onRefreshOverview}
            pushToast={pushToast}
          />
        ) : null}

        {tab === 'cast' ? (
          <CastTab overview={overview} onEditCharacter={onEditCharacter} />
        ) : null}

        {tab === 'threads' ? (
          <ThreadsTab
            threads={overview.plotThreads}
            locked={jobActive || !canEdit}
            onAdd={onAddThread}
            onEdit={onEditThread}
            onAskDelete={onAskDeleteThread}
          />
        ) : null}

        {tab === 'lore' ? (
          <LoreTab
            lore={overview.loreEntries}
            locked={jobActive || !canEdit}
            onAdd={onAddLore}
            onEdit={onEditLore}
            onAskDelete={onAskDeleteLore}
          />
        ) : null}

        {tab === 'research' ? (
          <ResearchTab
            projectId={projectId}
            lore={overview.loreEntries}
            locked={jobActive || !canEdit}
            onRefreshOverview={onRefreshOverview}
            pushToast={pushToast}
          />
        ) : null}
      </div>
    </div>
  );
}

function StoryTab({
  projectId,
  bible,
  project,
  locked,
  onRefreshOverview,
  pushToast,
}: {
  projectId: string;
  bible: StoryBible | null;
  project: Project;
  locked: boolean;
  onRefreshOverview: () => Promise<ProjectOverview | null>;
  pushToast: (message: string, tone?: ToastTone) => void;
}) {
  const [form, setForm] = useState<StoryBibleDraft>(() => bibleToDraft(bible));
  const [saving, setSaving] = useState(false);
  const bibleStamp = bible?.updatedAt ?? '';

  useEffect(() => {
    setForm(bibleToDraft(bible));
    // Reset only when the saved bible actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bibleStamp]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(bibleToDraft(bible)), [form, bible]);

  const save = async () => {
    if (locked || saving) return;
    setSaving(true);
    try {
      await apiFetch(`/api/projects/${projectId}/bible`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await onRefreshOverview();
      pushToast('Story Bible saved. Future chapters will use these guidelines.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="story-tab">
      <div className="side-section-intro">
        <span className="eyebrow">Story Bible</span>
        <p>Truths every chapter prompt and audit reads verbatim.</p>
      </div>

      <div className="side-premise-box">
        <span className="eyebrow">Premise</span>
        <p>{project.premise}</p>
        <div className="side-premise-meta">
          {project.genre}
          {project.subGenre ? ` · ${project.subGenre}` : ''} · {project.pov} · {project.tense}
        </div>
      </div>

      {!bible ? (
        <div className="empty-inline">No Story Bible yet.</div>
      ) : (
        <>
          {BIBLE_FIELDS.map((field) => (
            <div key={field.key} className="field">
              <label className="label label-sm" htmlFor={`ws-bible-${field.key}`}>
                {field.label}
              </label>
              <textarea
                id={`ws-bible-${field.key}`}
                className="textarea"
                rows={field.rows}
                value={form[field.key]}
                onChange={(event) => setForm((prev) => ({ ...prev, [field.key]: event.target.value }))}
                disabled={locked || saving}
              />
            </div>
          ))}
          {bible.plotOutline?.chekhovs_guns?.length ? (
            <details className="side-outline-details">
              <summary>Chekhov’s guns · {bible.plotOutline.chekhovs_guns.length}</summary>
              <ul>
                {bible.plotOutline.chekhovs_guns.map((gun, index) => (
                  <li key={index}>
                    <strong>{gun.item}</strong>
                    <span>{gun.setup}</span>
                    <em>Pays off: {gun.payoff}</em>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="side-save-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={locked || saving || !dirty}>
              {saving ? <Spinner size={14} /> : <Save size={14} aria-hidden />} {dirty ? 'Save Story Bible' : 'Saved'}
            </button>
            {locked ? <span className="hint">Pause or stop the active job to edit.</span> : null}
          </div>
        </>
      )}
    </div>
  );
}

function CastTab({
  overview,
  onEditCharacter,
}: {
  overview: ProjectOverview;
  onEditCharacter: (character: Character) => void;
}) {
  const completed = overview.chapters.filter((chapter) => chapter.status === 'completed').length;
  const progress = overview.project.targetChapters > 0 ? completed / overview.project.targetChapters : 0;

  if (overview.characters.length === 0) {
    return <div className="empty-inline">No characters in this project.</div>;
  }

  return (
    <div className="cast-tab">
      <div className="side-section-intro">
        <span className="eyebrow">Character roster</span>
        <p>Live states update after every completed chapter. Arc stage follows draft progress.</p>
      </div>
      {overview.characters.map((character) => {
        const { stage, index: stageIndex } = arcStageFor(progress);
        const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
        return (
          <article key={character.id} className={cn('cast-card', !character.isAlive && 'cast-dead')}>
            <div className="cast-card-head">
              <span className={`char-avatar role-${character.role}`}>{initials(character.name)}</span>
              <div className="cast-card-id">
                <strong>{character.name}</strong>
                <span>
                  <StatusBadge status={character.role} /> {character.isAlive ? '' : ' · Deceased'}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => onEditCharacter(character)}
                aria-label={`Edit live state for ${character.name}`}
                title="Edit live state"
              >
                <Pencil size={14} aria-hidden />
              </button>
            </div>

            <div className="cast-location">
              <MapPin size={13} aria-hidden /> {character.currentLocation || 'Location not set'}
              {character.currentLocation ? (
                <span className="cast-updated">{relativeTime(character.updatedAt)}</span>
              ) : null}
            </div>

            {character.currentPhysicalState || character.currentEmotionalState ? (
              <div className="cast-live-grid">
                <div>
                  <span>Physical</span>
                  <p>{truncate(character.currentPhysicalState || '—', 130)}</p>
                </div>
                <div>
                  <span>Emotional</span>
                  <p>{truncate(character.currentEmotionalState || '—', 130)}</p>
                </div>
              </div>
            ) : (
              <p className="cast-empty-live">Live injuries, mood, and knowledge appear after the first chapter.</p>
            )}

            {character.inventory.length > 0 || character.currentKnowledge.length > 0 ? (
              <div className="cast-counts">
                {character.inventory.length > 0 ? <span>{character.inventory.length} inventory</span> : null}
                {character.currentKnowledge.length > 0 ? <span>{character.currentKnowledge.length} known facts</span> : null}
              </div>
            ) : null}

            <div className="arc-block">
              <div className="arc-head">
                <span>Arc · <strong>{stage}</strong></span>
                <span>{pct}% of draft</span>
              </div>
              <div className="arc-track">
                <span style={{ width: `${pct}%` }} />
              </div>
              <div className="arc-labels">
                {ARC_STAGES.map((label, i) => (
                  <span key={label} className={cn(i === stageIndex && 'active', i < stageIndex && 'passed')}>
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ThreadsTab({
  threads,
  locked,
  onAdd,
  onEdit,
  onAskDelete,
}: {
  threads: PlotThread[];
  locked: boolean;
  onAdd: () => void;
  onEdit: (thread: PlotThread) => void;
  onAskDelete: (thread: PlotThread) => void;
}) {
  const open = threads.filter((t) => t.status !== 'resolved').length;
  const resolved = threads.length - open;

  return (
    <div className="threads-tab">
      <div className="side-section-intro side-section-intro-row">
        <div>
          <span className="eyebrow">Plot threads</span>
          <p>
            {open} active · {resolved} resolved. Stage 4 updates status as chapters land.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAdd} disabled={locked}>
          <Plus size={14} aria-hidden /> Add
        </button>
      </div>

      {threads.length === 0 ? (
        <div className="empty-inline">No plot threads tracked yet. Add one so the story has a promise to keep.</div>
      ) : (
        threads.map((thread) => (
          <article key={thread.id} className="thread-card">
            <div className="thread-card-head">
              <StatusBadge status={thread.status} />
              <div className="row-actions">
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  onClick={() => onEdit(thread)}
                  aria-label={`Edit thread ${thread.title}`}
                  title="Edit thread"
                >
                  <Pencil size={13} aria-hidden />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm icon-btn-danger"
                  onClick={() => onAskDelete(thread)}
                  disabled={locked}
                  aria-label={`Delete thread ${thread.title}`}
                  title="Delete thread"
                >
                  <Trash2 size={13} aria-hidden />
                </button>
              </div>
            </div>
            <strong className="thread-title">{thread.title}</strong>
            <p className="thread-desc">{thread.description}</p>
            <div className="thread-meta">
              <span>Introduced Ch. {thread.introducedInChapter}</span>
              {thread.targetResolutionChapter ? <span>Target Ch. {thread.targetResolutionChapter}</span> : null}
              {thread.resolvedInChapter ? <span className="thread-resolved">Resolved Ch. {thread.resolvedInChapter}</span> : null}
            </div>
          </article>
        ))
      )}
    </div>
  );
}

function LoreTab({
  lore,
  locked,
  onAdd,
  onEdit,
  onAskDelete,
}: {
  lore: LoreEntry[];
  locked: boolean;
  onAdd: () => void;
  onEdit: (lore: LoreEntry) => void;
  onAskDelete: (lore: LoreEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? lore.filter((entry) =>
        [entry.title, entry.details, LORE_LABEL[entry.category], entry.category]
          .join(' ')
          .toLowerCase()
          .includes(needle),
      )
    : lore;

  const categories = Object.keys(LORE_LABEL) as LoreCategory[];

  return (
    <div className="lore-tab">
      <div className="side-section-intro side-section-intro-row">
        <div>
          <span className="eyebrow">Lore wiki</span>
          <p>Names, places, objects, events, and rules extracted from the prose.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAdd} disabled={locked}>
          <Plus size={14} aria-hidden /> Add
        </button>
      </div>

      <div className="lore-search">
        <Search size={14} aria-hidden />
        <input
          className="input input-sm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search lore…"
          aria-label="Search lore entries"
        />
      </div>

      {lore.length === 0 ? (
        <div className="empty-inline">No lore yet. Stage 4 adds new facts, places, and objects as chapters are written.</div>
      ) : filtered.length === 0 ? (
        <div className="empty-inline">No lore entries match “{query.trim()}”.</div>
      ) : (
        <>
          {categories.map((category) => {
            const entries = filtered.filter((entry) => entry.category === category);
            if (entries.length === 0) return null;
            return (
              <div key={category} className="lore-group">
                <div className="lore-group-head">
                  <span>{LORE_LABEL[category]}</span>
                  <span>{entries.length}</span>
                </div>
                {entries.map((entry) => (
                  <article key={entry.id} className="lore-item">
                    <div className="lore-item-head">
                      <strong>{entry.title}</strong>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          onClick={() => onEdit(entry)}
                          aria-label={`Edit lore entry ${entry.title}`}
                          title="Edit lore entry"
                        >
                          <Pencil size={13} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm icon-btn-danger"
                          onClick={() => onAskDelete(entry)}
                          disabled={locked}
                          aria-label={`Delete lore entry ${entry.title}`}
                          title="Delete lore entry"
                        >
                          <Trash2 size={13} aria-hidden />
                        </button>
                      </div>
                    </div>
                    <p>{entry.details}</p>
                    <span className="lore-meta">
                      {entry.firstIntroducedChapter ? `First seen in Chapter ${entry.firstIntroducedChapter}` : 'Not yet introduced in prose'}
                    </span>
                  </article>
                ))}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

interface ResearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

function ResearchTab({
  projectId,
  lore,
  locked,
  onRefreshOverview,
  pushToast,
}: {
  projectId: string;
  lore: LoreEntry[];
  locked: boolean;
  onRefreshOverview: () => Promise<ProjectOverview | null>;
  pushToast: (message: string, tone?: ToastTone) => void;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [provider, setProvider] = useState('');
  const [results, setResults] = useState<ResearchResultItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const runSearch = async (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2 || searching) {
      if (q.length < 2) setError('Type at least 2 characters to search.');
      return;
    }
    setSearching(true);
    setError(null);
    setSearched(false);
    try {
      const data = await apiFetch<{ provider: string; results: ResearchResultItem[] }>(
        `/api/research?q=${encodeURIComponent(q)}&limit=6`,
      );
      setResults(data.results);
      setProvider(data.provider);
      setSearched(true);
    } catch (err) {
      setResults([]);
      setProvider('');
      setSearched(true);
      setError(errorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  const addToLore = async (item: ResearchResultItem) => {
    if (locked || adding) return;
    setAdding(item.url);
    try {
      await apiFetch(`/api/projects/${projectId}/lore`, {
        method: 'POST',
        body: JSON.stringify({
          category: 'fact',
          title: item.title.slice(0, 240),
          details: `${item.snippet || item.title}\n\nSource: ${item.url}`.slice(0, 4000),
        }),
      });
      setAdded((prev) => ({ ...prev, [item.url]: true }));
      await onRefreshOverview();
      pushToast('Research added to Lore. Future chapters can use it.', 'success');
    } catch (err) {
      pushToast(errorMessage(err), 'error');
    } finally {
      setAdding(null);
    }
  };

  return (
    <div className="research-tab">
      <div className="side-section-intro">
        <span className="eyebrow">Web research</span>
        <p>Search the internet for facts, places, and background. Add useful results to Lore so chapter context can use them.</p>
      </div>

      <form className="research-form" onSubmit={(event) => void runSearch(event)}>
        <input
          className="input input-sm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the web…"
          aria-label="Search the web"
          disabled={searching}
        />
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={searching || query.trim().length < 2}
        >
          {searching ? <Spinner size={14} /> : <Search size={14} aria-hidden />} Search
        </button>
      </form>

      {error ? (
        <div className="alert alert-error alert-compact" role="alert">
          <AlertTriangle size={14} aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      {locked ? (
        <p className="hint research-hint">Pause or stop the active job to add research to Lore.</p>
      ) : null}

      {searched && !searching && !error && results.length === 0 ? (
        <div className="empty-inline">No results found. Try a different query.</div>
      ) : null}

      {results.length > 0 ? (
        <div className="research-results">
          <div className="research-provider-note">
            {results.length} {results.length === 1 ? 'result' : 'results'} from {provider}
          </div>
          {results.map((item) => {
            const isAdded = Boolean(added[item.url]) || lore.some((entry) => entry.details.includes(item.url));
            return (
              <article key={item.url} className="research-result">
                <a href={item.url} target="_blank" rel="noreferrer" className="research-result-title">
                  <span>{item.title}</span>
                  <ExternalLink size={12} aria-hidden />
                </a>
                {item.snippet ? <p>{item.snippet}</p> : null}
                <div className="research-result-foot">
                  <span className="research-source">{hostOf(item.url)}</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void addToLore(item)}
                    disabled={locked || isAdded || adding === item.url}
                  >
                    {adding === item.url ? (
                      <Spinner size={13} />
                    ) : isAdded ? (
                      <CheckCircle2 size={13} aria-hidden />
                    ) : (
                      <Plus size={13} aria-hidden />
                    )}
                    {isAdded ? 'In Lore' : 'Add to Lore'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
