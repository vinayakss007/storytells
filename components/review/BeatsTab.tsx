'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AutoTextarea } from './AutoTextarea';
import type { DraftState, DraftThread } from './types';

const SCENE_LABELS: Array<{ key: 'goal' | 'conflict' | 'outcome'; label: string; placeholder: string }> = [
  { key: 'goal', label: 'Goal', placeholder: 'What does the POV character want in this scene?' },
  { key: 'conflict', label: 'Conflict', placeholder: 'What stands in the way?' },
  { key: 'outcome', label: 'Outcome', placeholder: 'What changes, and what does it cost?' },
];

export function BeatsTab({
  draft,
  threads,
  locked,
  update,
}: {
  draft: DraftState;
  threads: DraftThread[];
  locked: boolean;
  update: (mutator: (next: DraftState) => void) => void;
}) {
  const [selected, setSelected] = useState(0);
  const beats = draft.chapter_beats;
  const total = beats.length;
  const index = Math.max(0, Math.min(selected, total - 1));
  const beat = beats[index];

  if (!beat) {
    return (
      <div className="review-tab-panel">
        <div className="empty-inline">No chapter beats yet. Regenerate the blueprint to build them.</div>
      </div>
    );
  }

  const castNames = draft.characters.map((c) => c.name).filter(Boolean);
  const hasPovOption = castNames.some((name) => name.trim().toLowerCase() === beat.pov_character.trim().toLowerCase());
  const threadTitles = threads.map((t) => t.title).filter((title) => title.trim().length > 0);

  const setBeatField = <K extends 'title' | 'timeline_marker' | 'character_arc_progression' | 'ending_hook'>(field: K, value: string) => {
    update((next) => {
      next.chapter_beats[index][field] = value;
    });
  };

  const toggleThread = (field: 'plot_threads_advanced' | 'plot_threads_resolved', title: string) => {
    update((next) => {
      const list = next.chapter_beats[index][field];
      const at = list.indexOf(title);
      if (at >= 0) list.splice(at, 1);
      else list.push(title);
    });
  };

  const renderThreadPicker = (field: 'plot_threads_advanced' | 'plot_threads_resolved', helper: string) => {
    const selectedTitles = beat[field];
    const extras = selectedTitles.filter(
      (title) => title.trim() && !threadTitles.some((t) => t.trim().toLowerCase() === title.trim().toLowerCase()),
    );
    const matched = new Set(
      selectedTitles
        .map((title) => title.trim().toLowerCase())
        .filter((key) => threadTitles.some((t) => t.trim().toLowerCase() === key)),
    );
    return (
      <div className="field">
        <span className="label">{field === 'plot_threads_advanced' ? 'Threads advanced' : 'Threads resolved'}</span>
        <p className="hint thread-picker-hint">{helper}</p>
        {threadTitles.length === 0 && extras.length === 0 ? (
          <div className="empty-inline empty-inline-sm">Add plot threads in the Plot Threads tab to tag them here.</div>
        ) : (
          <div className="chip-wrap chip-wrap-sm">
            {threadTitles.map((title, titleIndex) => {
              const active = matched.has(title.trim().toLowerCase());
              return (
                <button
                  key={`${title}-${titleIndex}`}
                  type="button"
                  className={cn('choice-chip choice-chip-sm', active && 'selected')}
                  onClick={() => toggleThread(field, title)}
                  disabled={locked}
                  aria-pressed={active}
                >
                  {active ? <span className="chip-check">✓</span> : null}
                  {title}
                </button>
              );
            })}
            {extras.map((title) => (
              <button
                key={`extra-${title}`}
                type="button"
                className="choice-chip choice-chip-sm selected choice-chip-extra"
                onClick={() => toggleThread(field, title)}
                disabled={locked}
                title="This tag is not linked to a thread in the list. Click to remove."
                aria-label={`Remove unlinked tag ${title}`}
              >
                {title}
                <X size={12} aria-hidden />
              </button>
            ))}
          </div>
        )}
        <p className="hint">Tags are guidance for Stage 2 and the thread tracker; Stage 4 records what actually happened in the prose.</p>
      </div>
    );
  };

  return (
    <div className="review-tab-panel">
      <div className="tab-intro">
        <div>
          <h2 className="serif">Chapter beats</h2>
          <p>Every chapter has a POV, a timeline marker, three to five scene beats, and an ending hook. Edit any detail before writing.</p>
        </div>
        <span className="tab-intro-count">
          {total} {total === 1 ? 'chapter' : 'chapters'}
        </span>
      </div>

      <div className="chapter-review-layout">
        <nav className="chapter-nav-list" aria-label="Chapters">
          {beats.map((item, i) => (
            <button
              key={item.id || item.chapter_number}
              type="button"
              className={cn('chapter-nav-item', i === index && 'active')}
              onClick={() => setSelected(i)}
              aria-current={i === index ? 'true' : undefined}
            >
              <span className="chapter-nav-num">{String(item.chapter_number).padStart(2, '0')}</span>
              <span className="chapter-nav-text">
                <strong>{item.title || 'Untitled chapter'}</strong>
                <small>
                  {item.pov_character || 'POV not set'} · {item.timeline_marker || 'Timeline not set'}
                </small>
              </span>
            </button>
          ))}
        </nav>

        <div className="chapter-editor-card">
          <div className="chapter-editor-top">
            <div>
              <div className="eyebrow">
                Chapter {beat.chapter_number} of {total}
              </div>
              <div className="beat-nav-buttons">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelected(Math.max(0, index - 1))}
                  disabled={index === 0}
                >
                  <ChevronLeft size={15} aria-hidden /> Previous
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelected(Math.min(total - 1, index + 1))}
                  disabled={index === total - 1}
                >
                  Next <ChevronRight size={15} aria-hidden />
                </button>
              </div>
            </div>
            <span className="beat-position">
              {index + 1} / {total}
            </span>
          </div>

          <div className="field">
            <label className="label" htmlFor="beat-title">
              Chapter title
            </label>
            <input
              id="beat-title"
              className="input input-title"
              value={beat.title}
              onChange={(event) => setBeatField('title', event.target.value)}
              disabled={locked}
              maxLength={200}
              autoComplete="off"
            />
          </div>

          <div className="beat-meta-grid">
            <div className="field">
              <label className="label" htmlFor="beat-pov">
                Point of view
              </label>
              <select
                id="beat-pov"
                className="select"
                value={beat.pov_character}
                onChange={(event) => {
                  const value = event.target.value;
                  update((next) => {
                    next.chapter_beats[index].pov_character = value;
                  });
                }}
                disabled={locked}
              >
                {!hasPovOption ? <option value={beat.pov_character}>{beat.pov_character || 'Choose a character'}</option> : null}
                {castNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="beat-timeline">
                Timeline marker
              </label>
              <input
                id="beat-timeline"
                className="input"
                value={beat.timeline_marker}
                onChange={(event) => setBeatField('timeline_marker', event.target.value)}
                placeholder="e.g. Day 4, late afternoon"
                disabled={locked}
                maxLength={300}
              />
              <p className="hint">Exact in-story day and time. Keeps travel and injuries honest.</p>
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="beat-arc">
              Character arc progression
            </label>
            <AutoTextarea
              id="beat-arc"
              className="textarea"
              rows={2}
              value={beat.character_arc_progression}
              onChange={(event) => setBeatField('character_arc_progression', event.target.value)}
              disabled={locked}
            />
          </div>

          <div className="scene-beats-head">
            <div>
              <h3 className="serif">Scene beats</h3>
              <p className="hint">Three to five granular scenes, each with a goal, conflict, and outcome.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                update((next) => {
                  next.chapter_beats[index].beats.push({ goal: '', conflict: '', outcome: '' });
                });
              }}
              disabled={locked || beat.beats.length >= 5}
            >
              <Plus size={14} aria-hidden /> Add scene
            </button>
          </div>

          <div className="beat-list">
            {beat.beats.map((scene, sceneIndex) => (
              <div key={sceneIndex} className="beat-row">
                <div className="beat-row-head">
                  <span className="beat-row-num">Scene {sceneIndex + 1}</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger icon-btn-sm"
                    onClick={() => {
                      update((next) => {
                        next.chapter_beats[index].beats.splice(sceneIndex, 1);
                      });
                    }}
                    disabled={locked || beat.beats.length <= 3}
                    title={beat.beats.length <= 3 ? 'Each chapter needs at least three scene beats' : 'Remove scene'}
                    aria-label={`Remove scene ${sceneIndex + 1}`}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
                <div className="beat-row-grid">
                  {SCENE_LABELS.map((item) => (
                    <div key={item.key} className="field">
                      <label className="label label-sm" htmlFor={`scene-${sceneIndex}-${item.key}`}>
                        {item.label}
                      </label>
                      <AutoTextarea
                        id={`scene-${sceneIndex}-${item.key}`}
                        className="textarea"
                        rows={2}
                        value={scene[item.key]}
                        onChange={(event) => {
                          const value = event.target.value;
                          update((next) => {
                            next.chapter_beats[index].beats[sceneIndex][item.key] = value;
                          });
                        }}
                        placeholder={item.placeholder}
                        disabled={locked}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="beat-thread-grid">
            {renderThreadPicker('plot_threads_advanced', 'Threads this chapter pushes forward.')}
            {renderThreadPicker('plot_threads_resolved', 'Threads this chapter pays off.')}
          </div>

          <div className="field">
            <label className="label" htmlFor="beat-hook">
              Ending hook
            </label>
            <AutoTextarea
              id="beat-hook"
              className="textarea"
              rows={2}
              value={beat.ending_hook}
              onChange={(event) => setBeatField('ending_hook', event.target.value)}
              disabled={locked}
              placeholder="The final turn, question, or image that pulls the reader into the next chapter."
            />
          </div>

          <div className="beat-footer-nav">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelected(Math.max(0, index - 1))}
              disabled={index === 0}
            >
              <ChevronLeft size={15} aria-hidden /> Chapter {Math.max(1, beat.chapter_number - 1)}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelected(Math.min(total - 1, index + 1))}
              disabled={index === total - 1}
            >
              Chapter {Math.min(total, beat.chapter_number + 1)} <ChevronRight size={15} aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
