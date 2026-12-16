'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Cpu,
  GitBranch,
  Layers,
  Lock,
  PenLine,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { ProjectOverview } from '@/lib/types';
import { cn, formatNumber } from '@/lib/utils';
import { Modal } from '@/components/Modal';
import { PageLoader, Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import { Toaster, useToasts } from '@/components/Toaster';
import { buildDraftFromOverview } from '@/components/review/build';
import type { DraftState, DraftThread } from '@/components/review/types';
import { StoryBibleTab } from '@/components/review/StoryBibleTab';
import { CharactersTab } from '@/components/review/CharactersTab';
import { ThreadsTab } from '@/components/review/ThreadsTab';
import { BeatsTab } from '@/components/review/BeatsTab';

type TabId = 'bible' | 'characters' | 'threads' | 'beats';
type Busy = null | 'save' | 'approve' | 'start' | 'regenerate' | 'generate';

const TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof BookOpen }> = [
  { id: 'bible', label: 'Story Bible', shortLabel: 'Bible', icon: BookOpen },
  { id: 'characters', label: 'Characters', shortLabel: 'Cast', icon: Users },
  { id: 'threads', label: 'Plot Threads', shortLabel: 'Threads', icon: GitBranch },
  { id: 'beats', label: 'Chapter Beats', shortLabel: 'Beats', icon: Layers },
];

function cloneDraft<T>(value: T): T {
  return typeof structuredClone === 'function' ? structuredClone(value) : (JSON.parse(JSON.stringify(value)) as T);
}

