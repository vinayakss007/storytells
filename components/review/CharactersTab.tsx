'use client';

import { useState } from 'react';
import { Plus, Trash2, UserRound } from 'lucide-react';
import type { CharacterRole } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AutoTextarea } from './AutoTextarea';
import type { DraftState } from './types';

const ROLE_LABEL: Record<CharacterRole, string> = {
  protagonist: 'Protagonist',
  antagonist: 'Antagonist',
  supporting: 'Supporting',
};

const CHARACTER_TEXT_FIELDS: Array<{
  key: keyof Pick<
    DraftState['characters'][number],
    'personality' | 'core_desire' | 'fatal_flaw' | 'secret' | 'voice_and_speech_pattern'
  >;
  label: string;
  hint: string;
  rows: number;
}> = [
  { key: 'personality', label: 'Personality', hint: 'How they behave under pressure.', rows: 3 },
  { key: 'core_desire', label: 'Core desire', hint: 'What they want, and why they cannot let it go.', rows: 3 },
  { key: 'fatal_flaw', label: 'Fatal flaw', hint: 'The habit or blind spot that costs them.', rows: 3 },
  { key: 'secret', label: 'Secret', hint: 'What they hide, and from whom.', rows: 3 },
  { key: 'voice_and_speech_pattern', label: 'Voice & speech pattern', hint: 'Rhythm, vocabulary, verbal tics. Keeps dialogue distinct.', rows: 3 },
];

