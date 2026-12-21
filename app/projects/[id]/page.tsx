'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Download,
  FileJson,
  FileText,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downloadExport,
  errorMessage,
  streamChapterWrite,
} from '@/lib/client/api';
import type {
  ChapterDetail,
  Character,
  Job,
  LoreEntry,
  PlotThread,
  ProjectOverview,
  SSEEvent,
} from '@/lib/types';
import { cn, formatCost, formatNumber, wordCount } from '@/lib/utils';
import { Modal } from '@/components/Modal';
import { PageLoader, Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import { Toaster, useToasts, type ToastTone } from '@/components/Toaster';
import { CenterEditor } from '@/components/workspace/CenterEditor';
import {
  CharacterEditModal,
  LoreModal,
  ThreadModal,
  type CharacterLivePatch,
  type LorePayload,
  type ThreadPayload,
} from '@/components/workspace/EntityModals';
import { LeftSidebar } from '@/components/workspace/LeftSidebar';
import { MemoryInspector } from '@/components/workspace/MemoryInspector';
import type { JobInfo, StreamState } from '@/components/workspace/types';

const EXPORT_GROUPS: Array<{
  label: string;
  items: Array<{ format: string; label: string; hint: string; icon: typeof FileText }>;
}> = [
  {
    label: 'Manuscript',
    items: [
      { format: 'docx', label: 'DOCX', hint: 'Title page, contents, formatted chapters', icon: FileText },
      { format: 'epub', label: 'EPUB', hint: 'E-reader edition with chapter navigation', icon: BookOpen },
      { format: 'pdf', label: 'PDF', hint: 'Typeset PDF with title page and contents', icon: FileText },
      { format: 'markdown', label: 'Markdown', hint: 'Clean plain-text manuscript', icon: FileText },
    ],
  },
  {
    label: 'Story Bible & Dossier',
    items: [
      { format: 'bible-pdf', label: 'Dossier PDF', hint: 'Story Bible, cast, arcs, threads, lore', icon: FileText },
      { format: 'bible-json', label: 'Dossier JSON', hint: 'Complete structured data export', icon: FileJson },
      { format: 'bible-docx', label: 'Dossier DOCX', hint: 'Editable Story Bible document', icon: FileText },
    ],
  },
];

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

export default function WorkspacePage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id;
  const router = useRouter();
  const { toasts, pushToast, dismiss } = useToasts();

  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [jobInfo, setJobInfo] = useState<JobInfo | null>(null);

  const [selectedChapter, setSelectedChapter] = useState(1);
  const [chapterDetail, setChapterDetail] = useState<ChapterDetail | null>(null);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [jumpRequest, setJumpRequest] = useState<{ from: number; to: number; nonce: number } | null>(null);
  const jumpNonceRef = useRef(0);

  const [saving, setSaving] = useState(false);
  const [streaming, setStreaming] = useState<StreamState | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [jobControlBusy, setJobControlBusy] = useState<string | null>(null);
  const [resyncBusy, setResyncBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);

  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);

  const [regenOpen, setRegenOpen] = useState(false);
  const [regenInstructions, setRegenInstructions] = useState('');
  const [pendingChapter, setPendingChapter] = useState<number | null>(null);
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'thread' | 'lore'; id: string; title: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);

  const [entityBusy, setEntityBusy] = useState(false);
  const [characterModal, setCharacterModal] = useState<{ open: boolean; character: Character | null }>({
    open: false,
    character: null,
  });
  const [threadModal, setThreadModal] = useState<{ open: boolean; thread: PlotThread | null }>({
    open: false,
    thread: null,
  });
  const [loreModal, setLoreModal] = useState<{ open: boolean; lore: LoreEntry | null }>({
    open: false,
    lore: null,
  });

  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);

  const selectedRef = useRef(1);
  const dirtyRef = useRef(false);
  const streamingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const prevActiveJobIdRef = useRef<string | null>(null);

  const project = overview?.project ?? null;
  const chapters = useMemo(() => overview?.chapters ?? [], [overview]);
  const nextChapter = useMemo(() => chapters.find((chapter) => chapter.status !== 'completed') ?? null, [chapters]);
  const allCompleted = chapters.length > 0 && chapters.every((chapter) => chapter.status === 'completed');
  const completedChapters = chapters.filter((chapter) => chapter.status === 'completed').length;
  const totalWords = chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
  const staleCount = chapters.filter((chapter) => chapter.status === 'completed' && chapter.memoryStale).length;
  const nextChapterNumber = nextChapter?.chapterNumber ?? null;
  const activeJob: Job | null = overview?.activeJob ?? jobInfo?.activeJob ?? null;
  const jobActive = Boolean(overview?.activeJob) || Boolean(jobInfo?.runnerActive);
  const editorDirty = Boolean(
    chapterDetail && (draftTitle !== chapterDetail.title || draftContent !== chapterDetail.content),
  );
  const canEdit = Boolean(overview && project && !jobActive && !streaming && !['draft', 'planned'].includes(project.status));

  selectedRef.current = selectedChapter;
  dirtyRef.current = editorDirty;
  streamingRef.current = Boolean(streaming);

  const applyChapter = useCallback((chapter: ChapterDetail) => {
    setChapterDetail(chapter);
    setDraftTitle(chapter.title);
    setDraftContent(chapter.content);
    setChapterError(null);
    setJumpRequest(null);
  }, []);

  const fetchChapterFor = useCallback(
    async (n: number, options: { force?: boolean; silent?: boolean } = {}): Promise<boolean> => {
      if (!projectId) return false;
      const { force = false, silent = false } = options;
      if (!silent) {
        setChapterLoading(true);
        setChapterError(null);
      }
      try {
        const data = await apiFetch<{ chapter: ChapterDetail }>(`/api/projects/${projectId}/chapters/${n}`);
        if (silent && selectedRef.current !== n) return false;
        if (!force && (dirtyRef.current || streamingRef.current)) return false;
        if (!force && selectedRef.current !== n) return false;
        applyChapter(data.chapter);
        return true;
      } catch (error) {
        if (!silent) {
          if (selectedRef.current === n) setChapterError(errorMessage(error));
        }
        return false;
      } finally {
        if (!silent) setChapterLoading(false);
      }
    },
    [projectId, applyChapter],
  );

  const refreshOverview = useCallback(async (): Promise<ProjectOverview> => {
    if (!projectId) throw new Error('Project not found.');
    const data = await apiFetch<ProjectOverview>(`/api/projects/${projectId}`);
    setOverview(data);
    return data;
  }, [projectId]);

  const fetchJobInfo = useCallback(async (): Promise<JobInfo | null> => {
    if (!projectId) return null;
    try {
      const info = await apiFetch<JobInfo>(`/api/projects/${projectId}/job`);
      setJobInfo(info);
      return info;
    } catch {
      return null;
    }
  }, [projectId]);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<ProjectOverview>(`/api/projects/${projectId}`);
      setOverview(data);
      if ((data.project.status === 'draft' || data.project.status === 'planned') && !data.activeJob) {
        router.replace(`/projects/${projectId}/blueprint`);
        return;
      }
      if (data.chapters.length === 0) {
        // Background planning is still running; keep polling until chapters appear.
        return;
      }
      const next = data.chapters.find((chapter) => chapter.status !== 'completed') ?? data.chapters[0];
      const chapterNumber = next?.chapterNumber ?? 1;
      selectedRef.current = chapterNumber;
      setSelectedChapter(chapterNumber);
      setChapterDetail(null);
      setDraftTitle('');
      setDraftContent('');
      await fetchChapterFor(chapterNumber, { force: true });
      if (data.activeJob) prevActiveJobIdRef.current = data.activeJob.id;
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [projectId, router, fetchChapterFor]);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll the background job, project overview, and the selected chapter while work is active.
  const pollJob = useCallback(async () => {
    if (!projectId) return;
    try {
      const info = await apiFetch<JobInfo>(`/api/projects/${projectId}/job`);
      setJobInfo(info);
      let fresh: ProjectOverview | null = null;
      try {
        fresh = await refreshOverview();
      } catch {
        fresh = null;
      }

      const previousActiveId = prevActiveJobIdRef.current;
      if (info.activeJob) {
        prevActiveJobIdRef.current = info.activeJob.id;
      } else if (!info.runnerActive && previousActiveId) {
        prevActiveJobIdRef.current = null;
        const finished = info.job;
        if (finished && finished.id === previousActiveId) {
          if (finished.status === 'completed') {
            pushToast(
              finished.type === 'auto_write'
                ? 'Auto-write finished. Every chapter is written.'
                : 'Story memory re-sync finished.',
              'success',
            );
          } else if (finished.status === 'failed') {
            pushToast(
              finished.error
                ? `Background job failed: ${finished.error}${finished.autoResume ? ' Retrying automatically.' : ''}`
                : 'The background job failed.',
              'error',
            );
          } else if (finished.type === 'resync' && finished.status === 'stopped') {
            pushToast('Memory re-sync stopped.', 'info');
          }
        }
      }

      if (fresh && !dirtyRef.current && !streamingRef.current) {
        await fetchChapterFor(selectedRef.current, { silent: true });
      }
    } catch {
      // Transient polling failures are ignored; the next tick retries.
    }
  }, [projectId, refreshOverview, fetchChapterFor, pushToast]);

  const latestJob: Job | null = jobInfo?.job ?? overview?.latestJob ?? null;
  // Keep polling while a failed autopilot job waits for its automatic retry.
  const willAutoRetry = Boolean(latestJob && latestJob.status === 'failed' && latestJob.autoResume);
  const hasActiveWork = Boolean(overview?.activeJob) || Boolean(jobInfo?.runnerActive) || willAutoRetry;
  useEffect(() => {
    if (!hasActiveWork) return;
    const interval = window.setInterval(() => {
      void pollJob();
    }, 1200);
    return () => window.clearInterval(interval);
  }, [hasActiveWork, overview?.activeJob?.id, overview?.activeJob?.status, pollJob]);

  useEffect(() => {
    if (!editorDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [editorDirty]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) setExportOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (!leftOpen && !rightOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leftOpen, rightOpen]);

  // -------------------------------------------------------------------------
  // Chapter navigation
  // -------------------------------------------------------------------------

  const openChapter = async (n: number) => {
    selectedRef.current = n;
    setSelectedChapter(n);
    setLeftOpen(false);
    setChapterDetail(null);
    setDraftTitle('');
    setDraftContent('');
    setChapterError(null);
    setStreamError(null);
    setJumpRequest(null);
    await fetchChapterFor(n, { force: true });
    setChapterLoading(false);
  };

  const selectChapter = (n: number) => {
    if (streaming) {
      pushToast('A chapter is being written. Cancel the stream before switching chapters.', 'info');
      return;
    }
    if (n === selectedChapter) {
      setLeftOpen(false);
      return;
    }
    if (editorDirty) {
      setPendingChapter(n);
      return;
    }
    void openChapter(n);
  };

  const confirmDiscardAndSwitch = async () => {
    const n = pendingChapter;
    setPendingChapter(null);
    if (n !== null) await openChapter(n);
  };

  // -------------------------------------------------------------------------
  // Saving, writing, and regenerating
  // -------------------------------------------------------------------------

  const saveChapter = async () => {
    if (!chapterDetail || !projectId || saving || jobActive || streaming || !editorDirty) return;
    if (!draftTitle.trim()) {
      pushToast('Give the chapter a title before saving.', 'warn');
      return;
    }
    setSaving(true);
    try {
      const data = await apiFetch<{ chapter: ChapterDetail; job: Job | null; warning: string | null }>(
        `/api/projects/${projectId}/chapters/${chapterDetail.chapterNumber}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ title: draftTitle.trim(), content: draftContent }),
        },
      );
      applyChapter(data.chapter);
      if (data.job) prevActiveJobIdRef.current = data.job.id;
      try {
        await refreshOverview();
      } catch {
        // The saved chapter is still shown from the PATCH response.
      }
      if (data.warning) pushToast(data.warning, 'warn');
      else if (data.job) pushToast('Chapter saved. Story memory is re-syncing from this chapter onward.', 'success');
      else pushToast('Chapter saved.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const runWrite = async (chapterNumber: number, mode: 'write' | 'regenerate', instructions?: string) => {
    if (!projectId || streaming || jobActive) return;
    setStreamError(null);
    setLeftOpen(false);

    const initialStream: StreamState = {
      chapterNumber,
      mode,
      stage: 'context',
      message: mode === 'regenerate' ? `Preparing to regenerate Chapter ${chapterNumber}…` : `Assembling memory for Chapter ${chapterNumber}…`,
      text: '',
      wordCount: 0,
      audit: null,
      memory: null,
      rewriteAttempts: 0,
    };

    if (mode === 'write') {
      selectedRef.current = chapterNumber;
      setSelectedChapter(chapterNumber);
      setChapterDetail(null);
      setDraftTitle('');
      setDraftContent('');
      setChapterError(null);
    }

    setStreaming(initialStream);
    streamingRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    let doneWarning: string | undefined;

    const cleanup = () => {
      streamingRef.current = false;
      abortRef.current = null;
      setStreaming(null);
    };

    if (mode === 'write') {
      const ok = await fetchChapterFor(chapterNumber, { force: true });
      if (!ok) {
        cleanup();
        pushToast(`Could not open Chapter ${chapterNumber}. Check the error in the editor and try again.`, 'error');
        return;
      }
    }

    const onEvent = (event: SSEEvent) => {
      if (event.type === 'status') {
        setStreaming((prev) =>
          prev && prev.chapterNumber === chapterNumber ? { ...prev, stage: event.stage, message: event.message } : prev,
        );
      } else if (event.type === 'token') {
        setStreaming((prev) => {
          if (!prev) return prev;
          const nextText = prev.text + event.text;
          return { ...prev, text: nextText, wordCount: wordCount(nextText) };
        });
      } else if (event.type === 'draft') {
        setStreaming((prev) =>
          prev ? { ...prev, text: event.content, wordCount: event.wordCount, message: 'Draft complete. Running the continuity audit…' } : prev,
        );
      } else if (event.type === 'audit') {
        setStreaming((prev) =>
          prev
            ? {
                ...prev,
                audit: event.report,
                message: event.report.passed ? 'Continuity audit passed.' : 'Audit flagged critical issues.',
              }
            : prev,
        );
      } else if (event.type === 'rewrite') {
        setStreaming((prev) =>
          prev
            ? {
                ...prev,
                text: event.content,
                wordCount: event.wordCount,
                rewriteAttempts: Math.max(prev.rewriteAttempts, event.attempts),
                stage: 'auditing',
                message: 'Targeted rewrite applied. Re-auditing…',
              }
            : prev,
        );
      } else if (event.type === 'memory') {
        setStreaming((prev) => (prev ? { ...prev, memory: event.diff, message: 'Memory extracted. Finalizing chapter…' } : prev));
      } else if (event.type === 'resync') {
        setStreaming((prev) =>
          prev
            ? { ...prev, stage: 'resync', message: `Re-syncing downstream memory · Chapter ${event.chapter} (${event.completed}/${event.total})` }
            : prev,
        );
      } else if (event.type === 'done') {
        doneWarning = event.warning;
      }
    };

    try {
      await streamChapterWrite(
        `/api/projects/${projectId}/chapters/${chapterNumber}/write`,
        { mode, ...(instructions ? { instructions } : {}) },
        onEvent,
        controller.signal,
      );
      cleanup();
      try {
        await refreshOverview();
      } catch {
        // The chapter detail below is still authoritative for the editor.
      }
      await fetchChapterFor(chapterNumber, { force: true });
      if (doneWarning) pushToast(doneWarning, 'warn');
      else if (mode === 'regenerate') {
        pushToast(`Chapter ${chapterNumber} regenerated. The earlier text is saved in History, and later memory is re-synced.`, 'success');
      } else {
        pushToast(`Chapter ${chapterNumber} is written. Story memory updated.`, 'success');
      }
    } catch (error) {
      cleanup();
      if (isAbortError(error)) {
        pushToast('Writing cancelled. Any partial draft is kept in the chapter history.', 'info');
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        try {
          await refreshOverview();
        } catch {
          // Ignore refresh errors after a cancel.
        }
        await fetchChapterFor(chapterNumber, { force: true });
      } else {
        const message = errorMessage(error);
        setStreamError(message);
        pushToast(message, 'error');
        try {
          await refreshOverview();
        } catch {
          // Ignore refresh errors after a failure.
        }
        await fetchChapterFor(chapterNumber, { force: true });
      }
    }
  };

  const handleWriteNext = () => {
    if (!overview || !nextChapter || jobActive || streaming) return;
    if (project && ['draft', 'planned'].includes(project.status)) {
      pushToast('Approve the blueprint before writing chapters.', 'warn');
      return;
    }
    if (editorDirty) {
      pushToast('Save or discard your edits before writing the next chapter.', 'warn');
      return;
    }
    void runWrite(nextChapter.chapterNumber, 'write');
  };

  const openRegenerate = () => {
    if (!chapterDetail || chapterDetail.status !== 'completed') return;
    if (streaming || jobActive) {
      pushToast('Wait for the active work to finish before regenerating.', 'info');
      return;
    }
    if (editorDirty) {
      pushToast('Save or discard your edits before regenerating this chapter.', 'warn');
      return;
    }
    setRegenInstructions('');
    setRegenOpen(true);
  };

  const submitRegenerate = () => {
    const n = chapterDetail?.chapterNumber ?? selectedChapter;
    const instructions = regenInstructions.trim() || undefined;
    setRegenOpen(false);
    void runWrite(n, 'regenerate', instructions);
  };

  const cancelStream = () => {
    abortRef.current?.abort();
  };

  // -------------------------------------------------------------------------
  // Background job controls
  // -------------------------------------------------------------------------

  const startAutoWrite = async () => {
    if (!overview || !project || !projectId || jobActive || streaming || jobControlBusy) return;
    const hasBlueprint = Boolean(overview.storyBible) && overview.chapters.length === project.targetChapters;
    if (hasBlueprint) {
      if (['draft', 'planned'].includes(project.status)) {
        pushToast('Approve the blueprint before starting auto-write.', 'warn');
        return;
      }
      if (!nextChapter) return;
      if (editorDirty) {
        pushToast('Save or discard your edits before starting auto-write.', 'warn');
        return;
      }
    }
    setJobControlBusy('start');
    try {
      const data = await apiFetch<{ job: Job; overview: ProjectOverview }>(`/api/projects/${projectId}/auto-write`, {
        method: 'POST',
        body: '{}',
      });
      prevActiveJobIdRef.current = data.job.id;
      setOverview(data.overview);
      setJobInfo((prev) => ({
        job: data.job,
        activeJob: data.job,
        usage: prev?.usage ?? data.overview.usage,
        runnerActive: true,
      }));
      if (hasBlueprint) {
        const target = data.job.currentChapter ?? nextChapter?.chapterNumber ?? 1;
        pushToast(`Auto-write started at Chapter ${target}.`, 'success');
        await openChapter(target);
      } else {
        pushToast('Background planning and writing started. You can close this tab.', 'success');
      }
    } catch (error) {
      pushToast(errorMessage(error), 'error');
      try {
        await refreshOverview();
      } catch {
        // Ignore.
      }
    } finally {
      setJobControlBusy(null);
    }
  };

  const controlActiveJob = async (action: 'pause' | 'resume' | 'stop') => {
    if (!projectId || jobControlBusy) return;
    setJobControlBusy(action);
    try {
      const data = await apiFetch<{ job: Job; activeJob: Job | null }>(`/api/projects/${projectId}/job`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (action === 'stop') {
        prevActiveJobIdRef.current = null;
        pushToast(
          data.job.type === 'auto_write'
            ? 'Auto-write stopped. Completed chapters are saved.'
            : 'Memory re-sync stopped.',
          'info',
        );
      } else if (action === 'pause') {
        pushToast('Pause requested. The current step will finish first.', 'info');
      } else {
        pushToast(data.job.type === 'auto_write' ? 'Auto-write resumed.' : 'Memory re-sync resumed.', 'success');
      }
      try {
        await refreshOverview();
      } catch {
        // Ignore.
      }
      await fetchJobInfo();
      if (!dirtyRef.current && !streamingRef.current) {
        await fetchChapterFor(selectedRef.current, { silent: true });
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        await fetchChapterFor(selectedRef.current, { silent: true });
      }
    } catch (error) {
      pushToast(errorMessage(error), 'error');
      try {
        await refreshOverview();
      } catch {
        // Ignore.
      }
    } finally {
      setJobControlBusy(null);
    }
  };

  const resyncMemory = async () => {
    if (!projectId || resyncBusy || jobActive) return;
    setResyncBusy(true);
    try {
      const data = await apiFetch<{ job: Job | null; message?: string }>(
        `/api/projects/${projectId}/chapters/${selectedRef.current}/resync`,
        { method: 'POST', body: '{}' },
      );
      if (data.job) {
        prevActiveJobIdRef.current = data.job.id;
        pushToast('Memory re-sync started. Later chapters will receive updated memory.', 'success');
        try {
          await refreshOverview();
        } catch {
          // Ignore.
        }
        await fetchJobInfo();
      } else {
        pushToast(data.message || 'Story memory is already in sync.', 'info');
        try {
          await refreshOverview();
        } catch {
          // Ignore.
        }
      }
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setResyncBusy(false);
    }
  };

  const restoreVersion = async (versionId: string): Promise<boolean> => {
    if (!projectId || !chapterDetail || jobActive || streaming || restoreBusy) return false;
    setRestoreBusy(true);
    try {
      const data = await apiFetch<{ chapter: ChapterDetail; job: Job | null; warning: string | null; unchanged?: boolean }>(
        `/api/projects/${projectId}/chapters/${chapterDetail.chapterNumber}/versions/${versionId}`,
        { method: 'POST', body: '{}' },
      );
      applyChapter(data.chapter);
      if (data.job) prevActiveJobIdRef.current = data.job.id;
      try {
        await refreshOverview();
      } catch {
        // Ignore.
      }
      if (data.warning) pushToast(data.warning, 'warn');
      else if (data.unchanged) pushToast('That version already matches the current text.', 'info');
      else
        pushToast(
          data.job
            ? 'Version restored. Story memory is re-syncing from this chapter onward.'
            : 'Version restored.',
          'success',
        );
      return true;
    } catch (error) {
      pushToast(errorMessage(error), 'error');
      return false;
    } finally {
      setRestoreBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Story entity editing
  // -------------------------------------------------------------------------

  const saveCharacterLive = async (patch: CharacterLivePatch) => {
    const character = characterModal.character;
    if (!character || !projectId) return;
    setEntityBusy(true);
    try {
      await apiFetch(`/api/projects/${projectId}/characters/${character.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshOverview();
      setCharacterModal({ open: false, character: null });
      pushToast(`Live state for ${character.name} saved.`, 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setEntityBusy(false);
    }
  };

  const saveThread = async (payload: ThreadPayload) => {
    if (!projectId) return;
    const existing = threadModal.thread;
    setEntityBusy(true);
    try {
      if (existing) {
        await apiFetch(`/api/projects/${projectId}/threads/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: payload.title,
            description: payload.description,
            targetResolutionChapter: payload.targetResolutionChapter,
            ...(payload.status ? { status: payload.status } : {}),
          }),
        });
      } else {
        await apiFetch(`/api/projects/${projectId}/threads`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await refreshOverview();
      setThreadModal({ open: false, thread: null });
      pushToast(existing ? 'Plot thread updated.' : 'Plot thread added.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setEntityBusy(false);
    }
  };

  const deleteThreadFromModal = async (thread: PlotThread) => {
    if (!projectId) return;
    setEntityBusy(true);
    try {
      await apiFetch(`/api/projects/${projectId}/threads/${thread.id}`, { method: 'DELETE' });
      await refreshOverview();
      setThreadModal({ open: false, thread: null });
      pushToast('Plot thread deleted.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setEntityBusy(false);
    }
  };

  const saveLore = async (payload: LorePayload) => {
    if (!projectId) return;
    const existing = loreModal.lore;
    setEntityBusy(true);
    try {
      if (existing) {
        await apiFetch(`/api/projects/${projectId}/lore/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/projects/${projectId}/lore`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await refreshOverview();
      setLoreModal({ open: false, lore: null });
      pushToast(existing ? 'Lore entry updated.' : 'Lore entry added.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setEntityBusy(false);
    }
  };

  const deleteLoreFromModal = async (lore: LoreEntry) => {
    if (!projectId) return;
    setEntityBusy(true);
    try {
      await apiFetch(`/api/projects/${projectId}/lore/${lore.id}`, { method: 'DELETE' });
      await refreshOverview();
      setLoreModal({ open: false, lore: null });
      pushToast('Lore entry deleted.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setEntityBusy(false);
    }
  };

  const confirmDeleteTarget = async () => {
    if (!deleteTarget || !projectId) return;
    setDeleteBusy(true);
    try {
      const path = deleteTarget.kind === 'thread' ? 'threads' : 'lore';
      await apiFetch(`/api/projects/${projectId}/${path}/${deleteTarget.id}`, { method: 'DELETE' });
      await refreshOverview();
      pushToast(deleteTarget.kind === 'thread' ? 'Plot thread deleted.' : 'Lore entry deleted.', 'success');
      setDeleteTarget(null);
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Export
  // -------------------------------------------------------------------------

  const handleExport = async (format: string, label: string) => {
    if (!projectId || exporting) return;
    setExportOpen(false);
    setExporting(format);
    try {
      const result = await downloadExport(projectId, format, `storyloom-${format}`);
      if (result.ok) pushToast(`${label} export downloaded.`, 'success');
      else pushToast(result.error, 'error');
    } finally {
      setExporting(null);
    }
  };

  // -------------------------------------------------------------------------
  // Author notes
  // -------------------------------------------------------------------------

  const openNotes = () => {
    if (!project) return;
    setNotesDraft(project.notes || '');
    setNotesOpen(true);
  };

  const saveNotes = async () => {
    if (!projectId || notesSaving) return;
    setNotesSaving(true);
    try {
      const fresh = await apiFetch<ProjectOverview>(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: notesDraft }),
      });
      setOverview(fresh);
      setNotesOpen(false);
      pushToast('Author notes saved. Every new chapter will follow them.', 'success');
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setNotesSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Gates
  // -------------------------------------------------------------------------

  if (loading) {
    return (
      <div className="workspace-gate">
        <PageLoader label="Opening your writing desk…" />
      </div>
    );
  }

  if (loadError || !overview || !project) {
    return (
      <div className="workspace-gate">
        <div className="gate-card">
          <div className="eyebrow">Workspace</div>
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
    );
  }

  if (project.status === 'draft' || project.status === 'planned') {
    return (
      <div className="workspace-gate">
        <PageLoader label="Opening the blueprint review…" />
      </div>
    );
  }

  // Background planning runs before any chapters exist. Show it as a live background task.
  if (chapters.length === 0) {
    const planningJob = activeJob;
    const lastJob = overview.latestJob;
    return (
      <div className="workspace-gate">
        <div className="gate-card">
          <div className="eyebrow">Background task · Stage 1</div>
          <h1 className="serif">Planning “{project.title}”.</h1>
          <p className="muted">
            The background worker is building the Story Bible, cast, plot threads, and {project.targetChapters} chapter
            beats. When planning ends, auto-write starts on its own. This runs on the server, so you can close this tab.
          </p>
          {planningJob ? (
            <>
              <div className="alert" role="status">
                {planningJob.status === 'paused' ? <Pause size={16} aria-hidden /> : <Spinner size={16} />}
                <span>
                  {planningJob.status === 'paused'
                    ? 'Planning is paused. Resume to continue.'
                    : 'Planning is running in the background. Chapters appear here as soon as the plan is ready.'}
                </span>
              </div>
              <div className="review-error-actions">
                {planningJob.status === 'paused' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void controlActiveJob('resume')}
                    disabled={jobControlBusy !== null}
                  >
                    {jobControlBusy === 'resume' ? <Spinner size={14} /> : <Play size={14} aria-hidden />} Resume planning
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void controlActiveJob('pause')}
                    disabled={jobControlBusy !== null}
                  >
                    {jobControlBusy === 'pause' ? <Spinner size={14} /> : <Pause size={14} aria-hidden />} Pause
                  </button>
                )}
                <Link href="/" className="btn btn-ghost">
                  <ArrowLeft size={15} aria-hidden /> Back to library
                </Link>
              </div>
            </>
          ) : lastJob?.status === 'failed' ? (
            <>
              <div className="alert alert-error" role="alert">
                <span>
                  {lastJob.error || 'Planning failed.'}
                  {lastJob.autoResume
                    ? ' The background worker will retry automatically in about 30 seconds.'
                    : ' Automatic retries are finished. Start planning again to continue.'}
                </span>
              </div>
              <div className="review-error-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void startAutoWrite()}
                  disabled={jobControlBusy === 'start'}
                >
                  {jobControlBusy === 'start' ? <Spinner size={14} /> : <Sparkles size={14} aria-hidden />} Start planning again
                </button>
                <Link href="/" className="btn btn-secondary">
                  <ArrowLeft size={15} aria-hidden /> Back to library
                </Link>
              </div>
            </>
          ) : (
            <div className="review-error-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startAutoWrite()}
                disabled={jobControlBusy === 'start'}
              >
                {jobControlBusy === 'start' ? <Spinner size={14} /> : <Sparkles size={14} aria-hidden />} Start planning and writing
              </button>
              <Link href="/" className="btn btn-secondary">
                <ArrowLeft size={15} aria-hidden /> Back to library
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  const progressPct = activeJob ? Math.min(100, Math.max(0, Math.round(activeJob.progress))) : 0;
  const autoWriteLabel = project.status === 'paused' && completedChapters > 0 ? 'Continue Auto-Write' : 'Auto-Write Entire Novel';

  return (
    <div className="workspace">
      <header className="ws-topbar">
        <div className="ws-topbar-left">
          <Link href="/" className="brand brand-light" aria-label="Storyloom home">
            <span className="brand-mark brand-mark-light">
              <PenLine size={17} aria-hidden />
            </span>
            <span className="brand-word">Storyloom</span>
          </Link>
          <span className="ws-divider" aria-hidden />
          <div className="ws-project">
            <strong title={project.title}>{project.title}</strong>
            <span>
              {project.genre}
              {project.subGenre ? ` · ${project.subGenre}` : ''}
              {project.tone ? ` · ${project.tone}` : ''}
              {` · Owner: ${project.ownerName || 'Guest'}`}
            </span>
          </div>
          <StatusBadge status={project.status} pulse={project.status === 'writing'} className="ws-project-status" />
        </div>

        <div className="ws-top-info">
          <span>
            <strong>{completedChapters}</strong> / {project.targetChapters} chapters
          </span>
          <span className="ws-top-dot" aria-hidden>·</span>
          <span>{formatNumber(totalWords)} words</span>
          <span className="ws-top-dot" aria-hidden>·</span>
          <span>{project.pov} · {project.tense}</span>
        </div>

        <div className="ws-top-actions">
          <button
            type="button"
            className="btn btn-outline-light btn-sm ws-top-link"
            onClick={openNotes}
            title="Author notes for future chapters"
          >
            <StickyNote size={15} aria-hidden /> <span className="ws-hide-sm">Notes{project.notes?.trim() ? ' ·' : ''}</span>
          </button>
          <Link href={`/projects/${project.id}/blueprint`} className="btn btn-outline-light btn-sm ws-top-link" title="Review the blueprint">
            <BookOpen size={15} aria-hidden /> <span className="ws-hide-sm">Blueprint</span>
          </Link>

          <div className="ws-dropdown" ref={exportRef}>
            <button
              type="button"
              className="btn btn-outline-light btn-sm"
              onClick={() => setExportOpen((open) => !open)}
              disabled={exporting !== null}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
            >
              {exporting ? <Spinner size={14} /> : <Download size={15} aria-hidden />}
              <span className="ws-hide-sm">{exporting ? 'Preparing…' : 'Export'}</span>
              <ChevronDown size={13} aria-hidden />
            </button>
            {exportOpen ? (
              <div className="ws-menu" role="menu">
                {EXPORT_GROUPS.map((group) => (
                  <div key={group.label} className="ws-menu-group">
                    <span className="ws-menu-label">{group.label}</span>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.format}
                          type="button"
                          role="menuitem"
                          className="ws-menu-item"
                          onClick={() => void handleExport(item.format, item.label)}
                        >
                          <Icon size={16} aria-hidden />
                          <span>
                            <strong>{item.label}</strong>
                            <small>{item.hint}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {allCompleted ? (
            <span className="ws-complete-badge">
              <CheckCircle2 size={15} aria-hidden /> Novel complete
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm ws-autowrite-btn"
              onClick={() => void startAutoWrite()}
              disabled={jobActive || Boolean(streaming) || jobControlBusy === 'start'}
              title={
                jobActive
                  ? 'A background job is already running.'
                  : 'Write every remaining chapter automatically'
              }
            >
              {jobControlBusy === 'start' ? <Spinner size={14} /> : <Sparkles size={15} aria-hidden />}
              <span className="ws-autowrite-label">{autoWriteLabel}</span>
            </button>
          )}
        </div>
      </header>

      {activeJob ? (
        <div className={cn('job-bar', activeJob.status === 'paused' && 'job-bar-paused')} role="status" aria-live="polite">
          <div className="job-bar-main">
            <span className="job-bar-icon">
              {activeJob.status === 'paused' ? <Pause size={15} aria-hidden /> : <Spinner size={15} />}
            </span>
            <div className="job-bar-text">
              <div className="job-bar-title-row">
                <strong>{activeJob.type === 'auto_write' ? 'Auto-Write Entire Novel' : 'Re-syncing story memory'}</strong>
                <StatusBadge status={activeJob.status} pulse={activeJob.status === 'running'} />
                <span className="job-bar-owner">Requested by {activeJob.requestedByName || 'Guest'}</span>
              </div>
              <span className="job-bar-sub">
                {activeJob.type === 'auto_write'
                  ? activeJob.status === 'paused'
                    ? 'Paused. The current step finishes first; Resume continues from the next step.'
                    : `Chapter ${activeJob.currentChapter ?? '—'}${activeJob.totalChapters ? ` of ${activeJob.totalChapters}` : ''} · Stage 2 → 3 → 4 · runs in the background`
                  : activeJob.status === 'paused'
                    ? `Paused at Chapter ${activeJob.currentChapter ?? '—'}. Resume to keep re-extracting memory.`
                    : `At Chapter ${activeJob.currentChapter ?? '—'} · re-extracting summaries, character states, lore, and threads`}
              </span>
            </div>
          </div>

          <div className="job-bar-progress">
            <div className="job-progress-track">
              <span style={{ width: `${progressPct}%` }} />
            </div>
            <span className="job-progress-pct">{progressPct}%</span>
          </div>

          <div className="job-bar-stats">
            <span>
              <strong>{formatNumber(activeJob.inputTokens)}</strong> in / <strong>{formatNumber(activeJob.outputTokens)}</strong> out tokens
            </span>
            <span className="job-bar-cost">{formatCost(activeJob.costUsd)}</span>
          </div>

          <div className="job-bar-controls">
            {activeJob.status === 'paused' ? (
              <button
                type="button"
                className="btn btn-sm btn-bar btn-bar-primary"
                onClick={() => void controlActiveJob('resume')}
                disabled={jobControlBusy !== null}
              >
                {jobControlBusy === 'resume' ? <Spinner size={13} /> : <Play size={13} aria-hidden />} Resume
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-bar"
                onClick={() => void controlActiveJob('pause')}
                disabled={jobControlBusy !== null}
              >
                {jobControlBusy === 'pause' ? <Spinner size={13} /> : <Pause size={13} aria-hidden />} Pause
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-bar btn-bar-stop"
              onClick={() => setStopConfirmOpen(true)}
              disabled={jobControlBusy !== null}
            >
              {jobControlBusy === 'stop' ? <Spinner size={13} /> : <Square size={12} aria-hidden />} Stop
            </button>
          </div>
        </div>
      ) : null}

      {!activeJob && latestJob && latestJob.status === 'failed' ? (
        <div className="job-bar job-bar-failed" role="alert">
          <div className="job-bar-main">
            <span className="job-bar-icon">
              <AlertTriangle size={15} aria-hidden />
            </span>
            <div className="job-bar-text">
              <div className="job-bar-title-row">
                <strong>Last background run failed</strong>
                <StatusBadge status="failed" />
                <span className="job-bar-owner">
                  {latestJob.type === 'auto_write' ? 'Auto-Write Entire Novel' : 'Memory re-sync'}
                </span>
              </div>
              <span className="job-bar-sub">
                {latestJob.error || 'Open Tasks for the full event log.'}
                {willAutoRetry ? ' · An automatic retry is queued.' : ''}
              </span>
            </div>
          </div>
          <div className="job-bar-controls">
            <Link href="/tasks" className="btn btn-sm btn-bar">
              Open Tasks
            </Link>
          </div>
        </div>
      ) : null}

      <div className="ws-body">
        {leftOpen || rightOpen ? (
          <div
            className="drawer-backdrop"
            onClick={() => {
              setLeftOpen(false);
              setRightOpen(false);
            }}
          />
        ) : null}

        <aside className={cn('pane-left', leftOpen && 'drawer-open')} aria-label="Chapters and story tools">
          <div className="drawer-mobile-head mobile-only">
            <span>Story tools</span>
            <button type="button" className="icon-btn icon-btn-light" onClick={() => setLeftOpen(false)} aria-label="Close story tools">
              <X size={18} aria-hidden />
            </button>
          </div>
          <LeftSidebar
            projectId={project.id}
            overview={overview}
            selectedChapter={selectedChapter}
            nextChapter={nextChapter}
            allCompleted={allCompleted}
            jobActive={jobActive}
            streamingChapter={streaming?.chapterNumber ?? null}
            canEdit={canEdit}
            onSelectChapter={selectChapter}
            onWriteNext={handleWriteNext}
            onEditCharacter={(character) => setCharacterModal({ open: true, character })}
            onAddThread={() => setThreadModal({ open: true, thread: null })}
            onEditThread={(thread) => setThreadModal({ open: true, thread })}
            onAskDeleteThread={(thread) => setDeleteTarget({ kind: 'thread', id: thread.id, title: thread.title })}
            onAddLore={() => setLoreModal({ open: true, lore: null })}
            onEditLore={(lore) => setLoreModal({ open: true, lore })}
            onAskDeleteLore={(lore) => setDeleteTarget({ kind: 'lore', id: lore.id, title: lore.title })}
            onRefreshOverview={refreshOverview}
            pushToast={pushToast}
          />
        </aside>

        <main className="pane-center" aria-label="Chapter editor">
          <CenterEditor
            project={project}
            projectId={project.id}
            chapterNumber={selectedChapter}
            chapter={chapterDetail}
            chapterLoading={chapterLoading}
            chapterError={chapterError}
            onRetryChapter={() => void fetchChapterFor(selectedChapter, { force: true })}
            draftTitle={draftTitle}
            draftContent={draftContent}
            onTitleChange={setDraftTitle}
            onContentChange={setDraftContent}
            onSave={() => void saveChapter()}
            saving={saving}
            jobActive={jobActive}
            streaming={streaming}
            onCancelStream={cancelStream}
            streamError={streamError}
            onDismissStreamError={() => setStreamError(null)}
            onOpenRegenerate={openRegenerate}
            onResync={() => void resyncMemory()}
            resyncBusy={resyncBusy}
            staleCount={staleCount}
            onOpenLeft={() => setLeftOpen(true)}
            onOpenRight={() => setRightOpen(true)}
            onSelectChapter={selectChapter}
            onWriteNext={handleWriteNext}
            nextChapterNumber={nextChapterNumber}
            activeJob={activeJob}
            jumpRequest={jumpRequest}
            pushToast={pushToast}
          />
        </main>

        <aside className={cn('pane-right', rightOpen && 'drawer-open')} aria-label="Memory inspector">
          <div className="drawer-mobile-head mobile-only">
            <span>Memory inspector</span>
            <button type="button" className="icon-btn icon-btn-light" onClick={() => setRightOpen(false)} aria-label="Close memory inspector">
              <X size={18} aria-hidden />
            </button>
          </div>
          <MemoryInspector
            projectId={project.id}
            chapterNumber={selectedChapter}
            chapter={chapterDetail}
            overview={overview}
            jobActive={jobActive}
            streaming={streaming}
            draftContent={draftContent}
            onShowInEditor={(range) => {
              jumpNonceRef.current += 1;
              setJumpRequest({ ...range, nonce: jumpNonceRef.current });
              setRightOpen(false);
            }}
            onRestoreVersion={restoreVersion}
            restoreBusy={restoreBusy}
          />
        </aside>
      </div>

      {/* Discard unsaved edits on chapter switch */}
      <Modal
        open={pendingChapter !== null}
        onClose={() => setPendingChapter(null)}
        title="Discard unsaved edits?"
        subtitle={`Chapter ${selectedChapter} · ${chapterDetail?.title ?? ''}`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPendingChapter(null)}>
              Keep editing
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmDiscardAndSwitch()}>
              Discard &amp; switch
            </button>
          </>
        }
      >
        <p className="modal-copy">
          Your changes to Chapter {selectedChapter} have not been saved. Switching to Chapter {pendingChapter} will discard
          them.
        </p>
      </Modal>

      {/* Regenerate chapter */}
      <Modal
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title={`Regenerate Chapter ${chapterDetail?.chapterNumber ?? selectedChapter}?`}
        subtitle={chapterDetail?.title}
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRegenOpen(false)}>
              Keep current chapter
            </button>
            <button type="button" className="btn btn-primary" onClick={submitRegenerate}>
              <RotateCcw size={15} aria-hidden /> Regenerate chapter
            </button>
          </>
        }
      >
        <div className="modal-copy-stack">
          <p className="modal-copy">
            Stage 2 writes a fresh draft with the latest story memory, Stage 3 audits it (and auto-fixes critical issues), and
            Stage 4 commits new memory. Story memory for every later chapter is then re-extracted and replayed from this chapter
            onward, so summaries, character states, lore, and plot threads stay consistent.
          </p>
          <ul className="modal-list">
            <li>The current text is archived in History first, so you can restore it.</li>
            <li>Later chapters keep their prose; only their memory is rebuilt.</li>
            <li>Your audit report, memory diff, and version list update when the run finishes.</li>
          </ul>
          <div className="field">
            <label className="label" htmlFor="regen-instructions">
              Optional direction for this draft
            </label>
            <textarea
              id="regen-instructions"
              className="textarea"
              rows={3}
              value={regenInstructions}
              onChange={(event) => setRegenInstructions(event.target.value)}
              placeholder="e.g. Make the confrontation colder. End on the letter in Mira’s coat, and keep Lucian off the page."
              maxLength={2000}
              disabled={streaming !== null}
            />
            <p className="hint">Passed to the writer as extra guidance alongside the Story Bible, memory, and beat sheet.</p>
          </div>
        </div>
      </Modal>

      {/* Stop background job */}
      <Modal
        open={stopConfirmOpen}
        onClose={() => setStopConfirmOpen(false)}
        title={activeJob?.type === 'resync' ? 'Stop memory re-sync?' : 'Stop auto-write?'}
        subtitle={
          activeJob?.type === 'resync'
            ? 'Chapters already re-synced keep their new memory.'
            : 'Completed chapters are saved. The chapter in progress is discarded.'
        }
        size="sm"
        busy={jobControlBusy === 'stop'}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStopConfirmOpen(false)}
              disabled={jobControlBusy === 'stop'}
            >
              Keep going
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={jobControlBusy === 'stop'}
              onClick={() => {
                setStopConfirmOpen(false);
                void controlActiveJob('stop');
              }}
            >
              {jobControlBusy === 'stop' ? <Spinner size={15} /> : <Square size={13} aria-hidden />} Stop job
            </button>
          </>
        }
      >
        <p className="modal-copy">
          {activeJob?.type === 'resync'
            ? 'The current re-sync pass is aborted. Chapters after the stop point stay marked stale so you can re-sync them later.'
            : 'The in-flight model request is aborted immediately. Every chapter that already completed stays saved with its memory committed. You can continue later with Continue Auto-Write.'}
        </p>
      </Modal>

      {/* Delete thread / lore from the list */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => (!deleteBusy ? setDeleteTarget(null) : undefined)}
        title={deleteTarget?.kind === 'thread' ? 'Delete plot thread?' : 'Delete lore entry?'}
        subtitle={deleteTarget?.title}
        size="sm"
        busy={deleteBusy}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmDeleteTarget()} disabled={deleteBusy}>
              {deleteBusy ? <Spinner size={15} /> : <Trash2 size={15} aria-hidden />} Delete
            </button>
          </>
        }
      >
        <p className="modal-copy">
          {deleteTarget?.kind === 'thread'
            ? 'This removes the thread from the tracker and from the open-threads context sent to future chapters. Existing prose and chapter beats are unchanged.'
            : 'This removes the entry from your lore wiki, so future chapter prompts will no longer include it. Existing prose is unchanged.'}
        </p>
      </Modal>

      {/* Author notes */}
      <Modal
        open={notesOpen}
        onClose={() => (!notesSaving ? setNotesOpen(false) : undefined)}
        title="Author notes"
        subtitle={`${project.title} · included in every new chapter prompt`}
        size="md"
        busy={notesSaving}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setNotesOpen(false)} disabled={notesSaving}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void saveNotes()} disabled={notesSaving}>
              {notesSaving ? <Spinner size={15} /> : <StickyNote size={15} aria-hidden />} Save notes
            </button>
          </>
        }
      >
        <div className="modal-copy-stack">
          <p className="modal-copy">
            Write anything the writer must remember: names, rules, plot decisions, tone, scenes to include, or things to
            avoid. Notes are saved with the project and included in every chapter and blueprint regeneration.
          </p>
          <div className="field">
            <label className="label" htmlFor="author-notes">
              Notes
            </label>
            <textarea
              id="author-notes"
              className="textarea"
              rows={8}
              maxLength={20000}
              value={notesDraft}
              onChange={(event) => setNotesDraft(event.target.value)}
              placeholder="e.g. Mira never learns the truth until Chapter 18. Keep the lighthouse keeper's voice dry and practical. The river city smells of tar and wet wool."
              disabled={notesSaving}
            />
            <p className="hint">
              {notesDraft.length} / 20,000. You can edit notes while auto-write is running. Changes apply to chapters written
              after you save.
            </p>
          </div>
        </div>
      </Modal>

      <CharacterEditModal
        open={characterModal.open}
        character={characterModal.character}
        busy={entityBusy}
        onClose={() => setCharacterModal({ open: false, character: null })}
        onSave={(patch) => void saveCharacterLive(patch)}
      />

      <ThreadModal
        open={threadModal.open}
        thread={threadModal.thread}
        targetChapters={project.targetChapters}
        defaultIntro={Math.min(project.targetChapters, Math.max(1, completedChapters + 1))}
        busy={entityBusy}
        onClose={() => setThreadModal({ open: false, thread: null })}
        onSave={(payload) => void saveThread(payload)}
        onDelete={(thread) => void deleteThreadFromModal(thread)}
      />

      <LoreModal
        open={loreModal.open}
        lore={loreModal.lore}
        targetChapters={project.targetChapters}
        defaultChapter={null}
        busy={entityBusy}
        onClose={() => setLoreModal({ open: false, lore: null })}
        onSave={(payload) => void saveLore(payload)}
        onDelete={(lore) => void deleteLoreFromModal(lore)}
      />

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
