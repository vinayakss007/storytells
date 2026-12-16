'use client';

import { Plus, Trash2 } from 'lucide-react';
import type { PlotOutline } from '@/lib/types';
import { AutoTextarea } from './AutoTextarea';
import type { DraftState } from './types';

const BIBLE_FIELDS: Array<{
  key: keyof DraftState['story_bible'];
  label: string;
  hint: string;
  rows: number;
  full?: boolean;
}> = [
  {
    key: 'world_rules',
    label: 'World rules',
    hint: 'Hard facts of the world that must never be violated.',
    rows: 6,
  },
  {
    key: 'magic_or_tech_system',
    label: 'Magic or technology system',
    hint: 'Costs, limits, rules, and what is impossible.',
    rows: 6,
  },
  {
    key: 'geography_and_locations',
    label: 'Geography & locations',
    hint: 'Places, distances, climate, and travel times.',
    rows: 5,
  },
  {
    key: 'factions_and_culture',
    label: 'Factions & culture',
    hint: 'Power groups, customs, taboos, and loyalties.',
    rows: 5,
  },
  {
    key: 'core_themes',
    label: 'Core themes',
    hint: 'The questions and ideas the story keeps pressing on.',
    rows: 4,
  },
  {
    key: 'style_guidelines',
    label: 'Style guidelines',
    hint: 'Voice, prose rhythm, dialogue habits, and what to avoid.',
    rows: 5,
  },
];

const OUTLINE_FIELDS: Array<{ key: keyof Pick<PlotOutline, 'setup' | 'inciting_incident' | 'rising_action' | 'midpoint_twist' | 'dark_night_of_the_soul' | 'climax' | 'resolution'>; label: string; hint: string }> = [
  { key: 'setup', label: 'Setup', hint: 'The ordinary world and the fault line beneath it.' },
  { key: 'inciting_incident', label: 'Inciting incident', hint: 'The event that makes the old life impossible.' },
  { key: 'rising_action', label: 'Rising action', hint: 'Escalating obstacles, alliances, and costs.' },
  { key: 'midpoint_twist', label: 'Midpoint twist', hint: 'The reversal that changes what the story is about.' },
  { key: 'dark_night_of_the_soul', label: 'Dark night of the soul', hint: 'The lowest point and the choice it forces.' },
  { key: 'climax', label: 'Climax', hint: 'The final confrontation where the arcs pay off.' },
  { key: 'resolution', label: 'Resolution', hint: 'The new equilibrium and what it cost.' },
];

