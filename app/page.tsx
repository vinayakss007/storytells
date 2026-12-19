'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Database,
  FileDown,
  Layers,
  Library,
  ListChecks,
  PenLine,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { Project } from '@/lib/types';
import { formatDate, formatNumber, relativeTime } from '@/lib/utils';
import { AccountMenu } from '@/components/AccountMenu';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import { Toaster, useToasts } from '@/components/Toaster';

interface ProjectCard extends Project {
  completedChapters: number;
  totalWords: number;
}

const PIPELINE_STEPS = [
  {
    icon: Sparkles,
    kicker: 'Stage 1',
    title: 'Architect the whole book',
    body: 'A premise becomes a Story Bible, a cast with four-stage arcs, a plot outline, and a beat sheet for every chapter.',
  },
  {
    icon: PenLine,
    kicker: 'Stage 2',
    title: 'Write chapter by chapter',
    body: 'Each chapter receives the exact story bible, live character states, rolling summaries, open threads, and the final 600 words before it.',
  },
  {
    icon: ShieldCheck,
    kicker: 'Stage 3',
    title: 'Audit continuity',
    body: 'A ruthless editor checks knowledge, timeline, world rules, and tone. Critical issues trigger a targeted rewrite before the chapter is final.',
  },
  {
    icon: Database,
    kicker: 'Stage 4',
    title: 'Remember everything',
    body: 'Summaries, character deltas, lore, and thread updates are committed to the database so Chapter N+1 starts with accurate memory.',
  },
];

