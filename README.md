# Storyloom — AI Novel Studio

Storyloom is a full-stack AI novel writer. It plans a complete blueprint, writes chapters one at a time with a persistent story memory, audits continuity, fixes critical issues, and exports a finished manuscript. Every character state, clue, injury, secret, and plot thread is stored in a relational database and injected into the next chapter, so the story stays consistent from Chapter 1 to the finale.

The app works with OpenAI-compatible APIs, Anthropic, local Ollama, a custom OpenAI-compatible endpoint, or the built-in offline **Demo writer**.

---

## Feature summary

- **Project Setup Wizard** — genre and sub-genre, tone presets, POV, tense, length presets (Novella 10 / Novel 25 / Epic 50) or any custom 3–100 chapters, words per chapter, premise with **AI Brainstorm Premise**, and a full review screen before writing begins.
- **Blueprint Review & Edit** — edit the Story Bible, plot outline, characters, four-stage arcs, plot threads, and every chapter beat. Save changes, regenerate the blueprint before writing, or press **Auto-Approve & Start**.
- **Write Next Chapter** — streams prose live over Server-Sent Events (SSE), then runs the continuity audit, any required rewrite, and memory extraction.
- **Auto-Write Entire Novel** — background job queue that writes every remaining chapter. Includes **Pause**, **Resume**, and **Stop**, live progress, token counts, and estimated cost.
- **Regenerate, Edit, and Restore** — regenerate any chapter, edit prose manually, or restore an earlier version. Story memory is rolled back and re-extracted from that chapter onward so later chapters stay consistent.
- **Three-pane Author Workspace**
  - **Left:** chapter list with status badges, Story Bible editor, Character roster with live states and arc progress, Plot Thread tracker, Lore Wiki.
  - **Center:** Markdown/Rich-text editor with a live word count, preview mode, formatting tools, and inline AI selection tools (Rewrite, Expand Scene, Deepen Dialogue, Fix Pacing, Change Tone).
  - **Right:** Live Memory Inspector with the exact context injected for the chapter, the extracted memory diff, the continuity audit report, and version history.
- **Export Engine** — compile the full manuscript to DOCX, EPUB, PDF, or Markdown (title page, table of contents, formatted chapter headings). Export the Story Bible and Character Dossier as JSON, PDF, or DOCX.
- **Responsive UI** — the workspace becomes mobile drawers on narrow screens.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript 5 |
| Styling | Hand-written CSS split under `app/styles/` |
| Database | SQLite through Node's built-in `node:sqlite` (`DatabaseSync`) — no native build step |
| Validation | Zod 4 |
| AI SDKs | Direct `fetch` calls (no vendor SDK required) |
| Export | `docx`, `jszip` (EPUB), `pdfkit` |
| Icons | `lucide-react` |
| Markdown | `react-markdown`, `remark-gfm` |

**Requirements:** Node.js **22.5 or newer** (for `node:sqlite`) and npm. Tested on Node 24.

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Optional: create a local environment file
cp .env.example .env.local
#    The app runs without any keys using the offline Demo writer.

# 3. Start the development server (binds 0.0.0.0:3002)
npm run dev
```

Open **http://localhost:3002**.

No database setup is needed. On first request Storyloom creates `data/storyloom.db` and runs migrations automatically.

### Production build

```bash
npm run build
npm run start     # serves on 0.0.0.0:3002
```

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3002 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build on port 3002 |
| `npm run typecheck` | `tsc --noEmit` |

---

## AI providers and configuration

Provider keys are read **only on the server**. They are never stored in the database or sent to the browser. Choose the provider for each project in the wizard's **AI engine** section or in the model settings panel.

| Provider | Required environment variables | Notes |
| --- | --- | --- |
| `demo` | none | Offline deterministic story engine. No AI model is called. Cost is $0. Chapters are shorter (about 600–1,000 words) and prose is template-based. Use it to explore every screen and the full pipeline, or to develop without keys. |
| `openai` | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL` | OpenAI Chat Completions API. |
| `anthropic` | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_BASE_URL` | Anthropic Messages API. |
| `ollama` | optional `OLLAMA_BASE_URL` (default `http://localhost:11434`), optional `OLLAMA_API_KEY` | Local models. No key needed unless your endpoint is behind a proxy. |
| `custom` | `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_BASE_URL` | Any OpenAI-compatible endpoint (ModelArk, OpenRouter, LiteLLM, vLLM, etc.). Base URL may be entered in the UI when omitted from the environment. |