export function StoryBibleTab({
  draft,
  locked,
  update,
}: {
  draft: DraftState;
  locked: boolean;
  update: (mutator: (next: DraftState) => void) => void;
}) {
  const { story_bible, plot_outline } = draft;

  const addSubplot = () => {
    update((next) => {
      next.plot_outline.subplots.push({ title: 'New subplot', description: '' });
    });
  };

  const addGun = () => {
    update((next) => {
      next.plot_outline.chekhovs_guns.push({ item: 'New planted detail', setup: '', payoff: '' });
    });
  };

  return (
    <div className="review-tab-panel">
      <div className="tab-intro">
        <div>
          <h2 className="serif">Story Bible</h2>
          <p>The non-negotiable truths of your novel. Every chapter prompt and every continuity audit reads this verbatim.</p>
        </div>
      </div>

      <div className="bible-grid">
        {BIBLE_FIELDS.map((field) => (
          <div key={field.key} className={`field bible-field${field.full ? ' full' : ''}`}>
            <label className="label" htmlFor={`bible-${field.key}`}>
              {field.label}
            </label>
            <AutoTextarea
              id={`bible-${field.key}`}
              className="textarea"
              rows={field.rows}
              value={story_bible[field.key]}
              onChange={(event) => {
                const value = event.target.value;
                update((next) => {
                  next.story_bible[field.key] = value;
                });
              }}
              disabled={locked}
            />
            <p className="hint">{field.hint}</p>
          </div>
        ))}
      </div>

      <div className="section-divider">
        <span className="eyebrow">Plot outline</span>
        <h3 className="serif">The spine of the story</h3>
      </div>

      <div className="outline-grid">
        {OUTLINE_FIELDS.map((field) => (
          <div key={field.key} className="field outline-row">
            <label className="label" htmlFor={`outline-${field.key}`}>
              {field.label}
            </label>
            <AutoTextarea
              id={`outline-${field.key}`}
              className="textarea"
              rows={2}
              value={plot_outline[field.key]}
              onChange={(event) => {
                const value = event.target.value;
                update((next) => {
                  next.plot_outline[field.key] = value;
                });
              }}
              disabled={locked}
            />
            <p className="hint">{field.hint}</p>
          </div>
        ))}
      </div>

      <div className="list-editor">
        <div className="list-editor-head">
          <div>
            <h3 className="serif">Subplots</h3>
            <p className="hint">Secondary arcs woven alongside the main plot.</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={addSubplot} disabled={locked || plot_outline.subplots.length >= 10}>
            <Plus size={14} aria-hidden /> Add subplot
          </button>
        </div>
        {plot_outline.subplots.length === 0 ? (
          <p className="list-empty">No subplots yet. Optional, but they add texture between the main turns.</p>
        ) : (
          <div className="list-editor-rows">
            {plot_outline.subplots.map((subplot, index) => (
              <div key={index} className="subplot-row">
                <input
                  className="input"
                  value={subplot.title}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.plot_outline.subplots[index].title = value;
                    });
                  }}
                  placeholder="Subplot title"
                  aria-label={`Subplot ${index + 1} title`}
                  disabled={locked}
                />
                <AutoTextarea
                  className="textarea"
                  rows={2}
                  value={subplot.description}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.plot_outline.subplots[index].description = value;
                    });
                  }}
                  placeholder="What it follows, and how it collides with the main plot"
                  aria-label={`Subplot ${index + 1} description`}
                  disabled={locked}
                />
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  onClick={() =>
                    update((next) => {
                      next.plot_outline.subplots.splice(index, 1);
                    })
                  }
                  disabled={locked}
                  aria-label={`Remove subplot ${index + 1}`}
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="list-editor">
        <div className="list-editor-head">
          <div>
            <h3 className="serif">Chekhov’s guns</h3>
            <p className="hint">Details planted early that must pay off later. The auditor watches for them.</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={addGun} disabled={locked || plot_outline.chekhovs_guns.length >= 15}>
            <Plus size={14} aria-hidden /> Add detail
          </button>
        </div>
        {plot_outline.chekhovs_guns.length === 0 ? (
          <p className="list-empty">No planted details yet. Add an object, habit, or line that returns with weight.</p>
        ) : (
          <div className="list-editor-rows">
            {plot_outline.chekhovs_guns.map((gun, index) => (
              <div key={index} className="gun-row">
                <input
                  className="input"
                  value={gun.item}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.plot_outline.chekhovs_guns[index].item = value;
                    });
                  }}
                  placeholder="Item or detail"
                  aria-label={`Chekhov item ${index + 1}`}
                  disabled={locked}
                />
                <AutoTextarea
                  className="textarea"
                  rows={2}
                  value={gun.setup}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.plot_outline.chekhovs_guns[index].setup = value;
                    });
                  }}
                  placeholder="How and where it is planted"
                  aria-label={`Chekhov setup ${index + 1}`}
                  disabled={locked}
                />
                <AutoTextarea
                  className="textarea"
                  rows={2}
                  value={gun.payoff}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.plot_outline.chekhovs_guns[index].payoff = value;
                    });
                  }}
                  placeholder="How and where it pays off"
                  aria-label={`Chekhov payoff ${index + 1}`}
                  disabled={locked}
                />
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  onClick={() =>
                    update((next) => {
                      next.plot_outline.chekhovs_guns.splice(index, 1);
                    })
                  }
                  disabled={locked}
                  aria-label={`Remove Chekhov detail ${index + 1}`}
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
