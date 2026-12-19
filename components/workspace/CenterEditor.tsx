'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Bold,
  BookOpen,
  ChevronDown,
  Eye,
  Heading2,
  Italic,
  Maximize2,
  MessageSquare,
  Palette,
  PanelLeft,
  PanelRight,
  PenLine,
  Quote,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { ToastTone } from '@/components/Toaster';
import type { ChapterDetail, InlineAction, Job, Project } from '@/lib/types';
import { cn, formatNumber, relativeTime, wordCount } from '@/lib/utils';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import { ManuscriptEditor, type ManuscriptEditorHandle } from './ManuscriptEditor';
import type { StreamState } from './types';

const INLINE_ACTIONS: Array<{ id: InlineAction; label: string; icon: typeof Sparkles; title: string }> = [
  { id: 'rewrite', label: 'Rewrite', icon: Sparkles, title: 'Rewrite the selected passage with sharper prose' },
  { id: 'expand', label: 'Expand Scene', icon: Maximize2, title: 'Expand the selection with sensory detail and action' },
  { id: 'deepen-dialogue', label: 'Deepen Dialogue', icon: MessageSquare, title: 'Add subtext and distinct voices to the selected dialogue' },
  { id: 'fix-pacing', label: 'Fix Pacing', icon: Timer, title: 'Tighten or stretch the rhythm of the selected passage' },
  { id: 'change-tone', label: 'Change Tone', icon: Palette, title: 'Shift the mood of the selected passage' },
];

const TONE_PRESETS = ['more suspenseful', 'darker', 'warmer', 'funnier', 'more literary', 'more urgent'];

const ISSUE_LABEL: Record<string, string> = {
  plot_hole: 'Plot hole',
  character_knowledge: 'Character knowledge',
  timeline: 'Timeline',
  world_rule: 'World rule',
  tone: 'Tone',
};