Other variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEFAULT_PROVIDER` | `demo` | Provider pre-selected for new projects. Falls back to `demo` if the selected provider has no key. |
| `DATABASE_PATH` | `./data/storyloom.db` | SQLite database file. Relative paths resolve from the project root. |

Model names for the blueprint, writing, auditing, memory, and inline-edit stages can be set per project in the wizard. Blueprint and memory temperatures are fixed at 0.3 and 0.2. Writing temperature is configurable in the 0.75–0.85 range (default 0.8). Audit temperature is 0.2.

**Demo writer caveat:** the Demo writer is an offline fallback, not an AI model. Its prose is assembled from templates, and chapters are shorter than the requested target. It still exercises the real pipeline: schema validation, streaming, audit reports, memory extraction, rollback/re-sync, jobs, and exports. Switch to a real provider for publishable prose.

---

## The four-stage pipeline

The pipeline lives in `lib/pipeline/` and `lib/llm/`. Prompts are in `lib/pipeline/prompts.ts`.

### Stage 1 — Master Blueprint Generator (once per project, temperature 0.3)

Turns the premise, genre, tone, POV, tense, and chapter count into strict JSON:

1. `story_bible` — world rules, magic/tech system, geography, factions/culture, themes, style guidelines.
2. `characters` — cast with roles, personality, desire, fatal flaw, secret, voice, relationships, and four-stage arcs (beginning, turning point, climax, resolution).
3. `plot_outline` — setup, inciting incident, rising action, midpoint twist, dark night of the soul, climax, resolution, subplots, and Chekhov's guns.
4. `chapter_beats` — one entry for every chapter from 1 to N with POV, timeline marker, 3–5 Goal/Conflict/Outcome beats, arc progression, threads advanced/resolved, and an ending hook.
5. `plot_threads` — open threads with introduced and target resolution chapters.

The generated blueprint is saved as a draft for review and editing. You can regenerate it before approval. Once a chapter is written, the blueprint locks.

### Stage 2 — Context Injector & Continuous Chapter Writer (per chapter, temperature 0.75–0.85)

Before writing Chapter N, `lib/pipeline/context.ts` assembles a deterministic packet from the database:

- Story Bible and style guidelines.
- Active characters (those appearing in Chapter N or referenced by its beats) with their **latest** persisted location, physical state, emotional state, inventory, knowledge, relationships, and arc stage.
- Rolling story memory: the chronological 150-word summaries of Chapters 1–N-1.
- Open plot threads and relevant lore entries.
- The exact final 600 words of Chapter N-1.
- Chapter N's beat sheet.

When writing normally, the stored packet is saved with the chapter so the Memory Inspector can show exactly what was injected. Previewing context for a chapter that has not been written yet builds the packet on the fly.

### Stage 3 — Continuity Auditor & Auto-Fixer (after Stage 2, temperature 0.2)

The auditor compares the new chapter against the Story Bible, character states, and rolling memory. It returns strict JSON with `passed` and an `issues` list (`critical` / `minor`; categories: `plot_hole`, `character_knowledge`, `timeline`, `world_rule`, `tone`; quote, explanation, suggested fix). If any critical issues exist, Storyloom performs a targeted rewrite pass on the affected passages and audits again (up to two passes), then finalizes the chapter.

Each audit report is stored on the chapter and shown in the Audit tab. Manual edits and version restores clear the old audit so the report never describes stale text.

### Stage 4 — Post-Chapter Memory Extractor (after the audit passes, temperature 0.2)

Reads the finalized chapter and extracts strict JSON:

- `chapter_summary` — a tight ~150-word factual summary.
- `timeline_marker` — in-story day/time progression.
- `character_updates` — deltas for location, physical state, emotional state, inventory, relationships, new knowledge, and `is_alive`.
- `new_lore` — new names, places, objects, events, or rules.
- `plot_threads_opened` / `plot_threads_resolved`.

The updates are committed in a single transaction together with the chapter's `memory_before` / `memory_after` snapshots and `memory_diff`. Chapter N+1 therefore starts from accurate memory.

### JSON validation and retries

All structured stages use Zod schemas (`lib/llm/schemas.ts`). Malformed JSON or schema failures are retried automatically with repair instructions before the call fails. Provider errors surface with a readable message in the UI.

---

## Persistent memory engine

The schema is in `lib/db/migrations.ts`, with explicit foreign keys and no polymorphic joins.

Required core tables:

- `projects` — title, genre, sub_genre, tone, pov, tense, premise, target_chapters, words_per_chapter, status, model_config (JSON).
- `story_bibles` — one per project: world_rules, magic_or_tech_system, geography_and_locations, factions_and_culture, core_themes, style_guidelines, plus plot_outline JSON.
- `characters` — blueprint fields and arcs, plus live state: current_location, current_physical_state, current_emotional_state, current_knowledge (JSON), inventory (JSON), relationships (JSON), is_alive.
- `plot_threads` — title, description, introduced_in_chapter, target_resolution_chapter, resolved_in_chapter, status.
- `chapters` — chapter_number, title, pov_character_id, beat_sheet (JSON), content, word_count, summary_150_words, timeline_marker, status, continuity_report (JSON), plus stored context, memory snapshots/diff, audit and stale flags.
- `lore_entries` — category (fact/object/event/location/rule), title, details, first_introduced_chapter.

Additional tables support the app:

- `chapter_versions` — every generated draft, manual save, regeneration, and restore.
- `jobs` — persisted background jobs (auto-write and memory re-sync), progress, token counts, cost, and status.
- `usage_events` — per-call token and cost records used for project totals.

SQLite foreign keys are enabled and use `ON DELETE CASCADE` from projects.

### Rollback and re-sync

- Each chapter stores complete `memory_before` and `memory_after` snapshots.
- **Regenerate** archives the current text as a version, writes and audits a new draft, commits memory, then re-extracts memory for every later chapter in order, keeping their prose unchanged.
- **Manual edits** and **version restores** mark the chapter's memory as stale and automatically start a background `resync` job.
- **Resync memory** can also be started manually for the selected chapter.
- If a job is paused or stopped mid-way, the next chapter is anchored to the replayed state so a later resume continues correctly.
- On startup, running jobs become paused, writing projects become paused, and chapters stuck in `writing` or `auditing` are reset to `planned`.

---

## Background jobs

`lib/jobs/runner.ts` is an in-process job runner stored on `globalThis`, backed by the persisted `jobs` table. Only one job can be active per project (enforced by a unique partial index). Jobs yield between chapters so API responses and UI controls stay responsive.

- **Auto-Write Entire Novel** loops Stages 2 → 3 → 4 from the next unwritten chapter to the finale.
- **Pause** takes effect after the chapter in progress finishes.
- **Resume** continues from the next chapter.
- **Stop** aborts the in-flight request, keeps completed chapters and their memory, and leaves the project paused so it can be continued later.
- Progress shows chapter counts, percent, input/output tokens, and estimated cost (by provider pricing in `lib/llm/pricing.ts`; Demo writer is $0).

The runner is per server process. Run one app instance per database; do not scale horizontally against the same SQLite file.

---

## Workspace guide

### Left sidebar

- **Chapters** — status badges, word counts, **Write Next Chapter**, and a notice when auto-write is running. Selecting a chapter loads it in the editor.
- **Story** — premise plus editable Story Bible fields with **Save Story Bible**.
- **Cast** — live states, inventory, knowledge, and arc stage for each character. Blueprint identity fields are locked after approval; live state can be edited.
- **Threads** — open, escalating, and resolved plot threads. Add, edit, resolve, or delete threads.
- **Lore** — grouped, searchable wiki. Add, edit, or delete entries.

### Center editor

- Chapter title, POV/timeline metadata, and collapsible chapter brief.
- Write/Preview toggle, Markdown formatting buttons, live word count, and save status.
- Inline AI tools work on selected text: select a passage in the Write area, then choose Rewrite, Expand Scene, Deepen Dialogue, Fix Pacing, or Change Tone. The result replaces the selection as unsaved text; review it and save the chapter to archive the previous draft and trigger memory re-sync.
- **Regenerate** opens a dialog with optional direction for the new draft.

### Right sidebar

- **Memory** — injected packet (characters, rolling memory, open threads, lore, previous-chapter tail, beat sheet, raw JSON), and the Stage 4 memory diff after writing.
- **Audit** — Stage 3 report: pass/fail, issues, and rewrite information.
- **History** — every version, with **View text** and **Restore**. Restoring re-syncs memory from that chapter onward.

---

## Exports

The Export menu in the workspace compiles the manuscript from the database.

| Export | Contents |
| --- | --- |
| Manuscript DOCX | Title page, table of contents, formatted chapter headings, prose |
| Manuscript EPUB | E-reader package with title page, table of contents, and chapter navigation |
| Manuscript PDF | Typeset PDF with title page, contents, and chapter headings |
| Manuscript Markdown | Clean plain-text manuscript |
| Dossier JSON | Complete structured Story Bible, cast, arcs, threads, lore, and chapter metadata |
| Dossier PDF | Formatted Story Bible and Character Dossier |
| Dossier DOCX | Editable Story Bible and Character Dossier document |

Filenames are generated from the project title. Exports only include chapters that have completed content.

---

## Project structure

```
app/
  page.tsx                     Dashboard / library
  new/page.tsx                 Project setup wizard
  projects/[id]/page.tsx       Three-pane author workspace
  projects/[id]/blueprint/     Blueprint review and edit screen
  api/                         Route handlers (projects, pipeline, jobs, exports)
  styles/                      Split CSS files imported by app/layout.tsx
