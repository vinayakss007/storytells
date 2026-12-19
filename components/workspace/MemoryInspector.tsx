'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  History,
  RefreshCw,
  ShieldCheck,
  SpellCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type {
  ChapterContext,
  ChapterDetail,
  ChapterVersion,
  CharacterUpdate,
  ContinuityReport,
  LoreCategory,
  MemoryExtraction,
  ProjectOverview,
} from '@/lib/types';
import { cn, formatDateTime, formatNumber, relativeTime, titleCase } from '@/lib/utils';
import { analyzeManuscript, type ReviewIssue, type ReviewWord } from '@/lib/review';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';
import type { StreamState } from './types';

type RightTab = 'memory' | 'audit' | 'review' | 'history';

const LORE_LABEL: Record<LoreCategory, string> = {
  fact: 'Fact',
  object: 'Object',
  event: 'Event',
  location: 'Location',
  rule: 'Rule',
};

const ISSUE_CATEGORY: Record<string, string> = {
  plot_hole: 'Plot hole',
  character_knowledge: 'Character knowledge',
  timeline: 'Timeline',
  world_rule: 'World rule',
  tone: 'Tone',
};

const ROLE_LABEL: Record<string, string> = {
  protagonist: 'Protagonist',
  antagonist: 'Antagonist',
  supporting: 'Supporting',
};

function tailWordCount(text: string): number {
  return (text || '').trim().split(/\s+/).filter(Boolean).length;
}