const ARC_FIELDS: Array<{
  key: keyof Pick<DraftState['characters'][number], 'arc_beginning' | 'arc_turning_point' | 'arc_climax' | 'arc_resolution'>;
  label: string;
  hint: string;
}> = [
  { key: 'arc_beginning', label: 'Beginning', hint: 'Who they are when the story opens.' },
  { key: 'arc_turning_point', label: 'Turning point', hint: 'What breaks their old way of coping.' },
  { key: 'arc_climax', label: 'Climax', hint: 'The choice that proves who they have become.' },
  { key: 'arc_resolution', label: 'Resolution', hint: 'Who they are when the dust settles.' },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function CharactersTab({
  draft,
  locked,
  update,
  onError,
}: {
  draft: DraftState;
  locked: boolean;
  update: (mutator: (next: DraftState) => void) => void;
  onError: (message: string) => void;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const characters = draft.characters;
  const index = Math.max(0, Math.min(selectedIndex, characters.length - 1));
  const character = characters[index];
  if (!character) return null;

  const others = characters.filter((_, i) => i !== index);

  const renameCharacter = (rawName: string) => {
    update((next) => {
      const target = next.characters[index];
      const oldKey = target.name.trim().toLowerCase();
      const oldName = target.name;
      target.name = rawName;
      if (!oldKey) return;
      next.characters.forEach((other, otherIndex) => {
        if (otherIndex === index) return;
        other.relationships.forEach((rel) => {
          if (rel.name.trim().toLowerCase() === oldKey) rel.name = rawName;
        });
      });
      next.chapter_beats.forEach((beat) => {
        if (beat.pov_character.trim().toLowerCase() === oldKey) beat.pov_character = rawName;
      });
      void oldName;
    });
  };

  const addCharacter = () => {
    if (locked) return;
    if (characters.length >= 12) {
      onError('A cast can hold at most 12 characters.');
      return;
    }
    const taken = new Set(characters.map((c) => c.name.trim().toLowerCase()));
    let name = 'New Character';
    let suffix = 2;
    while (taken.has(name.toLowerCase())) {
      name = `New Character ${suffix}`;
      suffix += 1;
    }
    const newIndex = characters.length;
    update((next) => {
      next.characters.push({
        name,
        role: 'supporting',
        personality: 'To be defined.',
        core_desire: 'To be defined.',
        fatal_flaw: 'To be defined.',
        secret: 'To be defined.',
        voice_and_speech_pattern: 'To be defined.',
        arc_beginning: 'To be defined.',
        arc_turning_point: 'To be defined.',
        arc_climax: 'To be defined.',
        arc_resolution: 'To be defined.',
        relationships: [],
      });
    });
    setSelectedIndex(newIndex);
  };

  const removeCharacter = () => {
    if (locked) return;
    if (characters.length <= 2) {
      onError('A cast needs at least two characters.');
      return;
    }
    if (character.role === 'protagonist' && characters.filter((c) => c.role === 'protagonist').length <= 1) {
      onError(`${character.name} is the only protagonist. Make another character the protagonist first.`);
      return;
    }
    const povChapters = draft.chapter_beats.filter(
      (beat) => beat.pov_character.trim().toLowerCase() === character.name.trim().toLowerCase(),
    );
    if (povChapters.length > 0) {
      onError(
        `${character.name} is the point of view for Chapter${povChapters.length > 1 ? 's' : ''} ${povChapters
          .map((b) => b.chapter_number)
          .join(', ')}. Reassign those chapters in Chapter Beats first.`,
      );
      return;
    }
    const referrers = characters.filter(
      (c, i) =>
        i !== index &&
        c.relationships.some((rel) => rel.name.trim().toLowerCase() === character.name.trim().toLowerCase()),
    );
    if (referrers.length > 0) {
      onError(`Remove relationships that mention ${character.name} from ${referrers.map((c) => c.name).join(', ')} first.`);
      return;
    }
    update((next) => {
      next.characters.splice(index, 1);
    });
    setSelectedIndex(Math.max(0, Math.min(index, characters.length - 2)));
  };

  return (
    <div className="review-tab-panel">
      <div className="tab-intro">
        <div>
          <h2 className="serif">Characters</h2>
          <p>Distinct voices, clear wants, and a four-stage arc for everyone the story leans on.</p>
        </div>
      </div>

      <div className="character-editor-grid">
        <aside className="char-roster" aria-label="Cast list">
          <div className="char-roster-head">
            <span className="eyebrow">Cast · {characters.length}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addCharacter} disabled={locked || characters.length >= 12}>
              <Plus size={14} aria-hidden /> Add
            </button>
          </div>
          <div className="char-roster-list">
            {characters.map((item, i) => {
              const povCount = draft.chapter_beats.filter(
                (beat) => beat.pov_character.trim().toLowerCase() === item.name.trim().toLowerCase(),
              ).length;
              return (
                <button
                  key={item.id || `new-${i}`}
                  type="button"
                  className={cn('char-card', i === index && 'active')}
                  onClick={() => setSelectedIndex(i)}
                  aria-pressed={i === index}
                >
                  <span className={`char-avatar role-${item.role}`}>{initials(item.name)}</span>
                  <span className="char-card-body">
                    <strong>{item.name || 'Unnamed character'}</strong>
                    <span>
                      {ROLE_LABEL[item.role]}
                      {povCount > 0 ? ` · POV in ${povCount} ch.` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="char-editor">
          <div className="char-editor-head">
            <div className="field">
              <label className="label" htmlFor="char-name">
                Name
              </label>
              <input
                id="char-name"
                className="input input-title"
                value={character.name}
                onChange={(event) => renameCharacter(event.target.value)}
                disabled={locked}
                maxLength={120}
                autoComplete="off"
              />
              <p className="hint">Renaming updates beat POVs and relationship links automatically.</p>
            </div>
            <div className="field char-role-field">
              <label className="label" htmlFor="char-role">
                Role
              </label>
              <select
                id="char-role"
                className="select"
                value={character.role}
                onChange={(event) => {
                  const value = event.target.value as CharacterRole;
                  update((next) => {
                    next.characters[index].role = value;
                  });
                }}
                disabled={locked}
              >
                <option value="protagonist">Protagonist</option>
                <option value="antagonist">Antagonist</option>
                <option value="supporting">Supporting</option>
              </select>
              {!locked ? (
                <button type="button" className="btn btn-ghost btn-sm char-remove-btn" onClick={removeCharacter}>
                  <Trash2 size={14} aria-hidden /> Remove from cast
                </button>
              ) : null}
            </div>
          </div>

          <div className="char-field-grid">
            {CHARACTER_TEXT_FIELDS.slice(0, 4).map((field) => (
              <div key={field.key} className="field">
                <label className="label" htmlFor={`char-${field.key}`}>
                  {field.label}
                </label>
                <AutoTextarea
                  id={`char-${field.key}`}
                  className="textarea"
                  rows={field.rows}
                  value={character[field.key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.characters[index][field.key] = value;
                    });
                  }}
                  disabled={locked}
                />
                <p className="hint">{field.hint}</p>
              </div>
            ))}
          </div>

          <div className="field">
            <label className="label" htmlFor="char-voice_and_speech_pattern">
              Voice &amp; speech pattern
            </label>
            <AutoTextarea
              id="char-voice_and_speech_pattern"
              className="textarea"
              rows={3}
              value={character.voice_and_speech_pattern}
              onChange={(event) => {
                const value = event.target.value;
                update((next) => {
                  next.characters[index].voice_and_speech_pattern = value;
                });
              }}
              disabled={locked}
            />
            <p className="hint">Rhythm, vocabulary, verbal tics. Keeps dialogue distinct on the page.</p>
          </div>

          <div className="section-divider section-divider-tight">
            <span className="eyebrow">Four-stage arc</span>
            <h3 className="serif">How {character.name.trim().split(/\s+/)[0] || 'this character'} changes</h3>
          </div>
          <div className="arc-grid">
            {ARC_FIELDS.map((field, arcIndex) => (
              <div key={field.key} className="field arc-field">
                <label className="label" htmlFor={`char-${field.key}`}>
                  <span className="arc-step">{arcIndex + 1}</span> {field.label}
                </label>
                <AutoTextarea
                  id={`char-${field.key}`}
                  className="textarea"
                  rows={3}
                  value={character[field.key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    update((next) => {
                      next.characters[index][field.key] = value;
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
                <h3 className="serif">Relationships</h3>
                <p className="hint">How {character.name || 'this character'} sees the rest of the cast.</p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={locked || others.length === 0 || character.relationships.length >= 20}
                onClick={() => {
                  update((next) => {
                    next.characters[index].relationships.push({
                      name: others[0]?.name || '',
                      relationship: '',
                    });
                  });
                }}
              >
                <Plus size={14} aria-hidden /> Add relationship
              </button>
            </div>
            {character.relationships.length === 0 ? (
              <p className="list-empty">
                <UserRound size={14} aria-hidden /> No relationships listed yet. Add at least one strong tie or rivalry.
              </p>
            ) : (
              <div className="relationship-rows">
                {character.relationships.map((rel, relIndex) => {
                  const options = others.map((c) => c.name);
                  const hasCurrent = options.some((name) => name.trim().toLowerCase() === rel.name.trim().toLowerCase());
                  return (
                    <div key={relIndex} className="relationship-row">
                      <select
                        className="select"
                        value={rel.name}
                        onChange={(event) => {
                          const value = event.target.value;
                          update((next) => {
                            next.characters[index].relationships[relIndex].name = value;
                          });
                        }}
                        disabled={locked}
                        aria-label={`Relationship ${relIndex + 1} character`}
                      >
                        {!hasCurrent ? <option value={rel.name}>{rel.name || 'Choose a character'}</option> : null}
                        {options.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input"
                        value={rel.relationship}
                        onChange={(event) => {
                          const value = event.target.value;
                          update((next) => {
                            next.characters[index].relationships[relIndex].relationship = value;
                          });
                        }}
                        placeholder="e.g. Estranged mentor, wary of her ambition"
                        disabled={locked}
                        aria-label={`Relationship ${relIndex + 1} description`}
                      />
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        onClick={() => {
                          update((next) => {
                            next.characters[index].relationships.splice(relIndex, 1);
                          });
                        }}
                        disabled={locked}
                        aria-label={`Remove relationship ${relIndex + 1}`}
                      >
                        <Trash2 size={15} aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