export function CenterEditor({
  project,
  projectId,
  chapterNumber,
  chapter,
  chapterLoading,
  chapterError,
  onRetryChapter,
  draftTitle,
  draftContent,
  onTitleChange,
  onContentChange,
  onSave,
  saving,
  jobActive,
  streaming,
  onCancelStream,
  streamError,
  onDismissStreamError,
  onOpenRegenerate,
  onResync,
  resyncBusy,
  staleCount,
  onOpenLeft,
  onOpenRight,
  onSelectChapter,
  onWriteNext,
  nextChapterNumber,
  activeJob,
  jumpRequest,
  pushToast,
}: {
  project: Project;
  projectId: string;
  chapterNumber: number;
  chapter: ChapterDetail | null;
  chapterLoading: boolean;
  chapterError: string | null;
  onRetryChapter: () => void;
  draftTitle: string;
  draftContent: string;
  onTitleChange: (value: string) => void;
  onContentChange: (value: string) => void;
  onSave: () => void;
  saving: boolean;
  jobActive: boolean;
  streaming: StreamState | null;
  onCancelStream: () => void;
  streamError: string | null;
  onDismissStreamError: () => void;
  onOpenRegenerate: () => void;
  onResync: () => void;
  resyncBusy: boolean;
  staleCount: number;
  onOpenLeft: () => void;
  onOpenRight: () => void;
  onSelectChapter: (chapterNumber: number) => void;
  onWriteNext: () => void;
  nextChapterNumber: number | null;
  activeJob: Job | null;
  jumpRequest: { from: number; to: number; nonce: number } | null;
  pushToast: (message: string, tone?: ToastTone) => void;
}) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [inlineBusy, setInlineBusy] = useState<InlineAction | null>(null);
  const [toneOpen, setToneOpen] = useState(false);
  const [toneText, setToneText] = useState('more suspenseful');
  const editorRef = useRef<ManuscriptEditorHandle | null>(null);
  const appliedJumpRef = useRef(0);

  useEffect(() => {
    setSelection(null);
    setToneOpen(false);
    setInlineBusy(null);
    setMode('write');
  }, [chapterNumber]);

  const streamingHere = Boolean(streaming && streaming.chapterNumber === chapterNumber);
  const streamingElsewhere = Boolean(streaming && streaming.chapterNumber !== chapterNumber);
  const readOnly = jobActive || Boolean(streaming);
  const dirty = Boolean(chapter && (draftContent !== chapter.content || draftTitle !== chapter.title));
  const words = wordCount(draftContent);
  const targetWords = project.wordsPerChapter || 3000;
  const targetPct = Math.min(100, Math.round((words / targetWords) * 100));
  const editorDisabled = readOnly || saving || inlineBusy !== null;

  const safeSelection = useMemo(() => {
    if (!selection) return null;
    const start = Math.max(0, Math.min(selection.start, draftContent.length));
    const end = Math.max(0, Math.min(selection.end, draftContent.length));
    return end > start ? { start, end } : null;
  }, [selection, draftContent]);

  const selectedText = safeSelection ? draftContent.slice(safeSelection.start, safeSelection.end) : '';
  const selectedWords = selectedText ? wordCount(selectedText) : 0;

  const surround = (before: string, after: string, placeholder: string) => {
    if (editorDisabled) return;
    editorRef.current?.formatSelection(before, after, placeholder);
  };

  const insertSceneBreak = () => {
    if (editorDisabled) return;
    editorRef.current?.insertSceneBreak();
  };

  // Jump from the Review tab to a flagged passage in the editor.
  useEffect(() => {
    if (!jumpRequest || jumpRequest.nonce === appliedJumpRef.current) return;
    if (mode !== 'write') {
      setMode('write');
      return;
    }
    appliedJumpRef.current = jumpRequest.nonce;
    const frame = requestAnimationFrame(() => {
      editorRef.current?.revealRange(jumpRequest.from, jumpRequest.to);
    });
    return () => cancelAnimationFrame(frame);
  }, [jumpRequest, mode, chapterNumber]);
  const runInline = async (action: InlineAction) => {
    if (editorDisabled) return;
    if (!safeSelection || !selectedText.trim()) {
      pushToast('Select a passage in the chapter first, then choose an inline tool.', 'info');
      return;
    }
    if (action === 'change-tone' && !toneText.trim()) {
      pushToast('Describe the tone you want, for example “darker” or “more suspenseful”.', 'info');
      return;
    }
    if (mode !== 'write') setMode('write');

    const { start, end } = safeSelection;
    const baseContent = draftContent;
    setInlineBusy(action);
    try {
      const data = await apiFetch<{ replacement: string }>(
        `/api/projects/${projectId}/chapters/${chapterNumber}/inline-edit`,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            selectedText,
            before: baseContent.slice(Math.max(0, start - 1500), start),
            after: baseContent.slice(end, end + 1500),
            ...(action === 'change-tone' ? { tone: toneText.trim() } : {}),
          }),
        },
      );
      const replacement = data.replacement || '';
      setToneOpen(false);
      pushToast('Passage updated in the editor. Review it, then save the chapter.', 'success');
      if (editorRef.current) {
        editorRef.current.replaceRange(start, end, replacement);
      } else {
        onContentChange(baseContent.slice(0, start) + replacement + baseContent.slice(end));
      }
    } catch (error) {
      pushToast(errorMessage(error), 'error');
    } finally {
      setInlineBusy(null);
    }
  };

  const switchMode = (nextMode: 'write' | 'preview') => {
    if (nextMode === 'preview' && streamingHere) return;
    setMode(nextMode);
    if (nextMode === 'preview') setToneOpen(false);
  };

  const beatSheet = chapter?.beatSheet ?? null;

  return (
    <div className="pane-center-inner">
      {chapterLoading && !chapter ? (
        <div className="center-loading" role="status">
          <Spinner size={20} />
          <span>Loading Chapter {chapterNumber}…</span>
        </div>
      ) : chapterError && !chapter ? (
        <div className="center-error">
          <div className="alert alert-error">
            <span>{chapterError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetryChapter}>
              Try again
            </button>
          </div>
        </div>
      ) : chapter ? (
        <>
          <div className="center-head">
            <div className="center-head-main">
              <div className="mobile-only center-mobile-btns">
                <button type="button" className="icon-btn" onClick={onOpenLeft} aria-label="Open chapters and story tools">
                  <PanelLeft size={18} aria-hidden />
                </button>
                <button type="button" className="icon-btn" onClick={onOpenRight} aria-label="Open memory inspector">
                  <PanelRight size={18} aria-hidden />
                </button>
              </div>
              <div className="center-head-text">
                <div className="center-eyebrow-row">
                  <span className="eyebrow">
                    Chapter {chapter.chapterNumber} of {project.targetChapters}
                  </span>
                  <StatusBadge status={chapter.status} pulse={chapter.status === 'writing' || chapter.status === 'auditing'} />
                  {chapter.memoryStale ? (
                    <span className="stale-flag">
                      <AlertTriangle size={12} aria-hidden /> memory stale
                    </span>
                  ) : null}
                </div>
                <input
                  className="chapter-title-input"
                  value={draftTitle}
                  onChange={(event) => onTitleChange(event.target.value)}
                  placeholder={`Chapter ${chapter.chapterNumber} title`}
                  aria-label="Chapter title"
                  disabled={readOnly || saving}
                  maxLength={200}
                />
                <div className="center-meta-row">
                  <span>
                    POV <strong>{chapter.povCharacterName || beatSheet?.pov_character || 'Not set'}</strong>
                  </span>
                  <span className="center-meta-dot" aria-hidden>·</span>
                  <span>
                    <strong>{beatSheet?.timeline_marker || chapter.timelineMarker || 'Timeline not set'}</strong>
                  </span>
                  {beatSheet?.character_arc_progression ? (
                    <>
                      <span className="center-meta-dot" aria-hidden>·</span>
                      <span className="center-meta-arc">{beatSheet.character_arc_progression}</span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="center-head-actions">
              {chapter.status === 'completed' ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenRegenerate}
                  disabled={readOnly || saving || inlineBusy !== null || dirty}
                  title={dirty ? 'Save or discard your edits before regenerating this chapter' : 'Regenerate this chapter and re-sync downstream memory'}
                >
                  <RotateCcw size={14} aria-hidden /> Regenerate
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-dark btn-sm save-chapter-btn"
                onClick={onSave}
                disabled={!dirty || readOnly || saving || inlineBusy !== null}
              >
                {saving ? <Spinner size={14} /> : <Save size={14} aria-hidden />}
                {saving ? 'Saving…' : 'Save chapter'}
              </button>
            </div>
          </div>

          <div className="center-notices">
            {streamError ? (
              <div className="alert alert-error alert-compact editor-alert" role="alert">
                <span>{streamError}</span>
                <button type="button" className="icon-btn icon-btn-sm" onClick={onDismissStreamError} aria-label="Dismiss error">
                  <X size={14} aria-hidden />
                </button>
              </div>
            ) : null}

            {chapterError && chapter ? (
              <div className="alert alert-error alert-compact editor-alert">
                <span>{chapterError}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onRetryChapter}>
                  Refresh chapter
                </button>
              </div>
            ) : null}

            {staleCount > 0 && !jobActive ? (
              <div className="editor-banner editor-banner-warn">
                <AlertTriangle size={16} aria-hidden />
                <div className="editor-banner-text">
                  <strong>Story memory needs a re-sync.</strong>
                  <span>
                    {staleCount} completed {staleCount === 1 ? 'chapter is' : 'chapters are'} marked stale after edits. Re-sync
                    re-extracts memory from the earliest stale chapter onward.
                  </span>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onResync} disabled={resyncBusy}>
                  {resyncBusy ? <Spinner size={14} /> : <RefreshCw size={14} aria-hidden />} Re-sync memory
                </button>
              </div>
            ) : null}

            {activeJob && activeJob.currentChapter && activeJob.currentChapter !== chapterNumber && !streaming ? (
              <div className="editor-banner editor-banner-follow">
                {activeJob.status === 'paused' ? <BookOpen size={16} aria-hidden /> : <Spinner size={15} />}
                <div className="editor-banner-text">
                  <strong>
                    {activeJob.type === 'resync'
                      ? `Memory re-sync is at Chapter ${activeJob.currentChapter}`
                      : activeJob.status === 'paused'
                        ? `Auto-write is paused at Chapter ${activeJob.currentChapter}`
                        : `Auto-write is on Chapter ${activeJob.currentChapter}`}
                  </strong>
                  <span>You are viewing Chapter {chapterNumber}.</span>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSelectChapter(activeJob.currentChapter!)}>
                  View Chapter {activeJob.currentChapter}
                </button>
              </div>
            ) : null}
          </div>

          <div className="editor-scroll">
            {beatSheet ? (
              <details key={`brief-${chapter.chapterNumber}`} className="brief-box" open={!chapter.content.trim() && !streamingHere ? true : undefined}>
                <summary>
                  <span className="brief-summary-left">
                    <BookOpen size={15} aria-hidden />
                    <strong>Chapter brief</strong>
                    <span className="brief-summary-meta">
                      {beatSheet.beats.length} scenes · {beatSheet.pov_character || 'POV not set'} · {beatSheet.timeline_marker || 'no timeline marker'}
                    </span>
                  </span>
                  <ChevronDown size={15} className="brief-chevron" aria-hidden />
                </summary>
                <div className="brief-body">
                  {beatSheet.character_arc_progression ? (
                    <div className="brief-arc">
                      <span className="eyebrow">Arc progression</span>
                      <p>{beatSheet.character_arc_progression}</p>
                    </div>
                  ) : null}
                  <div className="brief-beats">
                    {beatSheet.beats.map((scene, index) => (
                      <div key={index} className="brief-beat">
                        <span className="brief-beat-num">Scene {index + 1}</span>
                        <dl>
                          <div>
                            <dt>Goal</dt>
                            <dd>{scene.goal}</dd>
                          </div>
                          <div>
                            <dt>Conflict</dt>
                            <dd>{scene.conflict}</dd>
                          </div>
                          <div>
                            <dt>Outcome</dt>
                            <dd>{scene.outcome}</dd>
                          </div>
                        </dl>
                      </div>
                    ))}
                  </div>
                  {beatSheet.plot_threads_advanced.length > 0 || beatSheet.plot_threads_resolved.length > 0 ? (
                    <div className="brief-threads">
                      {beatSheet.plot_threads_advanced.length > 0 ? (
                        <div>
                          <span className="eyebrow">Threads advanced</span>
                          <div className="chip-wrap chip-wrap-sm">
                            {beatSheet.plot_threads_advanced.map((title) => (
                              <span key={title} className="choice-chip choice-chip-sm selected">
                                {title}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {beatSheet.plot_threads_resolved.length > 0 ? (
                        <div>
                          <span className="eyebrow">Threads resolved</span>
                          <div className="chip-wrap chip-wrap-sm">
                            {beatSheet.plot_threads_resolved.map((title) => (
                              <span key={title} className="choice-chip choice-chip-sm selected choice-chip-green">
                                {title}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="brief-hook">
                    <span className="eyebrow">Ending hook</span>
                    <p>{beatSheet.ending_hook}</p>
                  </div>
                </div>
              </details>
            ) : null}

            {streamingHere && streaming ? (
              <div className="stream-view" aria-live="polite">
                <div className="stream-bar">
                  <div className="stream-bar-left">
                    <span className="stream-spinner">
                      <Spinner size={16} />
                    </span>
                    <div>
                      <strong>
                        {streaming.mode === 'regenerate' ? `Regenerating Chapter ${streaming.chapterNumber}` : `Writing Chapter ${streaming.chapterNumber}`}
                      </strong>
                      <span>{streaming.message || 'Drafting prose…'}</span>
                    </div>
                  </div>
                  <div className="stream-bar-right">
                    <span className="stream-words">
                      {formatNumber(streaming.wordCount)} / {formatNumber(targetWords)} words ·{' '}
                      {Math.min(100, Math.round((streaming.wordCount / targetWords) * 100))}%
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onCancelStream}>
                      <X size={14} aria-hidden /> Cancel
                    </button>
                  </div>
                </div>
                <div className="stream-stages">
                  <span
                    className={cn(
                      'stream-stage',
                      streaming.stage === 'writing' && 'active',
                      streaming.stage !== 'context' && streaming.stage !== 'writing' && 'done',
                    )}
                  >
                    <span className="stream-stage-dot" /> Stage 2 · Prose
                  </span>
                  <span
                    className={cn(
                      'stream-stage',
                      (streaming.stage === 'auditing' || streaming.stage === 'audit' || streaming.stage === 'audit-warning') && !streaming.audit && 'active',
                      (Boolean(streaming.audit) || ['memory', 'resync'].includes(streaming.stage)) && 'done',
                    )}
                  >
                    <span className="stream-stage-dot" /> Stage 3 · Continuity audit
                    {streaming.rewriteAttempts > 0 ? ` · ${streaming.rewriteAttempts} auto-fix${streaming.rewriteAttempts > 1 ? 'es' : ''}` : ''}
                  </span>
                  <span className={cn('stream-stage', streaming.stage === 'memory' && 'active', streaming.memory && 'done')}>
                    <span className="stream-stage-dot" /> Stage 4 · Memory extraction
                  </span>
                </div>
                {streaming.audit ? (
                  <div className={cn('stream-audit', streaming.audit.passed ? 'passed' : 'review')}>
                    <div>
                      {streaming.audit.passed ? 'Continuity audit passed.' : 'Audit flagged issues. A targeted rewrite is running.'}
                      {streaming.audit.issues.length > 0
                        ? ` ${streaming.audit.issues.length} issue${streaming.audit.issues.length > 1 ? 's' : ''} flagged.`
                        : ''}
                    </div>
                    {streaming.audit.issues.length > 0 ? (
                      <ul className="stream-audit-issues">
                        {streaming.audit.issues.map((issue, index) => (
                          <li key={index}>
                            <div className="stream-audit-issue-head">
                              <span className={cn('stream-audit-sev', issue.severity)}>{issue.severity}</span>
                              <strong>{ISSUE_LABEL[issue.category] || issue.category}</strong>
                            </div>
                            <p>{issue.explanation}</p>
                            {issue.quote ? <blockquote>“{issue.quote}”</blockquote> : null}
                            {issue.suggested_fix ? <p className="stream-audit-fix">Suggested fix: {issue.suggested_fix}</p> : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
                <div className="stream-prose manuscript-preview">
                  {streaming.text ? (
                    <div className="stream-text">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{streaming.text}</ReactMarkdown>
                      <span className="stream-cursor" aria-hidden />
                    </div>
                  ) : (
                    <div className="stream-waiting">
                      <Spinner size={18} /> Waiting for the first sentence…
                    </div>
                  )}
                </div>
              </div>
            ) : chapter.status === 'planned' && !chapter.content.trim() ? (
              <div className="empty-chapter">
                <div className="empty-chapter-art" aria-hidden>
                  <PenLine size={26} />
                </div>
                <div className="eyebrow">Chapter {chapter.chapterNumber} · planned</div>
                <h2 className="serif">This chapter is waiting to be written.</h2>
                <p>
                  {beatSheet
                    ? `The brief above is ready: ${beatSheet.beats.length} scenes, ${chapter.povCharacterName || beatSheet.pov_character || 'your POV character'} at the helm, about ${formatNumber(targetWords)} words planned.`
                    : `About ${formatNumber(targetWords)} words planned.`}
                </p>
                {streamingElsewhere ? (
                  <div className="write-next-wait">
                    <Spinner size={15} /> Writing Chapter {streaming?.chapterNumber}…
                  </div>
                ) : jobActive ? (
                  <div className="write-next-wait">
                    <Spinner size={15} /> Auto-write is working through the chapters in order.
                    <span>Pause or stop the job if you want to write this chapter yourself.</span>
                  </div>
                ) : nextChapterNumber === chapterNumber ? (
                  <>
                    <button type="button" className="btn btn-primary btn-lg" onClick={onWriteNext}>
                      <PenLine size={17} aria-hidden /> Write Next Chapter
                    </button>
                    <p className="hint">Streams prose live, then runs the continuity audit and memory extraction.</p>
                  </>
                ) : nextChapterNumber !== null ? (
                  <>
                    <p className="empty-chapter-order">Chapters are written in order. The next chapter to write is Chapter {nextChapterNumber}.</p>
                    <button type="button" className="btn btn-secondary" onClick={() => onSelectChapter(nextChapterNumber)}>
                      Go to Chapter {nextChapterNumber}
                    </button>
                  </>
                ) : null}
              </div>
            ) : (
              <>
                <div className="editor-toolbar">
                  <div className="toolbar-group" role="group" aria-label="Formatting">
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => surround('**', '**', 'bold text')}
                      disabled={editorDisabled || mode !== 'write'}
                      title="Bold"
                      aria-label="Bold"
                    >
                      <Bold size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => surround('*', '*', 'italic text')}
                      disabled={editorDisabled || mode !== 'write'}
                      title="Italic"
                      aria-label="Italic"
                    >
                      <Italic size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => surround('## ', '', 'Scene heading')}
                      disabled={editorDisabled || mode !== 'write'}
                      title="Heading"
                      aria-label="Heading"
                    >
                      <Heading2 size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => surround('> ', '', 'quoted line')}
                      disabled={editorDisabled || mode !== 'write'}
                      title="Blockquote"
                      aria-label="Blockquote"
                    >
                      <Quote size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="tool-btn tool-btn-wide"
                      onClick={insertSceneBreak}
                      disabled={editorDisabled || mode !== 'write'}
                      title="Insert a scene break"
                    >
                      ⁂ <span>Scene break</span>
                    </button>
                  </div>

                  <div className="segmented segmented-sm editor-mode-toggle" role="group" aria-label="Editor mode">
                    <button
                      type="button"
                      className={cn(mode === 'write' && 'active')}
                      onClick={() => switchMode('write')}
                      disabled={streamingHere}
                    >
                      <PenLine size={13} aria-hidden /> Write
                    </button>
                    <button
                      type="button"
                      className={cn(mode === 'preview' && 'active')}
                      onClick={() => switchMode('preview')}
                    >
                      <Eye size={13} aria-hidden /> Preview
                    </button>
                  </div>
                </div>

                <div className="ai-tool-bar">
                  <div className="ai-tool-main">
                    <span className="ai-tool-label">
                      <Sparkles size={14} aria-hidden /> AI selection
                    </span>
                    <div className="ai-tool-buttons" role="group" aria-label="Inline AI tools">
                      {INLINE_ACTIONS.map((action) => {
                        const Icon = action.icon;
                        const isTone = action.id === 'change-tone';
                        return (
                          <div key={action.id} className="ai-tool-wrap">
                            <button
                              type="button"
                              className={cn('ai-tool-btn', isTone && toneOpen && 'active')}
                              onClick={() => {
                                if (isTone) {
                                  if (!safeSelection || !selectedText.trim()) {
                                    pushToast('Select a passage in the chapter first, then choose an inline tool.', 'info');
                                    return;
                                  }
                                  setMode('write');
                                  setToneOpen((open) => !open);
                                } else {
                                  void runInline(action.id);
                                }
                              }}
                              disabled={editorDisabled || mode !== 'write' || !safeSelection}
                              title={action.title}
                            >
                              {inlineBusy === action.id ? <Spinner size={13} /> : <Icon size={14} aria-hidden />}
                              {action.label}
                              {isTone ? <ChevronDown size={12} aria-hidden /> : null}
                            </button>
                            {isTone && toneOpen ? (
                              <div className="tone-popover" role="dialog" aria-label="Change tone">
                                <label className="label label-sm" htmlFor="tone-input">
                                  Shift the mood toward…
                                </label>
                                <div className="chip-wrap chip-wrap-sm tone-presets">
                                  {TONE_PRESETS.map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      className={cn('choice-chip choice-chip-sm', toneText === preset && 'selected')}
                                      onClick={() => setToneText(preset)}
                                      disabled={inlineBusy !== null}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <div className="tone-input-row">
                                  <input
                                    id="tone-input"
                                    className="input input-sm"
                                    value={toneText}
                                    onChange={(event) => setToneText(event.target.value)}
                                    placeholder="e.g. colder, more wistful"
                                    maxLength={200}
                                    disabled={inlineBusy !== null}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => void runInline('change-tone')}
                                    disabled={inlineBusy !== null || !toneText.trim()}
                                  >
                                    {inlineBusy === 'change-tone' ? <Spinner size={13} /> : <Sparkles size={13} aria-hidden />} Apply
                                  </button>
                                </div>
                                <button type="button" className="link-btn tone-close" onClick={() => setToneOpen(false)}>
                                  Cancel
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <span className="ai-selection-info">
                    {inlineBusy
                      ? 'Editing selected passage…'
                      : selectedWords > 0
                        ? `${selectedWords} word${selectedWords === 1 ? '' : 's'} selected`
                        : 'Select a passage to use these tools.'}
                  </span>
                </div>

                {mode === 'write' ? (
                  <ManuscriptEditor
                    key={chapter.id}
                    ref={editorRef}
                    value={draftContent}
                    onChange={onContentChange}
                    onSelectionChange={setSelection}
                    disabled={editorDisabled}
                    readOnly={readOnly}
                    ariaLabel={`Chapter ${chapter.chapterNumber} manuscript`}
                    placeholderText="Start writing, or press Write Next Chapter to let Storyloom draft it…"
                  />
                ) : (
                  <div className="manuscript-preview markdown-preview">
                    {draftContent.trim() ? (
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{draftContent}</ReactMarkdown>
                    ) : (
                      <p className="muted">Nothing to preview yet. Switch to Write and add some prose.</p>
                    )}
                  </div>
                )}

                <div className="editor-statusbar">
                  <div className="editor-status-left">
                    <span>
                      <strong>{formatNumber(words)}</strong> / {formatNumber(targetWords)} words
                    </span>
                    <span className="statusbar-target">
                      <span className="statusbar-target-track">
                        <span style={{ width: `${targetPct}%` }} />
                      </span>
                      {targetPct}%
                    </span>
                  </div>
                  <div className="editor-status-right">
                    {readOnly ? (
                      <span className="statusbar-readonly">Read-only while a job is running</span>
                    ) : dirty ? (
                      <span className="statusbar-dirty">● Unsaved changes</span>
                    ) : chapter.status === 'completed' ? (
                      <span>All changes saved · {relativeTime(chapter.updatedAt)}</span>
                    ) : (
                      <span>No changes yet</span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="center-loading">
          <Spinner size={20} /> Loading chapter…
        </div>
      )}
    </div>
  );
}
