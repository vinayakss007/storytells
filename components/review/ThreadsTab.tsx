'use client';

import { Plus, Trash2, GitBranch } from 'lucide-react';
import { makeEmptyThread } from './build';
import { AutoTextarea } from './AutoTextarea';
import type { DraftThread } from './types';

export function ThreadsTab({
  threads,
  targetChapters,
  locked,
  updateThreads,
  onRenameThread,
  onError,
}: {
  threads: DraftThread[];
  targetChapters: number;
  locked: boolean;
  updateThreads: (mutator: (next: DraftThread[]) => void) => void;
  onRenameThread: (oldTitle: string, newTitle: string) => void;
  onError: (message: string) => void;
}) {
  const addThread = () => {
    if (locked) return;
    if (threads.length >= 16) {
      onError('A blueprint can hold at most 16 plot threads.');
      return;
    }
    const created = makeEmptyThread(1, targetChapters);
    updateThreads((next) => {
      next.push(created);
    });
  };

  const removeThread = (index: number) => {
    if (locked) return;
    if (threads.length <= 1) {
      onError('A blueprint needs at least one plot thread.');
      return;
    }
    updateThreads((next) => {
      next.splice(index, 1);
    });
  };

  return (
    <div className="review-tab-panel">
      <div className="tab-intro">
        <div>
          <h2 className="serif">Plot threads</h2>
          <p>Mysteries, promises, and conflicts the story must track. Stage 4 escalates and resolves them as chapters are written.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addThread} disabled={locked || threads.length >= 16}>
          <Plus size={14} aria-hidden /> Add thread
        </button>
      </div>

      {threads.length === 0 ? (
        <div className="empty-inline">
          <GitBranch size={18} aria-hidden /> No plot threads yet. Add at least one so the story has a promise to keep.
        </div>
      ) : (
        <div className="thread-edit-list">
          {threads.map((thread, index) => {
            const isNew = !thread.id;
            const resolved = thread.originalStatus === 'resolved';
            return (
              <article key={thread.clientKey} className="thread-edit-card">
                <div className="thread-edit-top">
                  <span className="thread-edit-index">Thread {String(index + 1).padStart(2, '0')}</span>
                  <div className="thread-edit-top-right">
                    {resolved ? (
                      <span className="badge badge-neutral">Resolved in Ch. {thread.resolvedInChapter ?? '—'}</span>
                    ) : (
                      <span className="badge badge-open">Open</span>
                    )}
                    {isNew ? <span className="badge badge-amber">New · unsaved</span> : null}
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => removeThread(index)}
                      disabled={locked || threads.length <= 1}
                      aria-label={`Remove thread ${index + 1}`}
                      title={threads.length <= 1 ? 'At least one plot thread is required' : 'Remove thread'}
                    >
                      <Trash2 size={15} aria-hidden />
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label className="label" htmlFor={`thread-title-${thread.clientKey}`}>
                    Title
                  </label>
                  <input
                    id={`thread-title-${thread.clientKey}`}
                    className="input input-title-sm"
                    value={thread.title}
                    onChange={(event) => {
                      const oldTitle = thread.title;
                      const newTitle = event.target.value;
                      if (oldTitle && oldTitle !== newTitle) onRenameThread(oldTitle, newTitle);
                      updateThreads((next) => {
                        next[index].title = newTitle;
                      });
                    }}
                    disabled={locked}
                    maxLength={240}
                    placeholder="e.g. The forged treaty"
                  />
                </div>

                <div className="field">
                  <label className="label" htmlFor={`thread-desc-${thread.clientKey}`}>
                    Description
                  </label>
                  <AutoTextarea
                    id={`thread-desc-${thread.clientKey}`}
                    className="textarea"
                    rows={3}
                    value={thread.description}
                    onChange={(event) => {
                      const value = event.target.value;
                      updateThreads((next) => {
                        next[index].description = value;
                      });
                    }}
                    disabled={locked}
                    placeholder="What question does this thread plant, and what happens if it is never answered?"
                  />
                </div>

                <div className="thread-chapter-fields">
                  {isNew ? (
                    <div className="field">
                      <label className="label" htmlFor={`thread-intro-${thread.clientKey}`}>
                        Introduced in chapter
                      </label>
                      <input
                        id={`thread-intro-${thread.clientKey}`}
                        className="input"
                        type="number"
                        min={1}
                        max={targetChapters}
                        value={thread.introducedInChapter}
                        onChange={(event) => {
                          const raw = Number(event.target.value);
                          const intro = Math.min(targetChapters, Math.max(1, Math.round(raw) || 1));
                          updateThreads((next) => {
                            next[index].introducedInChapter = intro;
                            if (next[index].targetResolutionChapter !== null && next[index].targetResolutionChapter! < intro) {
                              next[index].targetResolutionChapter = intro;
                            }
                          });
                        }}
                        disabled={locked}
                      />
                    </div>
                  ) : (
                    <div className="field">
                      <span className="label">Introduced in</span>
                      <div className="static-chip">Chapter {thread.introducedInChapter}</div>
                    </div>
                  )}
                  <div className="field">
                    <label className="label" htmlFor={`thread-target-${thread.clientKey}`}>
                      Target resolution chapter <span className="label-optional">optional</span>
                    </label>
                    <input
                      id={`thread-target-${thread.clientKey}`}
                      className="input"
                      type="number"
                      min={thread.introducedInChapter}
                      max={targetChapters}
                      value={thread.targetResolutionChapter ?? ''}
                      placeholder="No target"
                      onChange={(event) => {
                        const raw = event.target.value;
                        let nextValue: number | null;
                        if (raw === '') {
                          nextValue = null;
                        } else {
                          const parsed = Number(raw);
                          if (!Number.isFinite(parsed)) return;
                          nextValue = Math.min(targetChapters, Math.max(thread.introducedInChapter, Math.round(parsed)));
                        }
                        updateThreads((next) => {
                          next[index].targetResolutionChapter = nextValue;
                        });
                      }}
                      disabled={locked}
                    />
                    <p className="hint">Between Chapter {thread.introducedInChapter} and {targetChapters}.</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
