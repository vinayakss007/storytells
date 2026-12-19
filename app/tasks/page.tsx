'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  History,
  ListChecks,
  Pause,
  PenLine,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Square,
  Timer,
  UserRound,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { TaskDetail, TaskListItem, WorkerStatus } from '@/lib/types';
import { cn, formatCost, formatDateTime, formatNumber, relativeTime, titleCase } from '@/lib/utils';
import { AccountMenu } from '@/components/AccountMenu';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import { Toaster, useToasts } from '@/components/Toaster';

type Filter = 'all' | 'active' | 'history';

const PHASE_LABELS: Record<string, string> = {
  queued: 'Queued',
  planning: 'Planning blueprint',
  writing: 'Writing',
  checking_previous: 'Checking previous chapters',
  repairing_memory: 'Repairing previous-chapter memory',
  writing_chapter: 'Writing chapter',
  resyncing: 'Re-syncing story memory',
  paused: 'Paused by user',
  completed: 'Completed',
  failed: 'Failed',
  stopped: 'Stopped',
};

const SOURCE_LABELS: Record<string, string> = {
  quick_start: 'Quick start',
  workspace: 'Workspace',
  resync: 'Memory re-sync',
  system: 'Background supervisor',
  retry: 'Automatic retry',
};

const EVENT_TITLES: Record<string, string> = {
  created: 'Task requested',
  started: 'Worker started',
  phase: 'Phase changed',
  blueprint: 'Blueprint ready',
  preflight: 'Previous-work check',
  writing: 'Writing chapter',
  chapter_done: 'Chapter complete',
  memory_resynced: 'Memory re-extracted',
  completed: 'Task completed',
  failed: 'Task failed',
  paused: 'Paused',
  resumed: 'Resumed',
  stopped: 'Stopped',
  retry: 'Retry',
  retrying: 'Automatic retry',
  retry_exhausted: 'Retry limit reached',
  recovered: 'Worker re-attached',
  auto_resumed: 'Auto-resumed',
};

function phaseLabel(phase: string | null): string {
  if (!phase) return 'Starting';
  return PHASE_LABELS[phase] || titleCase(phase);
}

function isActiveTask(task: TaskListItem): boolean {
  return task.status === 'running' || task.status === 'pending' || task.status === 'paused';
}

function taskProgressText(task: TaskListItem): string {
  if (task.status === 'completed') return 'Done';
  if (task.type === 'resync') {
    return task.currentChapter ? `Memory at Ch. ${task.currentChapter}${task.totalChapters ? ` of ${task.totalChapters}` : ''}` : 'Re-syncing';
  }
  if (task.totalChapters) {
    return `Chapter ${task.currentChapter ?? '—'} of ${task.totalChapters}`;
  }
  return task.currentChapter ? `Chapter ${task.currentChapter}` : 'Planning';
}