export default function BlueprintReviewPage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id;
  const router = useRouter();
  const { toasts, pushToast, dismiss } = useToasts();

  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [threads, setThreads] = useState<DraftThread[]>([]);
  const [baselineThreads, setBaselineThreads] = useState<DraftThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('bible');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const applyOverview = useCallback((data: ProjectOverview) => {
    const built = buildDraftFromOverview(data);
    setOverview(data);
    setDraft(built.draft);
    setThreads(built.threads);
    setBaselineThreads(built.threads.map((thread) => ({ ...thread })));
    setDirty(false);
  }, []);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<ProjectOverview>(`/api/projects/${projectId}`);
      applyOverview(data);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [projectId, applyOverview]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const project = overview?.project;
  const hasWrittenChapters = overview?.chapters.some((chapter) => chapter.status !== 'planned') ?? false;
  const locked = !project ? true : hasWrittenChapters || ['writing', 'paused', 'completed'].includes(project.status);
  const needsGeneration = !overview || !draft || !overview.storyBible || overview.chapters.length === 0;
  const canEdit = Boolean(project) && !locked && !needsGeneration;
  const formLocked = !canEdit || busy !== null;

  const update = useCallback(
    (mutator: (next: DraftState) => void) => {
      if (!canEdit || busy) return;
      setDirty(true);
      setActionError(null);
      setDraft((prev) => {
        if (!prev) return prev;
        const next = cloneDraft(prev);
        mutator(next);
        return next;
      });
    },
    [canEdit, busy],
  );

  const updateThreads = useCallback(
    (mutator: (next: DraftThread[]) => void) => {
      if (!canEdit || busy) return;
      setDirty(true);
      setActionError(null);
      setThreads((prev) => {
        const next = cloneDraft(prev);
        mutator(next);
        return next;
      });
    },
    [canEdit, busy],
  );

  const renameThreadRefs = useCallback(
    (oldTitle: string, newTitle: string) => {
      update((next) => {
        next.chapter_beats.forEach((beat) => {
          beat.plot_threads_advanced = beat.plot_threads_advanced.map((title) => (title === oldTitle ? newTitle : title));
          beat.plot_threads_resolved = beat.plot_threads_resolved.map((title) => (title === oldTitle ? newTitle : title));
        });
      });
    },
    [update],
  );

  const persistDraft = async (): Promise<ProjectOverview> => {
    if (!draft || !overview) throw new Error('Nothing to save.');
    const id = overview.project.id;

    await apiFetch(`/api/projects/${id}/blueprint`, {
      method: 'PUT',
      body: JSON.stringify({
        story_bible: draft.story_bible,
        plot_outline: draft.plot_outline,
        characters: draft.characters,
        chapter_beats: draft.chapter_beats,
      }),
    });

    try {
      const originalIds = new Set(baselineThreads.map((thread) => thread.id).filter((value): value is string => Boolean(value)));
      const keptIds = new Set(threads.map((thread) => thread.id).filter((value): value is string => Boolean(value)));

      for (const thread of threads) {
        const body = {
          title: thread.title,
          description: thread.description,
          targetResolutionChapter: thread.targetResolutionChapter,
        };
        if (thread.id && originalIds.has(thread.id)) {
          await apiFetch(`/api/projects/${id}/threads/${thread.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        } else {
          await apiFetch(`/api/projects/${id}/threads`, {
            method: 'POST',
            body: JSON.stringify({ ...body, introducedInChapter: thread.introducedInChapter }),
          });
        }
      }

      for (const original of baselineThreads) {
        if (original.id && !keptIds.has(original.id)) {
          await apiFetch(`/api/projects/${id}/threads/${original.id}`, { method: 'DELETE' });
        }
      }
    } catch (error) {
      // Thread sync can fail partway through. The blueprint itself is saved, so reload the database state.
      try {
        const fresh = await apiFetch<ProjectOverview>(`/api/projects/${id}`);
        applyOverview(fresh);
      } catch {
        // Keep the local draft if refreshing also fails.
      }
      throw error;
    }

    return apiFetch<ProjectOverview>(`/api/projects/${id}`);
  };

  const saveOnly = async () => {
    if (!canEdit || busy) return;
    setBusy('save');
    setActionError(null);
    try {
      const fresh = await persistDraft();
      applyOverview(fresh);
      pushToast('Blueprint changes saved.', 'success');
    } catch (error) {
      const message = errorMessage(error);
      setActionError(message);
      pushToast(message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const approveFlow = async (autoStart: boolean) => {
    if (!overview || !draft || !canEdit || busy) return;
    setBusy(autoStart ? 'start' : 'approve');
    setActionError(null);
    try {
      let fresh = await persistDraft();
      if (fresh.project.status !== 'ready') {
        fresh = await apiFetch<ProjectOverview>(`/api/projects/${fresh.project.id}/approve`, { method: 'POST', body: '{}' });
      }
      applyOverview(fresh);

      if (autoStart) {
        await apiFetch(`/api/projects/${fresh.project.id}/auto-write`, { method: 'POST', body: '{}' });
        pushToast('Blueprint approved. Auto-write is starting…', 'success');
        router.push(`/projects/${fresh.project.id}`);
        return;
      }
      pushToast('Blueprint approved. Your workspace is ready.', 'success');
      setTab('bible');
    } catch (error) {
      const message = errorMessage(error);
      setActionError(message);
      pushToast(message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const regenerate = async () => {
    if (!overview || busy) return;
    setRegenOpen(false);
    setBusy('regenerate');
    setActionError(null);
    try {
      const fresh = await apiFetch<ProjectOverview>(`/api/projects/${overview.project.id}/blueprint`, {
        method: 'POST',
        body: '{}',
      });
      applyOverview(fresh);
      pushToast('A fresh blueprint is ready. Review it before approving.', 'success');
    } catch (error) {
      const message = errorMessage(error);
      setActionError(message);
      pushToast(message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const generateFromScratch = async () => {
    if (!overview || busy) return;
    setBusy('generate');
    setGenError(null);
    try {
      const fresh = await apiFetch<ProjectOverview>(`/api/projects/${overview.project.id}/blueprint`, {
        method: 'POST',
        body: '{}',
      });
      applyOverview(fresh);
      pushToast('Blueprint generated. Edit anything you like, then approve.', 'success');
    } catch (error) {
      setGenError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="review-page">
        <PageLoader label="Opening your blueprint…" />
      </div>
    );
  }

  if (!overview || !project) {
    return (
      <div className="review-page">
        <header className="review-topbar">
          <div className="review-topbar-left">
            <Link href="/" className="brand" aria-label="Storyloom home">
              <span className="brand-mark">
                <PenLine size={18} aria-hidden />
              </span>
              <span className="brand-word">Storyloom</span>
            </Link>
          </div>
        </header>
        <div className="review-error-page">
          <div className="review-error-card">
            <div className="eyebrow">Blueprint</div>
            <h1 className="serif">We could not open this project.</h1>
            <p className="muted">{loadError || 'The project may have been deleted.'}</p>
            <div className="review-error-actions">
              <button type="button" className="btn btn-primary" onClick={() => void load()}>
                Try again
              </button>
              <Link href="/" className="btn btn-secondary">
                <ArrowLeft size={15} aria-hidden /> Back to library
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (needsGeneration) {
    return (
      <div className="review-page">
        <header className="review-topbar">
          <div className="review-topbar-left">
            <Link href="/" className="brand" aria-label="Storyloom home">
              <span className="brand-mark">
                <PenLine size={18} aria-hidden />
              </span>
              <span className="brand-word">Storyloom</span>
            </Link>
            <span className="review-topbar-sep" aria-hidden />
            <span className="review-topbar-title">{project.title}</span>
          </div>
          <div className="review-actions">
            <Link href="/" className="btn btn-ghost btn-sm">
              <ArrowLeft size={15} aria-hidden /> Library
            </Link>
          </div>
        </header>

        <div className="review-empty-page">
          <div className="review-empty-card">
            <div className="generating-pulse">
              <span className="pulse-ring pulse-ring-one" />
              <span className="pulse-ring pulse-ring-two" />
              <span className="pulse-core">
                <Sparkles size={24} />
              </span>
            </div>
            <div className="eyebrow">Stage 1 · Master blueprint</div>
            <h1 className="serif">Build the blueprint for “{project.title}”</h1>
            <p className="review-empty-premise">{project.premise}</p>
            <div className="review-meta-row review-meta-center">
              <span className="meta-chip">{project.genre}{project.subGenre ? ` · ${project.subGenre}` : ''}</span>
              <span className="meta-chip">{project.pov} · {project.tense} tense</span>
              <span className="meta-chip">{project.targetChapters} chapters · {formatNumber(project.wordsPerChapter)} words each</span>
              <span className="meta-chip"><Cpu size={12} aria-hidden /> {project.modelConfig.blueprintModel}</span>
            </div>
            {genError ? (
              <div className="alert alert-error review-empty-alert" role="alert">
                <span>{genError}</span>
              </div>
            ) : null}
            {busy === 'generate' ? (
              <div className="review-empty-progress" aria-live="polite">
                <Spinner size={18} /> Architecting the Story Bible, cast, plot threads, and {project.targetChapters} chapter beats…
                <span className="muted">Keep this tab open. Live models can take 30–120 seconds.</span>
              </div>
            ) : null}
            <div className="review-error-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void generateFromScratch()} disabled={busy !== null}>
                {busy === 'generate' ? <Spinner size={17} /> : <Sparkles size={17} aria-hidden />}
                {genError ? 'Retry blueprint' : 'Generate Novel Blueprint'}
              </button>
              <Link href="/" className="btn btn-secondary btn-lg">
                Back to library
              </Link>
            </div>
            <p className="hint review-empty-hint">Nothing is written yet. You review and edit everything first.</p>
          </div>
        </div>
        <Toaster toasts={toasts} dismiss={dismiss} />
      </div>
    );
  }

  const status = project.status;
  const activeTab = tab;

  return (
    <div className="review-page">
      <header className="review-topbar">
        <div className="review-topbar-left">
          <Link href="/" className="brand" aria-label="Storyloom home">
            <span className="brand-mark">
              <PenLine size={18} aria-hidden />
            </span>
            <span className="brand-word">Storyloom</span>
          </Link>
          <span className="review-topbar-sep" aria-hidden />
          <span className="review-topbar-title" title={project.title}>
            {project.title}
          </span>
        </div>

        <div className="review-actions">
          {dirty && canEdit ? <span className="unsaved-note">Unsaved changes</span> : null}

          {canEdit ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void saveOnly()} disabled={busy !== null || !dirty}>
              {busy === 'save' ? <Spinner size={14} /> : <Save size={15} aria-hidden />} Save changes
            </button>
          ) : null}

          {canEdit ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setRegenOpen(true)}
              disabled={busy !== null}
              title="Replace this blueprint with a fresh Stage 1 draft"
            >
              <RotateCcw size={15} aria-hidden /> Regenerate
            </button>
          ) : null}

          {canEdit && status === 'planned' ? (
            <button type="button" className="btn btn-dark btn-sm" onClick={() => void approveFlow(false)} disabled={busy !== null}>
              {busy === 'approve' ? <Spinner size={14} /> : <Check size={15} aria-hidden />} Approve blueprint
            </button>
          ) : null}

          {canEdit ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void approveFlow(true)} disabled={busy !== null}>
              {busy === 'start' ? <Spinner size={14} /> : status === 'planned' ? <Sparkles size={15} aria-hidden /> : <PenLine size={15} aria-hidden />}
              {status === 'planned' ? 'Auto-Approve & Start' : 'Auto-Write Entire Novel'}
            </button>
          ) : null}

          {!canEdit || status === 'ready' ? (
            <Link href={`/projects/${project.id}`} className="btn btn-primary btn-sm">
              Open workspace <ArrowRight size={14} aria-hidden />
            </Link>
          ) : null}
        </div>
      </header>

      <main className="review-main">
        <section className="review-hero">
          <div className="review-hero-main">
            <div className="eyebrow">Stage 1 · Master blueprint</div>
            <h1 className="serif">{project.title}</h1>
            <p className="review-premise">{project.premise}</p>
            <div className="review-meta-row">
              <StatusBadge status={project.status} pulse={project.status === 'writing'} />
              <span className="meta-chip">{project.genre}{project.subGenre ? ` · ${project.subGenre}` : ''}</span>
              {project.tone ? <span className="meta-chip">{project.tone}</span> : null}
              <span className="meta-chip">{project.pov} · {project.tense} tense</span>
              <span className="meta-chip">{project.targetChapters} chapters · {formatNumber(project.wordsPerChapter)} words each</span>
              <span className="meta-chip"><Cpu size={12} aria-hidden /> {project.modelConfig.writingModel}</span>
            </div>
          </div>
          <div className="review-hero-stats">
            <div>
              <strong>{overview.characters.length}</strong>
              <span>Characters</span>
            </div>
            <div>
              <strong>{overview.plotThreads.length}</strong>
              <span>Plot threads</span>
            </div>
            <div>
              <strong>{overview.chapters.length}</strong>
              <span>Chapter beats</span>
            </div>
            <div>
              <strong>{formatNumber(project.targetChapters * project.wordsPerChapter)}</strong>
              <span>Planned words</span>
            </div>
          </div>
        </section>

        {locked ? (
          <div className="review-banner review-banner-locked">
            <Lock size={17} aria-hidden />
            <div>
              <strong>This blueprint is locked.</strong>
              <span>
                Writing has started, so the cast, beats, and threads stay fixed to keep story memory consistent. Edit the Story
                Bible, live character states, threads, and lore from the workspace.
              </span>
            </div>
          </div>
        ) : busy === 'regenerate' ? (
          <div className="review-banner review-banner-progress" aria-live="polite">
            <Spinner size={17} />
            <div>
              <strong>Stage 1 is rebuilding the blueprint…</strong>
              <span>Keep this tab open. This can take 30–120 seconds for long books with a live model.</span>
            </div>
          </div>
        ) : status === 'ready' ? (
          <div className="review-banner review-banner-ready">
            <CheckCircle2 size={17} aria-hidden />
            <div>
              <strong>Blueprint approved.</strong>
              <span>You can still edit and save it, start auto-write, or open the workspace to write chapters yourself.</span>
            </div>
          </div>
        ) : !canEdit ? (
          <div className="review-banner review-banner-locked">
            <ShieldCheck size={17} aria-hidden />
            <div>
              <strong>Review only.</strong>
              <span>This project has already moved past the planning stage.</span>
            </div>
          </div>
        ) : null}

        {actionError ? (
          <div className="alert alert-error review-alert" role="alert">
            <span>{actionError}</span>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setActionError(null)} aria-label="Dismiss error">
              <X size={15} aria-hidden />
            </button>
          </div>
        ) : null}

        <div className="review-tabs-wrap">
          <div className="review-tabs" role="tablist" aria-label="Blueprint sections">
            {TABS.map((item) => {
              const Icon = item.icon;
              const count =
                item.id === 'characters'
                  ? draft.characters.length
                  : item.id === 'threads'
                    ? threads.length
                    : item.id === 'beats'
                      ? draft.chapter_beats.length
                      : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === item.id}
                  className={cn('tab-btn', activeTab === item.id && 'active')}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={16} aria-hidden />
                  <span className="tab-label-full">{item.label}</span>
                  <span className="tab-label-short">{item.shortLabel}</span>
                  {count !== null ? <span className="tab-count">{count}</span> : null}
                </button>
              );
            })}
          </div>
        </div>

        <section className="review-body" role="tabpanel">
          {activeTab === 'bible' ? <StoryBibleTab draft={draft} locked={formLocked} update={update} /> : null}
          {activeTab === 'characters' ? (
            <CharactersTab draft={draft} locked={formLocked} update={update} onError={(message) => pushToast(message, 'error')} />
          ) : null}
          {activeTab === 'threads' ? (
            <ThreadsTab
              threads={threads}
              targetChapters={project.targetChapters}
              locked={formLocked}
              updateThreads={updateThreads}
              onRenameThread={renameThreadRefs}
              onError={(message) => pushToast(message, 'error')}
            />
          ) : null}
          {activeTab === 'beats' ? <BeatsTab draft={draft} threads={threads} locked={formLocked} update={update} /> : null}
        </section>

        {canEdit ? (
          <div className="review-bottom-note">
            <span>
              <CheckCircle2 size={14} aria-hidden /> Changes stay local until you press <strong>Save changes</strong> or approve.
            </span>
            <span>Every save is validated against the blueprint schema before it reaches the database.</span>
          </div>
        ) : null}
      </main>

      <Modal
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title="Regenerate the blueprint?"
        subtitle={`${project.title} · ${project.targetChapters} chapters`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRegenOpen(false)}>
              Keep current blueprint
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void regenerate()}>
              <RotateCcw size={15} aria-hidden /> Regenerate blueprint
            </button>
          </>
        }
      >
        <p className="modal-copy">
          Stage 1 will use the same premise, genre, tone, POV, tense, length, and AI engine to build a new Story Bible, cast,
          plot threads, and beat sheets. Any edits or unsaved changes in the current blueprint will be replaced. Regeneration
          is only available before a chapter is written.
        </p>
      </Modal>

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
