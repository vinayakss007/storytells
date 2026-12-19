'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorSelection, EditorState, Transaction } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  keymap,
  placeholder,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';

export interface ManuscriptEditorHandle {
  /** Wrap the current selection with markdown markers, or insert a placeholder. */
  formatSelection(before: string, after: string, placeholderText: string): void;
  /** Insert a markdown scene break at the cursor. */
  insertSceneBreak(): void;
  /** Replace a range of characters and put the cursor after the new text. */
  replaceRange(start: number, end: number, text: string): void;
  /** Select a range and scroll it into view. */
  revealRange(from: number, to: number): void;
}

interface ManuscriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSelectionChange?: (range: { start: number; end: number }) => void;
  disabled?: boolean;
  readOnly?: boolean;
  ariaLabel: string;
  placeholderText?: string;
}

/**
 * Markdown prose editor built on CodeMirror 6 (MIT license, open source).
 * Gives line wrapping, undo/redo, markdown highlighting, and Ctrl/Cmd+F search
 * and replace, while the chapter stays stored as plain Markdown.
 */
export const ManuscriptEditor = forwardRef<ManuscriptEditorHandle, ManuscriptEditorProps>(function ManuscriptEditor(
  { value, onChange, onSelectionChange, disabled = false, readOnly = false, ariaLabel, placeholderText = '' },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const readOnlyCompartment = useRef(new Compartment()).current;
  const onChangeRef = useRef(onChange);
  const onSelectionRef = useRef(onSelectionChange);
  const disabledRef = useRef(disabled || readOnly);
  const initialValueRef = useRef(value);
  const initialTextRef = useRef({ ariaLabel, placeholderText });

  onChangeRef.current = onChange;
  onSelectionRef.current = onSelectionChange;
  disabledRef.current = disabled || readOnly;

  const clamp = (pos: number, length: number) => Math.max(0, Math.min(Math.round(pos) || 0, length));

  useImperativeHandle(
    ref,
    () => ({
      formatSelection(before, after, placeholderTextValue) {
        const view = viewRef.current;
        if (!view || disabledRef.current) return;
        const { from, to } = view.state.selection.main;
        const chosen = view.state.sliceDoc(from, to) || placeholderTextValue;
        const insert = before + chosen + after;
        const start = from + before.length;
        view.dispatch({
          changes: { from, to, insert },
          selection: EditorSelection.range(start, start + chosen.length),
          scrollIntoView: true,
        });
        view.focus();
      },
      insertSceneBreak() {
        const view = viewRef.current;
        if (!view || disabledRef.current) return;
        const { from, to } = view.state.selection.main;
        const insert = '\n\n* * *\n\n';
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      replaceRange(start, end, text) {
        const view = viewRef.current;
        if (!view) return;
        const length = view.state.doc.length;
        const from = clamp(start, length);
        const to = Math.max(from, clamp(end, length));
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: from + text.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      revealRange(from, to) {
        const view = viewRef.current;
        if (!view) return;
        const length = view.state.doc.length;
        const start = clamp(from, length);
        const end = Math.max(start, clamp(to, length));
        view.dispatch({
          selection: EditorSelection.range(start, end),
          scrollIntoView: true,
        });
        view.focus();
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Mount the CodeMirror view once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const { ariaLabel: label, placeholderText: hint } = initialTextRef.current;

    const updateListener = EditorView.updateListener.of((update: ViewUpdate) => {
      if (update.docChanged) {
        onChangeRef.current(update.state.doc.toString());
      }
      if (update.selectionSet || update.docChanged) {
        const main = update.state.selection.main;
        onSelectionRef.current?.({ start: main.from, end: main.to });
      }
    });

    const state = EditorState.create({
      doc: initialValueRef.current,
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        EditorView.lineWrapping,
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        placeholder(hint),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.contentAttributes.of({
          spellcheck: 'true',
          autocorrect: 'on',
          autocapitalize: 'sentences',
          'aria-label': label,
          'aria-multiline': 'true',
        }),
        readOnlyCompartment.of([
          EditorState.readOnly.of(Boolean(disabledRef.current)),
          EditorView.editable.of(!disabledRef.current),
        ]),
        updateListener,
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; later changes go through effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external content changes (chapter load, inline AI result, restore) into the view.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      // Server updates (chapter load, inline edit, restore) must not become undo steps.
      annotations: Transaction.addToHistory.of(false),
    });
  }, [value]);

  // Toggle read-only when a job runs, a chapter streams, or a save is in flight.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const locked = disabled || readOnly;
    view.dispatch({
      effects: readOnlyCompartment.reconfigure([
        EditorState.readOnly.of(Boolean(locked)),
        EditorView.editable.of(!locked),
      ]),
    });
  }, [disabled, readOnly, readOnlyCompartment]);

  return <div className="manuscript-editor" data-locked={disabled || readOnly ? 'true' : 'false'} ref={hostRef} />;
});