export function MemoryInspector({
  projectId,
  chapterNumber,
  chapter,
  overview,
  jobActive,
  streaming,
  draftContent,
  onShowInEditor,
  onRestoreVersion,
  restoreBusy,
}: {
  projectId: string;
  chapterNumber: number;
  chapter: ChapterDetail | null;
  overview: ProjectOverview;
  jobActive: boolean;
  streaming: StreamState | null;
  draftContent: string;
  onShowInEditor: (range: { from: number; to: number }) => void;
  onRestoreVersion: (versionId: string) => Promise<boolean>;
  restoreBusy: boolean;
}) {
  const [tab, setTab] = useState<RightTab>('memory');
  const [viewingVersion, setViewingVersion] = useState<ChapterVersion | null>(null);

  useEffect(() => {
    setViewingVersion(null);
  }, [chapterNumber]);

  const completedCount = overview.chapters.filter((item) => item.status === 'completed').length;
  const overviewVersion = [
    overview.project.updatedAt,
    ...overview.characters.map((character) => character.updatedAt),
    ...overview.chapters.map((item) => `${item.status}:${item.memoryStale ? 'stale' : 'fresh'}:${item.wordCount}`),
    ...overview.plotThreads.map((thread) => `${thread.id}:${thread.status}:${thread.updatedAt}`),
    overview.loreEntries.length,
  ].join('|');
  const issueCount = chapter?.continuityReport?.issues.length ?? null;
  const versionCount = chapter?.versions.length ?? 0;

  return (
    <div className="pane-right-inner">
      <div className="pane-tabs pane-tabs-right" role="tablist" aria-label="Inspector">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'memory'}
          className={cn('pane-tab', tab === 'memory' && 'active')}
          onClick={() => setTab('memory')}
        >
          <Database size={16} aria-hidden /> <span>Memory</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'audit'}
          className={cn('pane-tab', tab === 'audit' && 'active')}
          onClick={() => setTab('audit')}
        >
          <ShieldCheck size={16} aria-hidden /> <span>Audit</span>
          {issueCount !== null && issueCount > 0 ? <span className="pane-tab-dot">{issueCount}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'review'}
          className={cn('pane-tab', tab === 'review' && 'active')}
          onClick={() => setTab('review')}
        >
          <SpellCheck size={16} aria-hidden /> <span>Review</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={cn('pane-tab', tab === 'history' && 'active')}
          onClick={() => setTab('history')}
        >
          <History size={16} aria-hidden /> <span>History</span>
          {versionCount > 0 ? <span className="pane-tab-count">{versionCount}</span> : null}
        </button>
      </div>

      <div className="pane-scroll pane-scroll-right">
        {tab === 'memory' ? (
          <MemoryTab
            projectId={projectId}
            chapterNumber={chapterNumber}
            chapter={chapter}
            completedCount={completedCount}
            overviewVersion={overviewVersion}
            jobActive={jobActive}
          />
        ) : null}

        {tab === 'audit' ? (
          <AuditTab
            chapter={chapter}
            chapterNumber={chapterNumber}
            streaming={streaming && streaming.chapterNumber === chapterNumber ? streaming : null}
          />
        ) : null}

        {tab === 'review' ? (
          <ReviewTab chapterNumber={chapterNumber} content={draftContent} onShowInEditor={onShowInEditor} />
        ) : null}

        {tab === 'history' ? (
          <HistoryTab
            chapter={chapter}
            jobActive={jobActive}
            onView={(version) => setViewingVersion(version)}
          />
        ) : null}
      </div>

      <Modal
        open={Boolean(viewingVersion)}
        onClose={() => (!restoreBusy ? setViewingVersion(null) : undefined)}
        title={viewingVersion ? `Version ${viewingVersion.versionNumber} · ${viewingVersion.label}` : 'Version'}
        subtitle={
          viewingVersion
            ? `${formatDateTime(viewingVersion.createdAt)} · ${formatNumber(viewingVersion.wordCount)} words${
                viewingVersion.isActive ? ' · current text' : ''
              }`
            : undefined
        }
        size="lg"
        busy={restoreBusy}
        footer={
          viewingVersion ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setViewingVersion(null)} disabled={restoreBusy}>
                Close
              </button>
              {viewingVersion.isActive ? (
                <span className="hint modal-foot-note">This is the text currently in the editor.</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={jobActive || restoreBusy}
                  title={jobActive ? 'Pause or stop the active job before restoring a version.' : undefined}
                  onClick={async () => {
                    const ok = await onRestoreVersion(viewingVersion.id);
                    if (ok) setViewingVersion(null);
                  }}
                >
                  {restoreBusy ? <Spinner size={15} /> : <RefreshCw size={15} aria-hidden />} Restore &amp; re-sync memory
                </button>
              )}
            </>
          ) : null
        }
      >
        {viewingVersion ? (
          <>
            {!viewingVersion.isActive ? (
              <div className="alert alert-info alert-compact">
                <AlertTriangle size={15} aria-hidden />
                <span>
                  Restoring replaces the current chapter text with this version. The present text stays in History, and a
                  background job re-extracts story memory from Chapter {chapterNumber} onward.
                </span>
              </div>
            ) : null}
            <div className="version-preview">{viewingVersion.content}</div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Memory tab
// ---------------------------------------------------------------------------

function MemoryTab({
  projectId,
  chapterNumber,
  chapter,
  completedCount,
  overviewVersion,
  jobActive,
}: {
  projectId: string;
  chapterNumber: number;
  chapter: ChapterDetail | null;
  completedCount: number;
  overviewVersion: string;
  jobActive: boolean;
}) {
  const [context, setContext] = useState<ChapterContext | null>(null);
  const [source, setSource] = useState<'stored' | 'preview' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [copied, setCopied] = useState(false);

  const chapterStamp = chapter?.updatedAt ?? '';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch<{ context: ChapterContext; source: 'stored' | 'preview' }>(
      `/api/projects/${projectId}/chapters/${chapterNumber}/context`,
    )
      .then((data) => {
        if (cancelled) return;
        setContext(data.context);
        setSource(data.source);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // overviewVersion and chapterStamp refresh the preview when the story moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, chapterNumber, chapterStamp, completedCount, overviewVersion, jobActive, retryTick]);

  useEffect(() => {
    setCopied(false);
  }, [context]);

  const copyJson = async () => {
    if (!context) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const diff = chapter?.memoryDiff ?? null;
  const storedSource = source === 'stored';

  return (
    <div className="inspector-tab">
      <div className="inspector-section">
        <div className="section-row-head">
          <div>
            <span className="eyebrow">Live memory inspector</span>
            <h3 className="serif">Context for Chapter {chapterNumber}</h3>
          </div>
          {source ? (
            <span className={cn('badge', storedSource ? 'badge-green' : 'badge-blue')}>
              {storedSource ? 'Exact injected packet' : 'Live preview'}
            </span>
          ) : null}
        </div>
        <p className="inspector-note">
          {storedSource
            ? 'This is the stored packet that was injected into Stage 2 when the chapter was written.'
            : 'This is the packet Stage 2 will receive. It updates as earlier chapters and story state change.'}
        </p>

        {error ? (
          <div className="alert alert-error alert-compact">
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRetryTick((value) => value + 1)}>
              Retry
            </button>
          </div>
        ) : loading && !context ? (
          <div className="inspector-loading">
            <Spinner size={16} /> Assembling context…
          </div>
        ) : context ? (
          <>
            <div className="ctx-stats">
              <div>
                <strong>{context.activeCharacters.length}</strong>
                <span>Active characters</span>
              </div>
              <div>
                <strong>{context.rollingMemory.length}</strong>
                <span>Rolling summaries</span>
              </div>
              <div>
                <strong>{context.openPlotThreads.length}</strong>
                <span>Open threads</span>
              </div>
              <div>
                <strong>{context.relevantLore.length}</strong>
                <span>Lore entries</span>
              </div>
            </div>

            <details className="ctx-details" open>
              <summary>
                <span>Active characters</span>
                <span className="ctx-count">{context.activeCharacters.length}</span>
              </summary>
              <div className="ctx-body">
                {context.activeCharacters.length === 0 ? (
                  <p className="ctx-empty">No characters are attached to this chapter yet.</p>
                ) : (
                  context.activeCharacters.map((character) => (
                    <div key={character.id} className="ctx-char">
                      <div className="ctx-char-head">
                        <strong>{character.name}</strong>
                        <span className="ctx-role">
                          {ROLE_LABEL[character.role] || character.role}
                          {character.isAlive ? '' : ' · Deceased'}
                        </span>
                      </div>
                      <dl className="ctx-dl">
                        <div>
                          <dt>Location</dt>
                          <dd>{character.currentLocation || 'Not set'}</dd>
                        </div>
                        <div>
                          <dt>Physical</dt>
                          <dd>{character.currentPhysicalState || 'Not set'}</dd>
                        </div>
                        <div>
                          <dt>Emotional</dt>
                          <dd>{character.currentEmotionalState || 'Not set'}</dd>
                        </div>
                        <div>
                          <dt>Knows</dt>
                          <dd>
                            {character.currentKnowledge.length > 0 ? (
                              <ul className="ctx-list">
                                {character.currentKnowledge.map((fact, i) => (
                                  <li key={i}>{fact}</li>
                                ))}
                              </ul>
                            ) : (
                              'Nothing recorded yet'
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Inventory</dt>
                          <dd>{character.inventory.length > 0 ? character.inventory.join(', ') : 'Empty'}</dd>
                        </div>
                      </dl>
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Book guide</span>
                <span className="ctx-count">{context.bookGuide?.recentAdditions.length ?? 0} recent</span>
              </summary>
              <div className="ctx-body">
                {context.bookGuide ? (
                  <>
                    <p className="ctx-help">{context.bookGuide.position}</p>
                    {context.bookGuide.recentAdditions.length === 0 ? (
                      <p className="ctx-empty">No guide additions from the last 3 chapters yet.</p>
                    ) : (
                      context.bookGuide.recentAdditions.map((item) => (
                        <div key={item.chapterNumber} className="ctx-summary">
                          <strong>
                            Ch. {item.chapterNumber} · {item.title}
                          </strong>
                          <ul className="ctx-list">
                            {item.additions.map((addition, i) => (
                              <li key={i}>{addition}</li>
                            ))}
                          </ul>
                        </div>
                      ))
                    )}
                    {context.bookGuide.previousSeed ? (
                      <div className="ctx-summary">
                        <strong>Next step carried from Chapter {context.chapter.number - 1}</strong>
                        <p>{context.bookGuide.previousSeed}</p>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="ctx-empty">This stored packet was created before the book guide existed.</p>
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Rolling story memory</span>
                <span className="ctx-count">{context.rollingMemory.length}</span>
              </summary>
              <div className="ctx-body">
                {context.rollingMemory.length === 0 ? (
                  <p className="ctx-empty">No earlier chapters yet. Chapter 1 starts from the Story Bible and the brief.</p>
                ) : (
                  context.rollingMemory.map((item) => (
                    <div key={item.chapterNumber} className="ctx-summary">
                      <strong>
                        Ch. {item.chapterNumber} · {item.title}
                      </strong>
                      <p>{item.summary}</p>
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Open plot threads</span>
                <span className="ctx-count">{context.openPlotThreads.length}</span>
              </summary>
              <div className="ctx-body">
                {context.openPlotThreads.length === 0 ? (
                  <p className="ctx-empty">No open threads. New ones are seeded from the blueprint and Stage 4.</p>
                ) : (
                  context.openPlotThreads.map((thread) => (
                    <div key={thread.id} className="ctx-thread">
                      <div className="ctx-thread-head">
                        <StatusBadge status={thread.status} />
                        <strong>{thread.title}</strong>
                      </div>
                      <p>{thread.description}</p>
                      <span className="ctx-meta">
                        Introduced Ch. {thread.introducedInChapter}
                        {thread.targetResolutionChapter ? ` · Target Ch. ${thread.targetResolutionChapter}` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Relevant lore</span>
                <span className="ctx-count">{context.relevantLore.length}</span>
              </summary>
              <div className="ctx-body">
                {context.relevantLore.length === 0 ? (
                  <p className="ctx-empty">No lore entries match this chapter yet.</p>
                ) : (
                  context.relevantLore.map((entry) => (
                    <div key={entry.id} className="ctx-lore">
                      <span className="ctx-lore-cat">{LORE_LABEL[entry.category] || entry.category}</span>
                      <strong>{entry.title}</strong>
                      <p>{entry.details}</p>
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Cast interactions</span>
                <span className="ctx-count">{context.interactions?.length ?? 0}</span>
              </summary>
              <div className="ctx-body">
                {(context.interactions?.length ?? 0) === 0 ? (
                  <p className="ctx-empty">No pairwise relationships among the active cast.</p>
                ) : (
                  context.interactions!.map((item, index) => (
                    <div key={index} className="ctx-lore">
                      <strong>
                        {item.characters[0]} ↔ {item.characters[1]}
                      </strong>
                      <p>{item.relationship}</p>
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Incident seeds from lore</span>
                <span className="ctx-count">{context.incidentSeeds?.length ?? 0}</span>
              </summary>
              <div className="ctx-body">
                {(context.incidentSeeds?.length ?? 0) === 0 ? (
                  <p className="ctx-empty">No lore entries are linked to this chapter yet.</p>
                ) : (
                  context.incidentSeeds!.map((seed, index) => (
                    <div key={index} className="ctx-lore">
                      <span className="ctx-lore-cat">{LORE_LABEL[seed.category] || seed.category}</span>
                      <strong>{seed.title}</strong>
                      <p>{seed.details}</p>
                      {seed.relatedCharacters.length ? (
                        <p className="ctx-help">Linked to {seed.relatedCharacters.join(', ')}</p>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Next chapter planned</span>
                <span className="ctx-count">{context.nextChapter ? `Ch. ${context.nextChapter.number}` : 'final chapter'}</span>
              </summary>
              <div className="ctx-body">
                {context.nextChapter ? (
                  <>
                    <p className="ctx-help">
                      <strong>{context.nextChapter.title}</strong> · POV {context.nextChapter.povCharacter} ·{' '}
                      {context.nextChapter.timelineMarker || 'no timeline marker'}
                    </p>
                    {context.nextChapter.beats.map((scene, index) => (
                      <div key={index} className="ctx-lore">
                        <span className="ctx-lore-cat">Scene {index + 1}</span>
                        <p>
                          <strong>Goal:</strong> {scene.goal}
                        </p>
                        <p>
                          <strong>Conflict:</strong> {scene.conflict}
                        </p>
                        <p>
                          <strong>Outcome:</strong> {scene.outcome}
                        </p>
                      </div>
                    ))}
                    <p className="ctx-help">
                      <strong>Ending hook:</strong> {context.nextChapter.endingHook}
                    </p>
                  </>
                ) : (
                  <p className="ctx-empty">This is the final chapter - nothing to set up.</p>
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>
                  Previous chapter tail
                  {context.previousChapter.number ? ` · Ch. ${context.previousChapter.number}` : ''}
                </span>
                <span className="ctx-count">
                  {context.previousChapter.final_600_words ? `${tailWordCount(context.previousChapter.final_600_words)} words` : 'none'}
                </span>
              </summary>
              <div className="ctx-body">
                {context.previousChapter.final_600_words ? (
                  <>
                    <p className="ctx-help">
                      The exact final words of Chapter {context.previousChapter.number} handed to Stage 2 for a seamless prose
                      continuation.
                    </p>
                    <pre className="ctx-tail">{context.previousChapter.final_600_words}</pre>
                  </>
                ) : (
                  <p className="ctx-empty">This is the opening chapter; there is no previous prose to continue from.</p>
                )}
              </div>
            </details>

            <details className="ctx-details">
              <summary>
                <span>Chapter beat sheet</span>
                <span className="ctx-count">{context.chapter.beatSheet?.beats.length ?? 0} scenes</span>
              </summary>
              <div className="ctx-body">
                {context.chapter.beatSheet ? (
                  <>
                    <p className="ctx-help">
                      POV <strong>{context.chapter.beatSheet.pov_character}</strong> · {context.chapter.beatSheet.timeline_marker}
                    </p>
                    {context.chapter.beatSheet.beats.map((scene, index) => (
                      <div key={index} className="ctx-beat">
                        <strong>Scene {index + 1}</strong>
                        <span>
                          <em>Goal:</em> {scene.goal}
                        </span>
                        <span>
                          <em>Conflict:</em> {scene.conflict}
                        </span>
                        <span>
                          <em>Outcome:</em> {scene.outcome}
                        </span>
                      </div>
                    ))}
                    <p className="ctx-help">
                      <strong>Ending hook:</strong> {context.chapter.beatSheet.ending_hook}
                    </p>
                  </>
                ) : (
                  <p className="ctx-empty">No beat sheet stored for this chapter.</p>
                )}
              </div>
            </details>

            {context.project.notes?.trim() ? (
              <details className="ctx-details" open>
                <summary>
                  <span>Author notes</span>
                  <span className="ctx-count">included</span>
                </summary>
                <div className="ctx-body">
                  <p className="ctx-instructions">{context.project.notes}</p>
                </div>
              </details>
            ) : null}

            {context.instructions ? (
              <details className="ctx-details" open>
                <summary>
                  <span>Author instructions</span>
                  <span className="ctx-count">included</span>
                </summary>
                <div className="ctx-body">
                  <p className="ctx-instructions">{context.instructions}</p>
                </div>
              </details>
            ) : null}

            <details className="ctx-details">
              <summary>
                <span>Raw JSON packet</span>
                <span className="ctx-count">exact</span>
              </summary>
              <div className="ctx-body">
                <div className="raw-json-head">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyJson()}>
                    {copied ? <CheckCircle2 size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                    {copied ? 'Copied' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="raw-json">{JSON.stringify(context, null, 2)}</pre>
              </div>
            </details>
          </>
        ) : null}
      </div>

      <div className="inspector-section">
        <div className="section-row-head">
          <div>
            <span className="eyebrow">Stage 4 output</span>
            <h3 className="serif">Memory diff after writing</h3>
          </div>
          {diff ? <span className="badge badge-green">Committed</span> : null}
        </div>
        {diff ? (
          <MemoryDiffView diff={diff} />
        ) : chapter?.status === 'completed' ? (
          <p className="inspector-empty">
            No memory diff is stored for this chapter. Re-sync memory to extract one from the finalized text.
          </p>
        ) : (
          <p className="inspector-empty">
            The archivist runs after the continuity audit passes. Deltas for characters, lore, and threads will appear here the
            moment the chapter commits.
          </p>
        )}
      </div>
    </div>
  );
}

function formatUpdateUpdate(update: CharacterUpdate) {
  const rows: Array<{ label: string; value: string }> = [];
  if (update.location) rows.push({ label: 'Location', value: update.location });
  if (update.physical_state) rows.push({ label: 'Physical', value: update.physical_state });
  if (update.emotional_state) rows.push({ label: 'Emotional', value: update.emotional_state });
  if (update.is_alive === false) rows.push({ label: 'Status', value: 'Marked deceased' });
  return rows;
}

function MemoryDiffView({ diff }: { diff: MemoryExtraction }) {
  const guideAdditions = diff.guide_additions ?? [];
  const hasAny =
    diff.character_updates.length > 0 ||
    diff.new_lore.length > 0 ||
    diff.plot_threads_opened.length > 0 ||
    diff.plot_threads_resolved.length > 0 ||
    guideAdditions.length > 0 ||
    Boolean(diff.next_chapter_seed);

  return (
    <div className="diff-view">
      <div className="diff-block">
        <span className="eyebrow">150-word summary</span>
        <p className="diff-summary">{diff.chapter_summary}</p>
      </div>
      <div className="diff-timeline">
        <span className="eyebrow">Timeline marker</span>
        <strong>{diff.timeline_marker}</strong>
      </div>

      {!hasAny ? <p className="inspector-empty">No character, lore, or thread changes were extracted.</p> : null}

      {guideAdditions.length > 0 ? (
        <div className="diff-block">
          <span className="eyebrow">Guide additions · {guideAdditions.length}</span>
          <ul className="ctx-list">
            {guideAdditions.map((addition, i) => (
              <li key={i}>{addition}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {diff.next_chapter_seed ? (
        <div className="diff-block">
          <span className="eyebrow">Next chapter seed</span>
          <p>{diff.next_chapter_seed}</p>
        </div>
      ) : null}

      {diff.character_updates.length > 0 ? (
        <div className="diff-block">
          <span className="eyebrow">Character deltas · {diff.character_updates.length}</span>
          {diff.character_updates.map((update, index) => {
            const rows = formatUpdateUpdate(update);
            const adds = update.inventory?.add ?? [];
            const removes = update.inventory?.remove ?? [];
            const knowledge = update.new_knowledge_gained ?? [];
            return (
              <div key={`${update.name}-${index}`} className="diff-char">
                <strong>{update.name}</strong>
                {rows.map((row) => (
                  <p key={row.label}>
                    <span>{row.label}</span> {row.value}
                  </p>
                ))}
                {adds.length > 0 ? (
                  <p>
                    <span>Picked up</span> {adds.join(', ')}
                  </p>
                ) : null}
                {removes.length > 0 ? (
                  <p>
                    <span>Lost / used</span> {removes.join(', ')}
                  </p>
                ) : null}
                {knowledge.length > 0 ? (
                  <div className="diff-knowledge">
                    <span>New knowledge</span>
                    <ul>
                      {knowledge.map((fact, i) => (
                        <li key={i}>{fact}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {update.relationships && update.relationships.length > 0 ? (
                  <p>
                    <span>Relationships</span>{' '}
                    {update.relationships.map((rel) => `${rel.name}: ${rel.relationship}`).join(' · ')}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {diff.new_lore.length > 0 ? (
        <div className="diff-block">
          <span className="eyebrow">New lore · {diff.new_lore.length}</span>
          {diff.new_lore.map((entry, index) => (
            <div key={`${entry.title}-${index}`} className="diff-lore">
              <span className="ctx-lore-cat">{LORE_LABEL[entry.category] || entry.category}</span>
              <strong>{entry.title}</strong>
              <p>{entry.details}</p>
            </div>
          ))}
        </div>
      ) : null}

      {diff.plot_threads_opened.length > 0 ? (
        <div className="diff-block">
          <span className="eyebrow">Threads opened · {diff.plot_threads_opened.length}</span>
          {diff.plot_threads_opened.map((thread, index) => (
            <div key={`${thread.title}-${index}`} className="diff-thread">
              <strong>{thread.title}</strong>
              <p>{thread.description}</p>
              {thread.target_resolution_chapter ? (
                <span className="ctx-meta">Target resolution: Ch. {thread.target_resolution_chapter}</span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {diff.plot_threads_resolved.length > 0 ? (
        <div className="diff-block">
          <span className="eyebrow">Threads resolved · {diff.plot_threads_resolved.length}</span>
          <div className="chip-wrap chip-wrap-sm">
            {diff.plot_threads_resolved.map((title) => (
              <span key={title} className="choice-chip choice-chip-sm selected choice-chip-green">
                {title}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit tab
// ---------------------------------------------------------------------------

function AuditTab({
  chapter,
  chapterNumber,
  streaming,
}: {
  chapter: ChapterDetail | null;
  chapterNumber: number;
  streaming: StreamState | null;
}) {
  const report: ContinuityReport | null = chapter?.continuityReport ?? null;
  const liveAudit = streaming?.audit ?? null;

  return (
    <div className="inspector-tab">
      <div className="inspector-section">
        <div className="section-row-head">
          <div>
            <span className="eyebrow">Stage 3 · Continuity editor</span>
            <h3 className="serif">Audit report</h3>
          </div>
          {report ? (
            <span
              className={cn(
                'badge',
                report.audit_error ? 'badge-amber' : report.passed ? 'badge-green' : 'badge-red',
              )}
            >
              {report.audit_error ? 'Audit unavailable' : report.passed ? 'Passed' : 'Needs attention'}
            </span>
          ) : streaming ? (
            <span className="badge badge-amber">Running live</span>
          ) : null}
        </div>

        {streaming ? (
          <div className="audit-live">
            <div className="audit-live-row">
              <Spinner size={15} />
              <span>
                {streaming.stage === 'auditing' || streaming.stage === 'audit' || streaming.stage === 'audit-warning'
                  ? streaming.message || 'Auditing continuity…'
                  : streaming.message || 'Waiting for the audit stage…'}
              </span>
            </div>
            {liveAudit ? (
              <div className="audit-live-row">
                {liveAudit.passed ? <CheckCircle2 size={15} aria-hidden /> : <AlertTriangle size={15} aria-hidden />}
                <span>
                  {liveAudit.passed ? 'First audit pass found no critical issues.' : 'Critical issues found; targeted rewrite in progress.'}
                </span>
              </div>
            ) : null}
            {streaming.rewriteAttempts > 0 ? (
              <p className="ctx-help">
                Auto-fix pass {streaming.rewriteAttempts} applied. The final report replaces this when the chapter commits.
              </p>
            ) : null}
          </div>
        ) : null}

        {report ? (
          <>
            <div className="audit-overview">
              <div className="audit-verdict">
                {report.audit_error ? (
                  <AlertTriangle size={20} aria-hidden />
                ) : report.passed ? (
                  <CheckCircle2 size={20} aria-hidden />
                ) : (
                  <XCircle size={20} aria-hidden />
                )}
                <div>
                  <strong>
                    {report.audit_error
                      ? 'Continuity audit could not complete'
                      : report.passed
                        ? 'Continuity checks passed'
                        : `${report.unresolved_critical ?? report.issues.filter((i) => i.severity === 'critical').length} unresolved critical issue${
                            (report.unresolved_critical ?? report.issues.filter((i) => i.severity === 'critical').length) === 1 ? '' : 's'
                          }`}
                  </strong>
                  <span>
                    {report.audit_error
                      ? 'The chapter was saved without a completed audit.'
                      : `${report.audit_passes ? `${report.audit_passes} audit pass${report.audit_passes > 1 ? 'es' : ''}` : 'Audited'}${
                          report.rewrite_attempts
                            ? ` · ${report.rewrite_attempts} targeted rewrite${report.rewrite_attempts > 1 ? 's' : ''}`
                            : ' · no rewrite needed'
                        }`}
                  </span>
                </div>
              </div>
              {report.audit_error ? (
                <p className="audit-fixed-note">
                  <AlertTriangle size={14} aria-hidden /> {report.audit_error}
                </p>
              ) : null}
              {!report.audit_error && report.initial_passed === false && report.passed ? (
                <p className="audit-fixed-note">
                  <Sparkles size={14} aria-hidden /> The first pass flagged critical issues. A targeted rewrite fixed them before
                  the chapter was finalized.
                </p>
              ) : null}
              {!report.audit_error && report.initial_passed === false && !report.passed ? (
                <p className="audit-fixed-note">
                  <AlertTriangle size={14} aria-hidden /> Critical issues remain after the automatic rewrite. Review the passages
                  below, edit them by hand, or regenerate the chapter with direction.
                </p>
              ) : null}
            </div>

            <div className="audit-issues-head">
              <span className="eyebrow">Issues</span>
              <span className="ctx-count">{report.issues.length}</span>
            </div>
            {report.issues.length === 0 ? (
              <p className="inspector-empty">
                {report.audit_error
                  ? 'The audit did not complete, so no issues are available for this chapter.'
                  : 'No plot holes, knowledge leaks, timeline slips, world-rule breaks, or tone problems were found in this chapter.'}
              </p>
            ) : (
              <div className="issue-list">
                {report.issues.map((issue, index) => (
                  <article key={index} className={cn('issue-card', `issue-${issue.severity}`)}>
                    <div className="issue-head">
                      <StatusBadge status={issue.severity} />
                      <span className="issue-category">{ISSUE_CATEGORY[issue.category] || titleCase(issue.category)}</span>
                    </div>
                    {issue.quote ? <blockquote className="issue-quote">“{issue.quote}”</blockquote> : null}
                    <p className="issue-explanation">{issue.explanation}</p>
                    <div className="issue-fix">
                      <span>Suggested fix</span>
                      <p>{issue.suggested_fix}</p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        ) : !streaming ? (
          <div className="audit-empty">
            {chapter?.status === 'completed' ? (
              <>
                <p className="inspector-empty">
                  No audit report is stored for the current text. Manual edits and version restores clear the old report because
                  it described different prose.
                </p>
                <p className="inspector-note">
                  Regenerate Chapter {chapterNumber} to run a fresh audit, or save an edit to trigger memory re-sync. Re-sync
                  updates character state, lore, and threads without re-auditing.
                </p>
              </>
            ) : (
              <>
                <p className="inspector-empty">
                  The continuity auditor runs automatically after prose is drafted. It checks character knowledge, timeline,
                  world rules, plot holes, and tone.
                </p>
                <ul className="audit-check-list">
                  <li>
                    <CheckCircle2 size={14} aria-hidden /> Character knowledge &amp; epistemic limits
                  </li>
                  <li>
                    <CheckCircle2 size={14} aria-hidden /> Timeline, travel time, injuries, and inventory
                  </li>
                  <li>
                    <CheckCircle2 size={14} aria-hidden /> Story Bible world rules and style
                  </li>
                  <li>
                    <CheckCircle2 size={14} aria-hidden /> Open plot threads and ending hook
                  </li>
                </ul>
                <p className="inspector-note">
                  Critical issues trigger a targeted rewrite. The report appears here when the chapter is finalized.
                </p>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Review tab — free, offline style and readability check
// ---------------------------------------------------------------------------

function ReviewTab({
  chapterNumber,
  content,
  onShowInEditor,
}: {
  chapterNumber: number;
  content: string;
  onShowInEditor: (range: { from: number; to: number }) => void;
}) {
  const report = useMemo(() => analyzeManuscript(content), [content]);
  const hasText = Boolean(content.trim());
  const dialoguePct = report.words > 0 ? Math.round((report.dialogueWords / report.words) * 100) : 0;

  return (
    <div className="inspector-tab">
      <div className="inspector-section">
        <div className="section-row-head">
          <div>
            <span className="eyebrow">Free review tools · offline</span>
            <h3 className="serif">Style &amp; readability</h3>
          </div>
          <span className="badge badge-green">No key needed</span>
        </div>
        <p className="inspector-note">
          Checks run in your browser on the text in the editor, including unsaved changes. No API key, no AI call, and no text
          leaves this machine.
        </p>

        {!hasText ? (
          <p className="inspector-empty">This chapter has no text yet. Write or generate prose to see style checks.</p>
        ) : (
          <>
            <div className="review-score-card">
              <div className="review-score-main">
                <strong>{report.flesch}</strong>
                <span>Flesch reading ease</span>
              </div>
              <div className="review-score-side">
                <span className="badge badge-blue">{report.readabilityLabel}</span>
                <span>Grade level {report.grade}</span>
                <span>{report.avgSentenceWords} words per sentence</span>
              </div>
            </div>

            <div className="ctx-stats">
              <div>
                <strong>{formatNumber(report.words)}</strong>
                <span>Words</span>
              </div>
              <div>
                <strong>{formatNumber(report.sentences)}</strong>
                <span>Sentences</span>
              </div>
              <div>
                <strong>{formatNumber(report.paragraphs)}</strong>
                <span>Paragraphs</span>
              </div>
              <div>
                <strong>{dialoguePct}%</strong>
                <span>Dialogue</span>
              </div>
            </div>
            <p className="review-meta">
              {formatNumber(report.characters)} characters · about {report.readingMinutes} min read · {report.totalIssues} style flag
              {report.totalIssues === 1 ? '' : 's'}
            </p>

            {report.groups
              .filter((group) => group.total > 0)
              .map((group) => (
                <details key={group.kind} className="ctx-details">
                  <summary>
                    <span>{group.label}</span>
                    <span className="ctx-count">{group.total}</span>
                  </summary>
                  <div className="ctx-body">
                    <p className="ctx-help">{group.hint}</p>
                    {group.issues.map((issue, index) => (
                      <ReviewIssueRow key={`${group.kind}-${index}`} issue={issue} onShow={onShowInEditor} />
                    ))}
                    {group.total > group.issues.length ? (
                      <p className="ctx-help">Showing {group.issues.length} of {group.total}. Fix these and run the check again.</p>
                    ) : null}
                  </div>
                </details>
              ))}

            {report.totalIssues === 0 ? (
              <p className="review-clean">
                <CheckCircle2 size={14} aria-hidden /> No long-sentence, passive-voice, cliché, or spacing flags in Chapter {chapterNumber}.
              </p>
            ) : null}

            <ReviewWordList
              title="Overused words"
              hint="Content words used 3 or more times. Check for echoes and repetition."
              words={report.repeated}
              onShow={onShowInEditor}
            />
            <ReviewWordList
              title="Adverbs (-ly)"
              hint="Adverbs are not wrong, but strong verbs often read better."
              words={report.adverbs}
              onShow={onShowInEditor}
            />
            <ReviewWordList
              title="Filter words"
              hint="Words like “felt”, “saw”, and “just” can weaken deep point of view."
              words={report.filters}
              onShow={onShowInEditor}
            />
          </>
        )}
      </div>
    </div>
  );
}

function ReviewIssueRow({ issue, onShow }: { issue: ReviewIssue; onShow: (range: { from: number; to: number }) => void }) {
  return (
    <div className="review-issue">
      <div className="review-issue-head">
        <span className="review-issue-label">{issue.label}</span>
        <button type="button" className="review-jump" onClick={() => onShow({ from: issue.from, to: issue.to })}>
          Show in editor
        </button>
      </div>
      <p className="review-excerpt">{issue.excerpt}</p>
      <p className="review-message">{issue.message}</p>
    </div>
  );
}

function ReviewWordList({
  title,
  hint,
  words,
  onShow,
}: {
  title: string;
  hint: string;
  words: ReviewWord[];
  onShow: (range: { from: number; to: number }) => void;
}) {
  if (words.length === 0) return null;
  return (
    <details className="ctx-details">
      <summary>
        <span>{title}</span>
        <span className="ctx-count">{words.length}</span>
      </summary>
      <div className="ctx-body">
        <p className="ctx-help">{hint}</p>
        <div className="review-word-list">
          {words.map((item) => (
            <button
              key={item.word}
              type="button"
              className="review-word-chip"
              onClick={() => onShow({ from: item.from, to: item.to })}
              title={`Show the first “${item.word}” in the editor`}
            >
              <span>{item.word}</span>
              <strong>{item.count}</strong>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// History tab
// ---------------------------------------------------------------------------

function HistoryTab({
  chapter,
  jobActive,
  onView,
}: {
  chapter: ChapterDetail | null;
  jobActive: boolean;
  onView: (version: ChapterVersion) => void;
}) {
  const versions = chapter?.versions ?? [];

  return (
    <div className="inspector-tab">
      <div className="inspector-section">
        <div className="section-row-head">
          <div>
            <span className="eyebrow">Version history</span>
            <h3 className="serif">Every saved draft</h3>
          </div>
          {versions.length > 0 ? <span className="ctx-count">{versions.length}</span> : null}
        </div>
        <p className="inspector-note">
          Each generated chapter, regeneration, manual save, and restore is archived. Interrupted drafts are kept when a
          write is stopped or the server restarts. Restoring a completed chapter&apos;s version re-syncs memory for this
          chapter and everything after it.
        </p>

        {versions.length === 0 ? (
          <p className="inspector-empty">
            No versions yet. A chapter’s first finalized draft appears here as version 1.
          </p>
        ) : (
          <div className="version-list">
            {versions.map((version) => (
              <article key={version.id} className={cn('version-item', version.isActive && 'active')}>
                <div className="version-top">
                  <span className="version-number">v{version.versionNumber}</span>
                  <span className="version-label">{version.label}</span>
                  {version.isActive ? <span className="badge badge-green">Current</span> : null}
                </div>
                <div className="version-meta">
                  <span>{relativeTime(version.createdAt)}</span>
                  <span>{formatNumber(version.wordCount)} words</span>
                </div>
                <div className="version-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onView(version)}>
                    View text
                  </button>
                  {!version.isActive ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onView(version)}
                      disabled={jobActive}
                      title={jobActive ? 'Pause or stop the active job before restoring a version.' : undefined}
                    >
                      <RefreshCw size={13} aria-hidden /> Restore
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
