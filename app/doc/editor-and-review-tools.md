# Storyloom — Editor and Free Review Tools

This document covers the open-source editor and the offline review tools added to the workspace.

## Open-source editor

The center editor is now **CodeMirror 6**.

- License: MIT, open source.
- The chapter still stores plain Markdown.
- The editor gives:
  - line wrapping
  - markdown highlighting
  - undo and redo
  - browser spellcheck
  - Ctrl/Cmd+F find and replace
  - toolbar formatting
  - scene break insertion
  - inline AI selection edits

The editor is a controlled component. The app passes the current value in, and the editor reports changes back. Toolbar actions and inline AI edits use the editor handle instead of touching the textarea directly.

The editor also has a read-only lock. It turns on while a job runs, a chapter streams, or a save is in flight.

## Free review tools

The workspace has a new **Review** tab in the right sidebar.

- These tools run in the browser.
- They need no API key.
- They make no AI call.
- The text stays on the machine.

The Review tab checks the current editor text, including unsaved changes. It reports:

- total words
- total characters
- sentence count
- paragraph count
- dialogue word count
- reading time in minutes
- average words per sentence
- Flesch reading ease score
- grade level
- readability label
- long sentences
- possible passive voice
- clichés
- spacing and punctuation issues
- repeated words
- adverbs
- filter words

Each flag has a **Show in editor** link. That link selects the passage in the editor and scrolls it into view.

## Files

| File | Purpose |
| --- | --- |
| `components/workspace/ManuscriptEditor.tsx` | CodeMirror 6 editor wrapper with toolbar and inline-edit support |
| `components/workspace/CenterEditor.tsx` | Main editor pane, uses ManuscriptEditor and handles jump requests |
| `lib/review.ts` | Offline review and readability analysis |
| `components/workspace/MemoryInspector.tsx` | Review tab, score card, issue rows, word chips |
| `app/projects/[id]/page.tsx` | Passes draft content and jump requests to the editor and inspector |
| `app/styles/workspace-center.css` | CodeMirror editor styles |
| `app/styles/workspace-right.css` | Review tab styles |
| `README.md` | Project docs, editor and review tools section |

## Notes

- The editor is open source. The review tools are free and offline.
- Do not rely on this doc for the full editor feature set. Use the app and the README for that.