components/
  review/                      Story Bible, characters, threads, and beats editors
  workspace/                   Left sidebar, center editor, memory inspector, modals
  Toaster, Modal, Spinner, StatusBadge, ModelSettings
lib/
  db/                          Schema, migrations, repositories, overview queries
  llm/                         Providers, schemas, catalog, pricing, demo engine
  pipeline/                    Prompts, context packet, write, audit, memory, blueprint
  jobs/                        Background runner and job service
  export/                      DOCX, EPUB, PDF, Markdown, dossier builders
  api/                         Validation schemas, guards, route helpers
  client/                      Browser fetch helpers and shared client types
data/                          SQLite database (created at runtime, gitignored)
```

---

## API overview

All routes are under `/api`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/config` | Default provider, available providers, model catalog |
| `POST /api/brainstorm` | AI Brainstorm Premise |
| `GET /api/projects` | List projects with summary stats |
| `POST /api/projects` | Create a project in `draft` status |
| `GET /api/projects/:id` | Full project overview (project, bible, cast, threads, lore, chapters, jobs, usage) |
| `PATCH /api/projects/:id` | Update title, premise, or model config |
| `DELETE /api/projects/:id` | Delete a project and all related data |
| `POST /api/projects/:id/blueprint` | Generate or regenerate the Stage 1 blueprint |
| `PUT /api/projects/:id/blueprint` | Save edited blueprint fields |
| `POST /api/projects/:id/approve` | Lock the blueprint and move to `ready` |
| `PUT /api/projects/:id/bible` | Update the Story Bible from the workspace |
| `PATCH /api/projects/:id/characters/:characterId` | Update live character state (name and blueprint fields stay locked) |
| `POST/PATCH/DELETE /api/projects/:id/threads...` | Create, edit, and delete plot threads |
| `POST/PATCH/DELETE /api/projects/:id/lore...` | Create, edit, and delete lore entries |
| `GET/PATCH /api/projects/:id/chapters/:n` | Read chapter detail; save manual edits (starts memory re-sync) |
| `GET /api/projects/:id/chapters/:n/context` | Stored or preview context packet for a chapter |
| `POST /api/projects/:id/chapters/:n/write` | SSE stream: write (`mode=write`) or regenerate (`mode=regenerate`) a chapter |
| `POST /api/projects/:id/chapters/:n/inline-edit` | Inline AI edit on selected text |
| `POST /api/projects/:id/chapters/:n/resync` | Start a memory re-sync job from this chapter |
| `POST /api/projects/:id/chapters/:n/versions/:versionId` | Restore a version and start memory re-sync |
| `POST /api/projects/:id/auto-write` | Start the auto-write job |
| `GET/POST /api/projects/:id/job` | Read active/latest job and usage; send `{ "action": "pause" \| "resume" \| "stop" }` |
| `GET /api/projects/:id/export?format=...` | Download `markdown`, `docx`, `epub`, `pdf`, `bible-json`, `bible-pdf`, or `bible-docx` |

Mutation routes return `409` while a job is active or still finishing. Chapters must be written in order. Manual saves and restores on a completed chapter start a re-sync job.

SSE events on the write stream: `status`, `context`, `token`, `draft`, `audit`, `rewrite`, `memory`, `resync`, `done`, `error`.

---

## Data, backups, and reset

- The SQLite file lives at `data/storyloom.db` by default. Copy that file to back up all projects and manuscripts.
- To reset completely, stop the server and delete `data/storyloom.db*`. The schema is recreated on the next request.
- API keys stay in the server environment and are never written to SQLite.

---

## Current limitations

- The app has no user accounts or authentication. Run it locally or put it behind your own access control before exposing it to a network.
- The job runner is in-process and single-node. Use one server instance per SQLite database.
- The Demo writer is a deterministic fallback for exploring the product without keys; use a real LLM provider for full-length, publishable prose.
- Cost estimates are based on a static pricing table and may differ from your provider's current rates.
- There is no automated test suite; use `npm run typecheck` and `npm run build` to verify the code.