export default function DashboardPage() {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectCard | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { toasts, pushToast, dismiss } = useToasts();

  const loadProjects = useCallback(async () => {
    try {
      const data = await apiFetch<{ projects: ProjectCard[] }>('/api/projects');
      setProjects(data.projects);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const stats = useMemo(() => {
    return {
      novels: projects.length,
      chapters: projects.reduce((sum, project) => sum + project.completedChapters, 0),
      words: projects.reduce((sum, project) => sum + project.totalWords, 0),
    };
  }, [projects]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/projects/${deleteTarget.id}`, { method: 'DELETE' });
      pushToast(`“${deleteTarget.title}” was deleted.`, 'success');
      setDeleteTarget(null);
      await loadProjects();
    } catch (error) {
      pushToast(errorMessage(error), 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="dash-page">
      <header className="dash-nav">
        <Link href="/" className="brand" aria-label="Storyloom home">
          <span className="brand-mark">
            <PenLine size={18} aria-hidden />
          </span>
          <span className="brand-word">Storyloom</span>
        </Link>
        <div className="dash-nav-right">
          <span className="nav-note">
            <Database size={13} aria-hidden /> Persistent story memory
          </span>
          <Link href="/" className="nav-link active" aria-current="page">
            <Library size={15} aria-hidden /> Library
          </Link>
          <Link href="/tasks" className="nav-link">
            <ListChecks size={15} aria-hidden /> Tasks
          </Link>
          <Link href="/settings" className="nav-link">
            <Settings size={15} aria-hidden /> Settings
          </Link>
          <AccountMenu />
          <Link href="/new" className="btn btn-primary btn-sm">
            <Plus size={15} aria-hidden /> New novel
          </Link>
        </div>
      </header>

      <main>
        <section className="dash-hero">
          <div className="hero-copy">
            <div className="eyebrow hero-eyebrow">
              <span className="eyebrow-line" aria-hidden /> AI Novel Studio
            </div>
            <h1 className="hero-title">
              Write a novel that <em>remembers itself.</em>
            </h1>
            <p className="hero-lead">
              Storyloom plans your blueprint, writes chapter by chapter, audits continuity, and carries every character,
              clue, injury, and promise forward from Chapter 1 to the final page.
            </p>
            <div className="hero-actions">
              <Link href="/new" className="btn btn-primary btn-lg">
                Start a new novel <ArrowRight size={17} aria-hidden />
              </Link>
              <a href="#how-it-works" className="btn btn-secondary btn-lg">
                See how it works
              </a>
            </div>
            <div className="hero-trust">
              <span>
                <CheckCircle2 size={14} aria-hidden /> Any genre
              </span>
              <span>
                <CheckCircle2 size={14} aria-hidden /> 10 to 50+ chapters
              </span>
              <span>
                <CheckCircle2 size={14} aria-hidden /> DOCX · EPUB · PDF
              </span>
            </div>
          </div>

          <div className="ledger-stage" aria-hidden="true">
            <div className="ledger-orbit ledger-orbit-one" />
            <div className="ledger-orbit ledger-orbit-two" />
            <div className="ledger-card ledger-card-back">
              <div className="ledger-card-head">
                <span className="ledger-label">Rolling memory</span>
                <span className="ledger-chip">Chapter 13</span>
              </div>
              <p className="ledger-summary">
                Mira reaches the Glass Archive with a scraped forearm and the brass token still hidden in her coat. Ilse
                admits the sealed record is missing a page. Lucian&apos;s courier is already inside.
              </p>
              <div className="ledger-rule" />
              <div className="ledger-mini-row">
                <span>151 words</span>
                <span>Committed to SQLite</span>
              </div>
            </div>

            <div className="ledger-card ledger-card-mid">
              <div className="ledger-card-head">
                <span className="ledger-label">Live character state</span>
                <span className="ledger-chip ledger-chip-green">After Ch. 14</span>
              </div>
              <div className="ledger-person">
                <span className="ledger-avatar">MV</span>
                <div>
                  <strong>Mira Vance</strong>
                  <span>Protagonist · Turning Point</span>
                </div>
              </div>
              <div className="ledger-detail-grid">
                <div>
                  <span>Location</span>
                  <strong>Glass Archive</strong>
                </div>
                <div>
                  <span>Inventory</span>
                  <strong>+ second copy</strong>
                </div>
                <div>
                  <span>Physical</span>
                  <strong>Dull ache, left shoulder</strong>
                </div>
                <div>
                  <span>Knows</span>
                  <strong>Her family helped build the lie</strong>
                </div>
              </div>
              <div className="ledger-thread">
                <span className="ledger-dot" /> The Buried Record <em>resolved in Ch. 14</em>
              </div>
            </div>

            <div className="ledger-card ledger-card-front">
              <div className="ledger-card-head">
                <span className="ledger-label">Continuity audit</span>
                <span className="ledger-stamp">Passed</span>
              </div>
              <div className="ledger-audit-row">
                <ShieldCheck size={17} />
                <div>
                  <strong>No critical issues</strong>
                  <span>Knowledge · timeline · world rules · tone</span>
                </div>
              </div>
              <div className="ledger-audit-row">
                <Sparkles size={17} />
                <div>
                  <strong>1 targeted auto-fix applied</strong>
                  <span>Passage rewritten in place before memory commit</span>
                </div>
              </div>
              <div className="ledger-rule" />
              <div className="ledger-progress">
                <div className="ledger-progress-bar">
                  <span style={{ width: '56%' }} />
                </div>
                <span>Chapter 14 of 25</span>
              </div>
            </div>
          </div>
        </section>

        {projects.length > 0 ? (
          <section className="dash-stats" aria-label="Library totals">
            <div className="dash-stat">
              <Library size={18} aria-hidden />
              <div>
                <strong>{formatNumber(stats.novels)}</strong>
                <span>{stats.novels === 1 ? 'novel' : 'novels'} in your library</span>
              </div>
            </div>
            <div className="dash-stat">
              <Layers size={18} aria-hidden />
              <div>
                <strong>{formatNumber(stats.chapters)}</strong>
                <span>chapters written</span>
              </div>
            </div>
            <div className="dash-stat">
              <BookOpen size={18} aria-hidden />
              <div>
                <strong>{formatNumber(stats.words)}</strong>
                <span>words on the page</span>
              </div>
            </div>
          </section>
        ) : null}

        <section className="library-section" id="library">
          <div className="section-head">
            <div>
              <div className="eyebrow">Your library</div>
              <h2 className="section-title">Novels in progress</h2>
            </div>
            {projects.length > 0 ? (
              <span className="section-count">
                {projects.length} {projects.length === 1 ? 'project' : 'projects'}
              </span>
            ) : null}
          </div>

          {loading ? (
            <div className="library-loading">
              <Spinner size={20} /> Loading your library…
            </div>
          ) : loadError ? (
            <div className="alert alert-error">
              <span>{loadError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadProjects()}>
                Try again
              </button>
            </div>
          ) : projects.length === 0 ? (
            <div className="empty-library">
              <div className="empty-library-art" aria-hidden="true">
                <div className="empty-sheet empty-sheet-one" />
                <div className="empty-sheet empty-sheet-two">
                  <span />
                  <span />
                  <span />
                  <span className="short" />
                </div>
                <div className="empty-quill">
                  <PenLine size={26} />
                </div>
              </div>
              <h3 className="serif">Your first blank page is waiting.</h3>
              <p>
                Start with a premise, a genre, and a length. Storyloom builds the complete blueprint for you to review and
                edit before a single chapter is written.
              </p>
              <Link href="/new" className="btn btn-primary btn-lg">
                <Plus size={17} aria-hidden /> Start your first novel
              </Link>
              <div className="empty-steps">
                <span>
                  <strong>1</strong> Describe your idea
                </span>
                <span>
                  <strong>2</strong> Review the blueprint
                </span>
                <span>
                  <strong>3</strong> Write &amp; export
                </span>
              </div>
            </div>
          ) : (
            <div className="project-grid">
              {projects.map((project) => {
                const pct = project.targetChapters
                  ? Math.min(100, Math.round((project.completedChapters / project.targetChapters) * 100))
                  : 0;
                const needsBlueprint = project.status === 'planned' || project.status === 'draft';
                const href = needsBlueprint ? `/projects/${project.id}/blueprint` : `/projects/${project.id}`;
                return (
                  <article key={project.id} className="project-card">
                    <div className="project-card-top">
                      <span className="project-genre">
                        {project.genre}
                        {project.subGenre ? ` · ${project.subGenre}` : ''}
                      </span>
                      <StatusBadge status={project.status} pulse={project.status === 'writing'} />
                    </div>
                    <Link href={href} className="project-title-link">
                      <h3 className="project-title serif">{project.title}</h3>
                    </Link>
                    <p className="project-premise">{project.premise}</p>
                    <div className="project-progress">
                      <div className="progress-head">
                        <span>
                          {project.completedChapters} of {project.targetChapters} chapters
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="project-card-foot">
                      <div className="project-meta">
                        <span title="Project creator">
                          <Users size={13} aria-hidden /> {project.ownerName || 'Guest'}
                        </span>
                        <span>
                          <BookOpen size={13} aria-hidden /> {formatNumber(project.totalWords)} words
                        </span>
                        <span>
                          <Clock size={13} aria-hidden /> {relativeTime(project.updatedAt)}
                        </span>
                      </div>
                      <div className="project-card-actions">
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          onClick={() => setDeleteTarget(project)}
                          aria-label={`Delete ${project.title}`}
                          title="Delete project"
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                        <Link href={href} className="btn btn-dark btn-sm">
                          {project.status === 'planned'
                            ? 'Review blueprint'
                            : project.status === 'draft'
                              ? 'Open setup'
                              : 'Open workspace'}{' '}
                          <ArrowRight size={14} aria-hidden />
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="how-section" id="how-it-works">
          <div className="how-head">
            <div>
              <div className="eyebrow eyebrow-light">The engine</div>
              <h2 className="section-title how-title">Four stages. One continuous memory.</h2>
            </div>
            <p>
              Most AI drafts forget Chapter 1 by Chapter 10. Storyloom treats the novel like a database: every fact,
              injury, secret, and promise is stored, checked, and injected into the next chapter.
            </p>
          </div>
          <div className="how-grid">
            {PIPELINE_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div key={step.kicker} className="how-step">
                  <div className="how-step-top">
                    <span className="how-icon">
                      <Icon size={19} aria-hidden />
                    </span>
                    <span className="how-kicker">{step.kicker}</span>
                  </div>
                  <h3 className="serif">{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              );
            })}
          </div>
          <div className="how-footer">
            <div className="how-footer-item">
              <Users size={16} aria-hidden /> Live character states, arcs, and knowledge
            </div>
            <div className="how-footer-item">
              <FileDown size={16} aria-hidden /> Export DOCX, EPUB, PDF, and Markdown
            </div>
            <div className="how-footer-item">
              <ShieldCheck size={16} aria-hidden /> Bring OpenAI, Anthropic, Ollama, or a custom endpoint
            </div>
          </div>
        </section>
      </main>

      <footer className="dash-footer">
        <span>Storyloom · AI Novel Studio</span>
        <span>API keys stay on the server. Your manuscripts stay in your database.</span>
      </footer>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => (!deleting ? setDeleteTarget(null) : undefined)}
        title="Delete this novel?"
        subtitle={deleteTarget ? `“${deleteTarget.title}” · ${deleteTarget.completedChapters} completed chapters` : undefined}
        size="sm"
        busy={deleting}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Keep novel
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()} disabled={deleting}>
              {deleting ? <Spinner size={15} /> : <Trash2 size={15} aria-hidden />} Delete permanently
            </button>
          </>
        }
      >
        <p className="modal-copy">
          This removes the project, its blueprint, every chapter, all versions, story memory, and job history from the
          database. This action cannot be undone.
        </p>
      </Modal>

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