export default function TasksPage() {
  const { toasts, pushToast, dismiss } = useToasts();
  const [tasks, setTasks] = useState<TaskListItem[]>([]);
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadTasks = useCallback(async (silent = false) => {
    if (!silent) setLoadError(null);
    try {
      const data = await apiFetch<{ tasks: TaskListItem[]; worker: WorkerStatus }>('/api/tasks');
      setTasks(data.tasks);
      setWorker(data.worker);
      setLoadError(null);
    } catch (error) {
      if (!silent) setLoadError(errorMessage(error));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const data = await apiFetch<{ task: TaskDetail }>(`/api/tasks/${id}`);
      setDetail(data.task);
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setDetailLoading(false);
    }
  }, [pushToast]);

  const openDetail = (task: TaskListItem) => {
    setDetailId(task.id);
    setDetail(null);
    void loadDetail(task.id);
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
  };

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const hasActive = useMemo(() => tasks.some(isActiveTask), [tasks]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadTasks(true);
      if (detailId) void loadDetail(detailId);
    }, hasActive || detailId ? 3000 : 10000);
    return () => window.clearInterval(interval);
  }, [hasActive, detailId, loadTasks, loadDetail]);

  const stats = useMemo(() => {
    return {
      active: tasks.filter((task) => task.status === 'running' || task.status === 'pending').length,
      paused: tasks.filter((task) => task.status === 'paused').length,
      completed: tasks.filter((task) => task.status === 'completed').length,
      failed: tasks.filter((task) => task.status === 'failed').length,
    };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (filter === 'active' && !isActiveTask(task)) return false;
      if (filter === 'history' && isActiveTask(task)) return false;
      if (!query) return true;
      return [
        task.projectTitle,
        task.requestedByName,
        task.projectOwnerName,
        task.status,
        task.phase || '',
        task.error || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [tasks, filter, search]);

  const runAction = async (task: TaskListItem, action: 'pause' | 'resume' | 'stop' | 'restart') => {
    const key = `${action}:${task.id}`;
    if (busyAction) return;
    setBusyAction(key);
    try {
      if (action === 'restart') {
        if (task.type === 'auto_write') {
          await apiFetch(`/api/projects/${task.projectId}/auto-write`, {
            method: 'POST',
            body: JSON.stringify({ source: 'workspace' }),
          });
          pushToast(`New auto-write task started for “${task.projectTitle}”.`, 'success');
        } else {
          const data = await apiFetch<{ job: unknown | null; message?: string }>(
            `/api/projects/${task.projectId}/chapters/1/resync`,
            { method: 'POST', body: '{}' },
          );
          if (data.job) pushToast(`New memory re-sync started for “${task.projectTitle}”.`, 'success');
          else pushToast(data.message || 'Story memory is already in sync.', 'info');
        }
      } else {
        await apiFetch(`/api/projects/${task.projectId}/job`, {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
        pushToast(
          action === 'pause'
            ? `Paused “${task.projectTitle}”.`
            : action === 'resume'
              ? `Resumed “${task.projectTitle}”.`
              : `Stopped “${task.projectTitle}”.`,
          'success',
        );
      }
      await loadTasks(true);
      if (detailId === task.id) await loadDetail(task.id);
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const activeFilterCounts: Record<Filter, number> = {
    all: tasks.length,
    active: tasks.filter(isActiveTask).length,
    history: tasks.filter((task) => !isActiveTask(task)).length,
  };

  return (
    <div className="tasks-page">
      <header className="dash-nav">
        <Link href="/" className="brand" aria-label="Storyloom home">
          <span className="brand-mark">
            <PenLine size={18} aria-hidden />
          </span>
          <span className="brand-word">Storyloom</span>
        </Link>
        <div className="dash-nav-right">
          <Link href="/" className="nav-link">
            <BookOpen size={15} aria-hidden /> Library
          </Link>
          <Link href="/tasks" className="nav-link active" aria-current="page">
            <ListChecks size={15} aria-hidden /> Tasks
          </Link>
          <Link href="/settings" className="nav-link">
            <Settings size={15} aria-hidden /> Settings
          </Link>
          <AccountMenu />
          <Link href="/new" className="btn btn-primary btn-sm">
            <PenLine size={15} aria-hidden /> New novel
          </Link>
        </div>
      </header>

      <main className="tasks-shell">
        <section className="tasks-hero">
          <div className="tasks-hero-copy">
            <div className="eyebrow">Background work</div>
            <h1 className="serif">Tasks &amp; history</h1>
            <p>
              Every auto-write and memory re-sync run is recorded here with who requested it, which project it belongs
              to, live progress, previous-chapter checks, and controls.
            </p>
          </div>
          <div className="tasks-hero-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadTasks()}
              disabled={loading}
            >
              {loading ? <Spinner size={14} /> : <RefreshCw size={14} aria-hidden />} Refresh
            </button>
            <Link href="/new" className="btn btn-primary btn-sm">
              Start a new book <ArrowRight size={14} aria-hidden />
            </Link>
            <Link href="/" className="btn btn-ghost btn-sm">
              <ArrowLeft size={14} aria-hidden /> Back to library
            </Link>
          </div>
        </section>

        <div
          className={cn('tasks-worker', worker?.online ? 'online' : 'offline')}
          role="status"
          aria-live="polite"
        >
          <div className="tasks-worker-main">
            <span className="worker-pulse" aria-hidden>
              {worker?.online ? <Wifi size={17} /> : <WifiOff size={17} />}
            </span>
            <div className="tasks-worker-text">
              <strong>
                {worker?.online ? 'Background worker online' : 'Background worker not responding'}
              </strong>
              <span>
                {worker?.online
                  ? `Background worker${worker.pid ? ` (PID ${worker.pid})` : ''} is processing the queue. Jobs keep running when no browser is open and resume after a restart.`
                  : 'The worker heartbeat is stale. It restarts automatically with the server, or run `npm run worker` for always-on background writing.'}
              </span>
            </div>
          </div>
          <div className="tasks-worker-meta">
            {worker?.activeProjects ? <span>{worker.activeProjects} active project{worker.activeProjects === 1 ? '' : 's'}</span> : null}
            {worker?.lastHeartbeatAt ? (
              <span>Heartbeat {relativeTime(worker.lastHeartbeatAt)}</span>
            ) : null}
            <span>Worker {worker?.workerId || '—'}</span>
          </div>
        </div>

        <div className="tasks-stats" aria-label="Task totals">
          <div className="task-stat task-stat-running">
            <span className="task-stat-icon"><Activity size={17} aria-hidden /></span>
            <div>
              <strong>{stats.active}</strong>
              <span>Active now</span>
            </div>
          </div>
          <div className="task-stat">
            <span className="task-stat-icon"><Pause size={16} aria-hidden /></span>
            <div>
              <strong>{stats.paused}</strong>
              <span>Paused</span>
            </div>
          </div>
          <div className="task-stat task-stat-completed">
            <span className="task-stat-icon"><CheckCircle2 size={17} aria-hidden /></span>
            <div>
              <strong>{stats.completed}</strong>
              <span>Completed</span>
            </div>
          </div>
          <div className="task-stat task-stat-failed">
            <span className="task-stat-icon"><AlertTriangle size={16} aria-hidden /></span>
            <div>
              <strong>{stats.failed}</strong>
              <span>Failed</span>
            </div>
          </div>
        </div>

        <div className="tasks-toolbar">
          <div className="segmented" role="tablist" aria-label="Filter tasks">
            {(['all', 'active', 'history'] as Filter[]).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={filter === item}
                className={filter === item ? 'active' : ''}
                onClick={() => setFilter(item)}
              >
                {item === 'all' ? 'All' : item === 'active' ? 'Active' : 'History'}
                <em>{activeFilterCounts[item]}</em>
              </button>
            ))}
          </div>
          <label className="tasks-search">
            <Search size={15} aria-hidden />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search project, requester, status…"
              aria-label="Search tasks"
            />
          </label>
        </div>

        {loadError ? (
          <div className="alert alert-error tasks-alert" role="alert">
            <AlertTriangle size={16} aria-hidden />
            <span>{loadError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadTasks()}>
              Try again
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="tasks-loading">
            <Spinner size={18} /> Loading background tasks…
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="tasks-empty">
            <ListChecks size={30} aria-hidden />
            <strong>{tasks.length === 0 ? 'No background tasks yet.' : 'No tasks match this view.'}</strong>
            <p>
              {tasks.length === 0
                ? 'Start a novel with Quick Start or Auto-Write Entire Novel. Tasks will appear here with owner, phase, progress, and full event history.'
                : 'Try another filter or clear the search to see previous background runs.'}
            </p>
            {tasks.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
              >
                Clear filters
              </button>
            ) : (
              <Link href="/new" className="btn btn-primary btn-sm">
                Start a new book <ArrowRight size={14} aria-hidden />
              </Link>
            )}
          </div>
        ) : (
          <div className="tasks-list">
            {filteredTasks.map((task) => {
              const pct = Math.min(100, Math.max(0, Math.round(task.progress || 0)));
              const active = task.status === 'running' || task.status === 'pending';
              const canRestart =
                (task.status === 'failed' || task.status === 'stopped') &&
                !(task.type === 'auto_write' && task.projectStatus === 'completed');
              const TaskIcon =
                task.type === 'auto_write'
                  ? task.status === 'completed'
                    ? CheckCircle2
                    : task.status === 'running' || task.status === 'pending'
                      ? Activity
                      : BookOpen
                  : History;
              return (
                <article key={task.id} className={cn('task-card', `task-${task.status}`)}>
                  <div className="task-card-main">
                    <span className="task-icon" aria-hidden>
                      <TaskIcon size={18} />
                    </span>
                    <div className="task-info">
                      <div className="task-title-row">
                        <Link href={`/projects/${task.projectId}`} className="task-project-link">
                          {task.projectTitle}
                        </Link>
                        <StatusBadge status={task.status} pulse={active} />
                      </div>
                      <div className="task-type-label">
                        {task.type === 'auto_write' ? 'Auto-write entire novel' : 'Memory re-sync'}
                        {task.phase ? ` · ${phaseLabel(task.phase)}` : ''}
                      </div>
                      <div className="task-meta">
                        <span>
                          <UserRound size={13} aria-hidden /> Requested by <strong>{task.requestedByName || 'Guest'}</strong>
                        </span>
                        <span>
                          Project owner <strong>{task.projectOwnerName || 'Guest'}</strong>
                        </span>
                        <span>
                          <Clock size={13} aria-hidden /> {formatDateTime(task.createdAt)} ({relativeTime(task.createdAt)})
                        </span>
                        {task.finishedAt ? (
                          <span>
                            Finished <strong>{formatDateTime(task.finishedAt)}</strong>
                          </span>
                        ) : null}
                        <span>
                          Source <strong>{SOURCE_LABELS[task.source] || titleCase(task.source)}</strong>
                        </span>
                        <span>
                          Tokens <strong>{formatNumber(task.inputTokens)} in / {formatNumber(task.outputTokens)} out</strong> · {formatCost(task.costUsd)}
                        </span>
                      </div>
                      {task.error ? (
                        <div className="task-error" role="note">
                          <AlertTriangle size={14} aria-hidden />
                          <span>{task.error}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="task-side">
                    <div className="task-progress-wrap">
                      <div className="task-progress-head">
                        <span>{taskProgressText(task)}</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="task-progress-track" aria-hidden>
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="task-actions">
                      {active ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => void runAction(task, 'pause')}
                            disabled={busyAction !== null}
                          >
                            {busyAction === `pause:${task.id}` ? <Spinner size={12} /> : <Pause size={12} aria-hidden />} Pause
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => void runAction(task, 'stop')}
                            disabled={busyAction !== null}
                          >
                            {busyAction === `stop:${task.id}` ? <Spinner size={12} /> : <Square size={11} aria-hidden />} Stop
                          </button>
                        </>
                      ) : null}
                      {task.status === 'paused' ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => void runAction(task, 'resume')}
                            disabled={busyAction !== null}
                          >
                            {busyAction === `resume:${task.id}` ? <Spinner size={12} /> : <Play size={12} aria-hidden />} Resume
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => void runAction(task, 'stop')}
                            disabled={busyAction !== null}
                          >
                            {busyAction === `stop:${task.id}` ? <Spinner size={12} /> : <Square size={11} aria-hidden />} Stop
                          </button>
                        </>
                      ) : null}
                      {canRestart ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void runAction(task, 'restart')}
                          disabled={busyAction !== null}
                          title={task.type === 'auto_write' ? 'Start a fresh auto-write task for this project' : 'Re-run memory re-sync for stale chapters'}
                        >
                          {busyAction === `restart:${task.id}` ? <Spinner size={12} /> : <RotateCcw size={12} aria-hidden />}
                          {task.type === 'auto_write' ? 'Restart' : 'Retry'}
                        </button>
                      ) : null}
                      <button type="button" className="task-detail-btn" onClick={() => openDetail(task)}>
                        <Timer size={12} aria-hidden /> History &amp; log
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        title={detail?.projectTitle ? `${detail.projectTitle} — task history` : 'Task history'}
        subtitle={
          detail
            ? `${detail.type === 'auto_write' ? 'Auto-write' : 'Memory re-sync'} · ${formatDateTime(detail.createdAt)}`
            : 'Loading task details…'
        }
        size="lg"
        footer={
          detail ? (
            <>
              <Link href={`/projects/${detail.projectId}`} className="btn btn-secondary" onClick={closeDetail}>
                Open project <ArrowRight size={14} aria-hidden />
              </Link>
              <button type="button" className="btn btn-primary" onClick={closeDetail}>
                Close
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={closeDetail}>
              Close
            </button>
          )
        }
      >
        {detailLoading && !detail ? (
          <div className="tasks-loading">
            <Spinner size={17} /> Loading task log…
          </div>
        ) : detail ? (
          <>
            <div className="task-detail-grid">
              <div className="task-detail-item">
                <span>Status</span>
                <strong>
                  <StatusBadge status={detail.status} pulse={detail.status === 'running'} />{' '}
                  {detail.phase ? phaseLabel(detail.phase) : ''}
                </strong>
              </div>
              <div className="task-detail-item">
                <span>Progress</span>
                <strong>
                  {taskProgressText(detail)} · {Math.round(detail.progress)}%
                </strong>
              </div>
              <div className="task-detail-item">
                <span>Requested by</span>
                <strong>{detail.requestedByName || 'Guest'}</strong>
              </div>
              <div className="task-detail-item">
                <span>Project owner</span>
                <strong>{detail.projectOwnerName || 'Guest'}</strong>
              </div>
              <div className="task-detail-item">
                <span>Created</span>
                <strong>{formatDateTime(detail.createdAt)}</strong>
              </div>
              <div className="task-detail-item">
                <span>Last update / finish</span>
                <strong>
                  {detail.finishedAt ? formatDateTime(detail.finishedAt) : formatDateTime(detail.updatedAt)}
                </strong>
              </div>
              <div className="task-detail-item">
                <span>Source</span>
                <strong>{SOURCE_LABELS[detail.source] || titleCase(detail.source)}</strong>
              </div>
              <div className="task-detail-item">
                <span>Worker / heartbeat</span>
                <strong>
                  {detail.workerId || '—'}
                  {detail.heartbeatAt ? ` · ${relativeTime(detail.heartbeatAt)}` : ''}
                </strong>
              </div>
            </div>
            {detail.error ? (
              <div className="task-error" role="alert" style={{ marginBottom: 18 }}>
                <AlertTriangle size={14} aria-hidden />
                <span>{detail.error}</span>
              </div>
            ) : null}
            <h3 className="task-timeline-title">Event history</h3>
            {detail.events.length === 0 ? (
              <p className="muted" style={{ fontSize: '0.84rem' }}>
                No events were recorded for this older task.
              </p>
            ) : (
              <div className="task-timeline">
                {detail.events.map((event) => (
                  <div key={event.id} className={cn('task-event', `event-${event.type}`)}>
                    <div className="task-event-head">
                      <strong>{EVENT_TITLES[event.type] || titleCase(event.type)}</strong>
                      <time dateTime={event.createdAt} title={formatDateTime(event.createdAt)}>
                        {formatDateTime(event.createdAt)}
                      </time>
                    </div>
                    <p>{event.message}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="tasks-empty">
            <History size={26} aria-hidden />
            <p>Could not load the task history.</p>
          </div>
        )}
      </Modal>

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
