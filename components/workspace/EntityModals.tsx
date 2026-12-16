'use client';

import { useEffect, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { Character, LoreCategory, LoreEntry, PlotThread, ThreadStatus } from '@/lib/types';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { StatusBadge } from '@/components/StatusBadge';

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function clampInt(raw: string | number, min: number, max: number): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

// ---------------------------------------------------------------------------
// Character live-state modal
// ---------------------------------------------------------------------------

export interface CharacterLivePatch {
  currentLocation: string;
  currentPhysicalState: string;
  currentEmotionalState: string;
  currentKnowledge: string[];
  inventory: string[];
  isAlive: boolean;
}

export function CharacterEditModal({
  open,
  character,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  character: Character | null;
  busy: boolean;
  onClose: () => void;
  onSave: (patch: CharacterLivePatch) => void;
}) {
  const [location, setLocation] = useState('');
  const [physical, setPhysical] = useState('');
  const [emotional, setEmotional] = useState('');
  const [inventoryText, setInventoryText] = useState('');
  const [knowledgeText, setKnowledgeText] = useState('');
  const [isAlive, setIsAlive] = useState(true);

  useEffect(() => {
    if (!open || !character) return;
    setLocation(character.currentLocation);
    setPhysical(character.currentPhysicalState);
    setEmotional(character.currentEmotionalState);
    setInventoryText(character.inventory.join('\n'));
    setKnowledgeText(character.currentKnowledge.join('\n'));
    setIsAlive(character.isAlive);
    // Reset only when a different character or a newly saved state is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, character?.id, character?.updatedAt]);

  return (
    <Modal
      open={open}
      onClose={() => (!busy ? onClose() : undefined)}
      title={character ? `Live state · ${character.name}` : 'Live state'}
      subtitle="Changes apply to every chapter prompt from the next chapter onward."
      busy={busy}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              onSave({
                currentLocation: location.trim(),
                currentPhysicalState: physical.trim(),
                currentEmotionalState: emotional.trim(),
                inventory: splitLines(inventoryText),
                currentKnowledge: splitLines(knowledgeText),
                isAlive,
              })
            }
          >
            {busy ? <Spinner size={15} /> : <Check size={15} aria-hidden />} Save live state
          </button>
        </>
      }
    >
      {character ? (
        <div className="entity-form">
          <div className="entity-summary-row">
            <StatusBadge status={character.role} />
            {!character.isAlive ? <span className="badge badge-neutral">Deceased</span> : null}
            <span className="hint">Name and blueprint fields are locked after approval.</span>
          </div>

          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="cm-location">
                Current location
              </label>
              <input
                id="cm-location"
                className="input"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Where they are right now"
                disabled={busy}
              />
            </div>
            <div className="field">
              <span className="label">Alive?</span>
              <label className="check-row" htmlFor="cm-alive">
                <input
                  id="cm-alive"
                  type="checkbox"
                  checked={isAlive}
                  onChange={(event) => setIsAlive(event.target.checked)}
                  disabled={busy}
                />
                <span>Character is alive in the current timeline</span>
              </label>
              <p className="hint">Uncheck to mark them deceased in story memory.</p>
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="cm-physical">
              Current physical state
            </label>
            <textarea
              id="cm-physical"
              className="textarea"
              rows={2}
              value={physical}
              onChange={(event) => setPhysical(event.target.value)}
              placeholder="Injuries, exhaustion, clothing, visible condition"
              disabled={busy}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="cm-emotional">
              Current emotional state
            </label>
            <textarea
              id="cm-emotional"
              className="textarea"
              rows={2}
              value={emotional}
              onChange={(event) => setEmotional(event.target.value)}
              placeholder="Mood, fears, loyalties under strain"
              disabled={busy}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="cm-inventory">
                Inventory <span className="label-optional">one item per line</span>
              </label>
              <textarea
                id="cm-inventory"
                className="textarea"
                rows={4}
                value={inventoryText}
                onChange={(event) => setInventoryText(event.target.value)}
                placeholder="Brass token&#10;Archive key"
                disabled={busy}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="cm-knowledge">
                Current knowledge <span className="label-optional">one fact per line</span>
              </label>
              <textarea
                id="cm-knowledge"
                className="textarea"
                rows={4}
                value={knowledgeText}
                onChange={(event) => setKnowledgeText(event.target.value)}
                placeholder="Knows the treaty was forged&#10;Suspects Ilse copied the ledger"
                disabled={busy}
              />
              <p className="hint">Characters may only act on facts listed here or witnessed on the page.</p>
            </div>
          </div>

          <details className="modal-extra">
            <summary>Blueprint facts for {character.name.split(/\s+/)[0]}</summary>
            <dl className="modal-extra-dl">
              <div>
                <dt>Personality</dt>
                <dd>{character.personality}</dd>
              </div>
              <div>
                <dt>Core desire</dt>
                <dd>{character.coreDesire}</dd>
              </div>
              <div>
                <dt>Fatal flaw</dt>
                <dd>{character.fatalFlaw}</dd>
              </div>
              <div>
                <dt>Secret</dt>
                <dd>{character.secret}</dd>
              </div>
              <div>
                <dt>Arc · Beginning</dt>
                <dd>{character.arcBeginning}</dd>
              </div>
              <div>
                <dt>Arc · Turning point</dt>
                <dd>{character.arcTurningPoint}</dd>
              </div>
              <div>
                <dt>Arc · Climax</dt>
                <dd>{character.arcClimax}</dd>
              </div>
              <div>
                <dt>Arc · Resolution</dt>
                <dd>{character.arcResolution}</dd>
              </div>
            </dl>
          </details>
        </div>
      ) : null}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Plot thread modal
// ---------------------------------------------------------------------------

export interface ThreadPayload {
  title: string;
  description: string;
  targetResolutionChapter: number | null;
  introducedInChapter?: number;
  status?: ThreadStatus;
}

export function ThreadModal({
  open,
  thread,
  targetChapters,
  defaultIntro,
  busy,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  thread: PlotThread | null;
  targetChapters: number;
  defaultIntro: number;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: ThreadPayload) => void;
  onDelete: (thread: PlotThread) => void;
}) {
  const isNew = !thread;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState('');
  const [intro, setIntro] = useState(1);
  const [status, setStatus] = useState<ThreadStatus>('open');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (thread) {
      setTitle(thread.title);
      setDescription(thread.description);
      setTarget(thread.targetResolutionChapter ? String(thread.targetResolutionChapter) : '');
      setIntro(thread.introducedInChapter);
      setStatus(thread.status);
    } else {
      setTitle('New plot thread');
      setDescription('');
      setTarget('');
      setIntro(clampInt(defaultIntro, 1, targetChapters));
      setStatus('open');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, thread?.id, thread?.updatedAt, defaultIntro, targetChapters]);

  const buildPayload = (): ThreadPayload => {
    const payload: ThreadPayload = {
      title: title.trim(),
      description: description.trim(),
      targetResolutionChapter: target.trim() === '' ? null : clampInt(target, 1, targetChapters),
    };
    if (isNew) payload.introducedInChapter = clampInt(intro, 1, targetChapters);
    else payload.status = status;
    return payload;
  };

  return (
    <Modal
      open={open}
      onClose={() => (!busy ? onClose() : undefined)}
      title={isNew ? 'Add plot thread' : 'Edit plot thread'}
      subtitle={isNew ? 'Plant a mystery, promise, or conflict for the story to track.' : thread?.title}
      busy={busy}
      size="md"
      footer={
        <>
          {!isNew && thread ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm modal-foot-danger"
              disabled={busy}
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                onDelete(thread);
              }}
            >
              <Trash2 size={14} aria-hidden /> {confirmDelete ? 'Click again to delete' : 'Delete thread'}
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onSave(buildPayload())}>
            {busy ? <Spinner size={15} /> : <Check size={15} aria-hidden />} {isNew ? 'Add thread' : 'Save thread'}
          </button>
        </>
      }
    >
      <div className="entity-form">
        <div className="field">
          <label className="label" htmlFor="tm-title">
            Title
          </label>
          <input
            id="tm-title"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={240}
            disabled={busy}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="tm-description">
            Description
          </label>
          <textarea
            id="tm-description"
            className="textarea"
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What question does this thread plant, and what happens if it is never answered?"
            disabled={busy}
          />
        </div>
        <div className="field-row">
          {isNew ? (
            <div className="field">
              <label className="label" htmlFor="tm-intro">
                Introduced in chapter
              </label>
              <input
                id="tm-intro"
                className="input"
                type="number"
                min={1}
                max={targetChapters}
                value={intro}
                onChange={(event) => setIntro(clampInt(event.target.value, 1, targetChapters))}
                disabled={busy}
              />
              <p className="hint">Chapters 1 to {targetChapters}.</p>
            </div>
          ) : (
            <div className="field">
              <span className="label">Introduced in chapter</span>
              <div className="static-chip">Chapter {thread?.introducedInChapter ?? '—'}</div>
            </div>
          )}
          <div className="field">
            <label className="label" htmlFor="tm-target">
              Target resolution chapter <span className="label-optional">optional</span>
            </label>
            <input
              id="tm-target"
              className="input"
              type="number"
              min={isNew ? intro : thread?.introducedInChapter ?? 1}
              max={targetChapters}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="No target yet"
              disabled={busy}
            />
          </div>
        </div>
        {!isNew ? (
          <div className="field">
            <label className="label" htmlFor="tm-status">
              Status
            </label>
            <select
              id="tm-status"
              className="select"
              value={status}
              onChange={(event) => setStatus(event.target.value as ThreadStatus)}
              disabled={busy}
            >
              <option value="open">Open — planted and waiting</option>
              <option value="escalating">Escalating — pressure is rising</option>
              <option value="resolved">Resolved — paid off</option>
            </select>
            <p className="hint">
              Changing status here updates the tracker. Marking a thread resolved records the latest completed chapter as its
              resolution point.
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Lore modal
// ---------------------------------------------------------------------------

export interface LorePayload {
  category: LoreCategory;
  title: string;
  details: string;
  firstIntroducedChapter: number | null;
}

const LORE_CATEGORIES: Array<{ value: LoreCategory; label: string }> = [
  { value: 'fact', label: 'Fact — a truth about the world or history' },
  { value: 'object', label: 'Object — a token, weapon, letter, or artifact' },
  { value: 'event', label: 'Event — something that happened in the story' },
  { value: 'location', label: 'Location — a place characters can go' },
  { value: 'rule', label: 'Rule — a law of magic, tech, or society' },
];

export function LoreModal({
  open,
  lore,
  targetChapters,
  defaultChapter,
  busy,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  lore: LoreEntry | null;
  targetChapters: number;
  defaultChapter: number | null;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: LorePayload) => void;
  onDelete: (lore: LoreEntry) => void;
}) {
  const isNew = !lore;
  const [category, setCategory] = useState<LoreCategory>('fact');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [chapterText, setChapterText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (lore) {
      setCategory(lore.category);
      setTitle(lore.title);
      setDetails(lore.details);
      setChapterText(lore.firstIntroducedChapter ? String(lore.firstIntroducedChapter) : '');
    } else {
      setCategory('fact');
      setTitle('');
      setDetails('');
      setChapterText(defaultChapter ? String(defaultChapter) : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lore?.id, lore?.updatedAt, defaultChapter]);

  return (
    <Modal
      open={open}
      onClose={() => (!busy ? onClose() : undefined)}
      title={isNew ? 'Add lore entry' : 'Edit lore entry'}
      subtitle={isNew ? 'Anything future chapters should remember about this world.' : lore?.title}
      busy={busy}
      size="md"
      footer={
        <>
          {!isNew && lore ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm modal-foot-danger"
              disabled={busy}
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                onDelete(lore);
              }}
            >
              <Trash2 size={14} aria-hidden /> {confirmDelete ? 'Click again to delete' : 'Delete entry'}
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              onSave({
                category,
                title: title.trim(),
                details: details.trim(),
                firstIntroducedChapter: chapterText.trim() === '' ? null : clampInt(chapterText, 1, Math.max(1, targetChapters)),
              })
            }
          >
            {busy ? <Spinner size={15} /> : <Check size={15} aria-hidden />} {isNew ? 'Add lore' : 'Save entry'}
          </button>
        </>
      }
    >
      <div className="entity-form">
        <div className="field">
          <label className="label" htmlFor="lm-category">
            Category
          </label>
          <select
            id="lm-category"
            className="select"
            value={category}
            onChange={(event) => setCategory(event.target.value as LoreCategory)}
            disabled={busy}
          >
            {LORE_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="lm-title">
            Title
          </label>
          <input
            id="lm-title"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. The Glass Archive"
            maxLength={240}
            disabled={busy}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="lm-details">
            Details
          </label>
          <textarea
            id="lm-details"
            className="textarea"
            rows={5}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            placeholder="What should later chapters know about this?"
            disabled={busy}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="lm-chapter">
            First introduced in chapter <span className="label-optional">optional</span>
          </label>
          <input
            id="lm-chapter"
            className="input"
            type="number"
            min={1}
            max={Math.max(1, targetChapters)}
            value={chapterText}
            onChange={(event) => setChapterText(event.target.value)}
            placeholder="Leave blank if not yet seen in prose"
            disabled={busy}
          />
          <p className="hint">Helps the context injector include this entry when it becomes relevant.</p>
        </div>
      </div>
    </Modal>
  );
}
