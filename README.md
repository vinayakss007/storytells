# Storyloom — AI Novel Studio

Storyloom is a full-stack AI novel writer. It plans a complete blueprint, writes chapters one at a time with a persistent story memory, audits continuity, fixes critical issues, and exports a finished manuscript. Every character state, clue, injury, secret, and plot thread is stored in a relational database and injected into the next chapter, so the story stays consistent from Chapter 1 to the finale.

The app works with OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, xAI, OpenRouter, Together AI, Perplexity, local Ollama, a custom OpenAI-compatible endpoint, or the built-in offline **Demo writer**. API keys can be saved in the app's Settings page or supplied through environment variables.

---

## Feature summary

- **Project Setup Wizard** — genre and sub-genre, tone presets, POV, tense, length presets (Novella 10 / Novel 25 / Epic 50) or any custom 3–200 chapters, up to 20,000 words per chapter, premise with **AI Brainstorm Premise**, and a full review screen before writing begins.
- **One-Prompt Quick Start** — describe the book in one prompt. Storyloom starts one background task that builds and approves the Story Bible, cast, and chapters, then writes, audits, and expands every chapter. The task runs on the server, survives closing the tab, resumes after a restart, and retries failures on its own. No more clicks are needed after the prompt. New projects, including the quick start, use the live provider saved in Settings by default; if none is saved, the Demo writer is used. Use **Build blueprint only** if you want to review first.
- **Blueprint Review & Edit** — edit the Story Bible, plot outline, characters, four-stage arcs, plot threads, and every chapter beat. Save changes, regenerate the blueprint before writing, or press **Auto-Approve & Start**.
- **Author Notes** — open **Notes** in the workspace to save guidance that is injected into every new chapter and blueprint regeneration. Notes can be edited while auto-write runs.
- **Provider Settings** — save API keys, base URLs, and default models for 12 LLM providers on the Settings page. Keys stay on the server, are shown only as masked hints, and can be removed without losing the saved base URL or models.
- **Flexible token limits** — set the model's context window, or click **Detect** to read it from an OpenAI-compatible provider's `/models` endpoint. **Max output tokens** can go up to 1,000,000 and is capped by the context window.
- **Web Research** — search Wikipedia, Tavily, Brave Search, or Novada from the workspace **Research** tab. Add useful results to a project's Lore so chapter context can use them.
- **Automatic Web Research** — before planning the blueprint and before writing each chapter, Storyloom asks the model whether real-world facts are needed (real places, history, science, technology, professions, culture) and, if so, searches with the configured provider. The notes and source URLs are fed into that prompt only; they are never added to Lore or the manuscript. Set `AUTO_RESEARCH=0` to turn it off.
- **Write Next Chapter** — streams prose live over Server-Sent Events (SSE), then runs the continuity audit, any required rewrite, and memory extraction.
- **Auto-Write Entire Novel** — background job queue that plans the book when needed, then writes every remaining chapter. Before each chapter it verifies all earlier chapters are complete with current story memory, automatically re-extracting stale memory before continuing. Short chapters from a live model are expanded automatically to the target, and a failed chapter is retried up to three times before the job stops. A background supervisor resumes interrupted jobs and retries failed jobs automatically. Includes **Pause**, **Resume**, and **Stop**, live progress, token counts, and estimated cost.
- **Tasks & history page** (`/tasks`) — every active and previous background task with project, requester, project owner, phase, progress, timestamps, errors, full event timeline, worker heartbeat, and Pause/Resume/Stop/Restart controls.
- **Local accounts & ownership** — optional sign-in/register in the header records who created each project and who requested each background task; anonymous work is labelled “Guest”. Sessions use HTTP-only cookies and scrypt password hashes stored in SQLite.
- **Regenerate, Edit, and Restore** — regenerate any chapter, edit prose manually, or restore an earlier version. Story memory is rolled back and re-extracted from that chapter onward so later chapters stay consistent.
- **Three-pane Author Workspace**
  - **Left:** chapter list with status badges, Story Bible editor, Character roster with live states and arc progress, Plot Thread tracker, Lore Wiki, and Web Research.
  - **Center:** Open-source **CodeMirror 6** Markdown editor with line wrapping, markdown highlighting, undo/redo, spellcheck, Ctrl/Cmd+F search and replace, preview mode, formatting tools, live word count, and inline AI selection tools (Rewrite, Expand Scene, Deepen Dialogue, Fix Pacing, Change Tone).
  - **Right:** Live Memory Inspector with the exact context injected for the chapter, the extracted memory diff, the continuity audit report, **free offline Review tools**, and version history.
- **Free Review Tools** — the workspace **Review** tab checks the chapter text in the browser with no API key and no AI call: Flesch reading ease and grade level, average sentence length, reading time, dialogue share, long sentences, possible passive voice, clichés, spacing and punctuation, overused words, adverbs, and filter words. Every flag has a **Show in editor** link that selects the passage.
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
| Editor | CodeMirror 6 (`@codemirror/*`, MIT) |
| Review tools | Built in (`lib/review.ts`), runs offline in the browser |

**Requirements:** Node.js **22.13 or newer** (for `node:sqlite` without flags) and npm. Tested on Node 24.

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

By default the web server also runs background jobs. For an always-on deployment where
writing must continue across web restarts and redeploys, run the worker separately:

```bash
STORYLOOM_INLINE_WORKER=0 npm run start   # web only
npm run worker                           # background writer (separate process)
```

### Docker (always-on)

`docker-compose.yml` runs the web UI and a dedicated worker against one shared SQLite
volume, both with `restart: unless-stopped`:

```bash
docker compose up -d --build
```

Open **http://localhost:3002**. The `storyloom-data` volume keeps the database (and the
worker queue) across restarts.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3002 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build on port 3002 |
| `npm run worker` | Dedicated background job worker (for always-on deployments) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:e2e` | End-to-end check; run it while the dev server is on port 3002 |
| `npm run test:pipeline` | Background-job/preflight/controls check; run it while the dev server is on port 3002 |
| `npm run test:durability` | Isolated job-lease, restart-recovery, shutdown, and research tests; no server needed |

---

## AI providers and configuration

Provider keys are read **only on the server** and are never sent to the browser. Keys saved on the Settings page are stored in the local SQLite database (`app_settings` table) and shown only as masked hints. Environment variables act as a fallback when no key is saved in Settings. Choose the provider for each project in the wizard's **AI engine** section or in the model settings panel.

| Provider | Required environment variables | Notes |
| --- | --- | --- |
| `demo` | none | Offline deterministic story engine. No AI model is called. Cost is $0. Chapters are shorter (about 600–1,000 words) and prose is template-based. Use it to explore every screen and the full pipeline, or to develop without keys. |
| `openai` | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL` | OpenAI Chat Completions API. |
| `anthropic` | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_BASE_URL` | Anthropic Messages API. |
| `gemini` | `GEMINI_API_KEY`, optional `GEMINI_BASE_URL` | Google Gemini through its OpenAI-compatible endpoint. |
| `deepseek` | `DEEPSEEK_API_KEY`, optional `DEEPSEEK_BASE_URL` | DeepSeek chat and reasoner models. |
| `mistral` | `MISTRAL_API_KEY`, optional `MISTRAL_BASE_URL` | Mistral AI models. |
| `groq` | `GROQ_API_KEY`, optional `GROQ_BASE_URL` | Fast open models on GroqCloud. |
| `xai` | `XAI_API_KEY`, optional `XAI_BASE_URL` | xAI Grok models. |
| `openrouter` | `OPENROUTER_API_KEY`, optional `OPENROUTER_BASE_URL` | Models from many providers through one API key. |
| `together` | `TOGETHER_API_KEY`, optional `TOGETHER_BASE_URL` | Open models through Together AI. |
| `perplexity` | `PERPLEXITY_API_KEY`, optional `PERPLEXITY_BASE_URL` | Sonar models with built-in web search. |
| `ollama` | optional `OLLAMA_BASE_URL` (default `http://localhost:11434`), optional `OLLAMA_API_KEY` | Local models. No key needed unless your endpoint is behind a proxy. |
| `custom` | `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_BASE_URL` | Any OpenAI-compatible endpoint (FreeAI, ModelArk, OpenRouter, LiteLLM, vLLM, etc.). Base URL may be entered in the UI when omitted from the environment. |

### Using FreeAI with the custom provider

FreeAI uses an OpenAI-compatible API. Save it on the Settings page under **OpenAI-compatible**:

- Base URL: `https://www.freeai.com/api/v1`
- API key: your FreeAI key
- Models: `auto/coding:free` (or another FreeAI model ID)

`auto/coding:free` is a reasoning model. It spends hidden reasoning tokens before it writes an answer. Storyloom starts each stage with its normal token budget and automatically retries with the project's **Max output tokens** when a reasoning model uses the whole budget on hidden reasoning. The default **Max output tokens** is 64000 and the default **Context window** is 128000. For a model with a 1M-token context window, set **Context window** to 1,000,000 (or click **Detect** in the wizard) and raise **Max output tokens** up to 1,000,000. Output tokens cannot exceed the context window. Reasoning calls can take several minutes, so blueprint and chapter generation can be slower than with a standard chat model.

Web research providers:

| Provider | Environment variable | Notes |
| --- | --- | --- |
| `wikipedia` | none | Default. Free encyclopedia search, no key needed. |
| `tavily` | `TAVILY_API_KEY` | Web search built for AI apps. |
| `brave` | `BRAVE_SEARCH_API_KEY` | Brave Search web index. |
| `novada` | `NOVADA_API_KEY` | Google search results through Novada. |

Other variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEFAULT_PROVIDER` | Saved live provider in Settings, otherwise `demo` | Provider pre-selected for new projects. When unset, Storyloom picks the live provider saved in Settings (for example the custom FreeAI endpoint), or `demo` if none is saved. An explicit value falls back to `demo` if that provider has no key. |
| `SEARCH_PROVIDER` | `wikipedia` | Search provider when none is chosen in Settings. |
| `AUTO_RESEARCH` | `on` | Automatic web research before the blueprint and each chapter. Set `0` to disable. |
| `COOKIE_SECURE` | unset | Set to `true` when serving over HTTPS so the session cookie uses the Secure flag. |
| `STORYLOOM_INLINE_WORKER` | `1` | Set to `0` on the web server when a dedicated `npm run worker` process runs jobs. |
| `DATABASE_PATH` | `./data/storyloom.db` | SQLite database file. Relative paths resolve from the project root. |

Model names for the blueprint, writing, auditing, memory, and inline-edit stages can be set per project in the wizard. The wizard also sets the model's **Context window** and **Max output tokens**. **Detect** reads context lengths from an OpenAI-compatible provider's `/models` endpoint when the provider reports them. Blueprint and memory temperatures are fixed at 0.3 and 0.2. Writing temperature is configurable in the 0.75–0.85 range (default 0.8). Audit temperature is 0.2.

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
- **Automatic length top-up** (live providers only) — if the first draft is below the target, up to two revision passes expand it to at least `words_per_chapter` before the audit. The Demo writer skips this pass.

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
- `guide_additions` — 1–5 short bullets for the whole-book book guide.
- `next_chapter_seed` — 1–3 sentences that hand off to the next chapter, aligned with its beat sheet (empty for the final chapter).

The updates are committed in a single transaction together with the chapter's `memory_before` / `memory_after` snapshots and `memory_diff`. Chapter N+1 therefore starts from accurate memory. If memory extraction fails, the finished chapter is still saved but marked stale so the previous-work preflight repairs its memory before the next chapter is written.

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
- `jobs` — persisted background jobs (auto-write and memory re-sync), progress, token counts, cost, status, requester, source, phase, heartbeat, and worker ID.
- `job_events` — chronological task event log (created, previous-work checks, chapter milestones, failures, retries, controls).
- `users` and `sessions` — optional local accounts, scrypt password hashes, and hashed session tokens.
- `usage_events` — per-call token and cost records used for project totals.

SQLite foreign keys are enabled and use `ON DELETE CASCADE` from projects.

### Rollback and re-sync

- Each chapter stores complete `memory_before` and `memory_after` snapshots.
- **Regenerate** archives the current text as a version, writes and audits a new draft, commits memory, then re-extracts memory for every later chapter in order, keeping their prose unchanged.
- **Manual edits** and **version restores** mark the chapter's memory as stale and automatically start a background `resync` job.
- **Resync memory** can also be started manually for the selected chapter.
- If a job is paused or stopped mid-way, the next chapter is anchored to the replayed state so a later resume continues correctly.
- **Previous-chapter preflight** (`lib/pipeline/preflight.ts`) runs before every chapter write. It checks every earlier chapter for missing/incomplete content and missing/stale memory. Auto-write repairs stale memory by rolling back to a saved `memory_before` snapshot and replaying memory extraction; interactive writes require clean previous memory and return `409` otherwise. Each check and repair is recorded in `job_events`.
- On startup, running jobs whose worker heartbeat is stale become paused, writing projects without live work become paused, and chapters stuck in `writing` or `auditing` are saved as an **Interrupted draft** version and reset to `planned`. The job supervisor then resumes autopilot jobs that were interrupted by the restart.

---

## Background jobs

`lib/jobs/runner.ts` is a background job runner stored on `globalThis`, backed by the persisted `jobs` table and a heartbeat lease. It runs inside the web server by default, or as the dedicated `npm run worker` process. Only one job can be active per project (enforced by a unique partial index), and only one worker can own a job at a time. Jobs yield between chapters so API responses and UI controls stay responsive.

- **Auto-Write Entire Novel** starts with the planning phase when the project does not have a complete blueprint: it builds the blueprint (Stage 1), approves it automatically, then loops Stages 2 → 3 → 4 from the next unwritten chapter to the finale. Planning failures are retried up to three times inside the job. If a chapter fails, it is retried up to three times with a short pause before the job is marked failed.
- **Pause** takes effect after the current step finishes. Pause turns autopilot off so the supervisor does not resume the job.
- **Resume** turns autopilot on again, resets the job retry counter, and continues from the next step.
- **Stop** aborts the in-flight request, turns autopilot off, keeps completed chapters and their memory, and leaves the project paused so it can be continued later.
- **Background supervisor** — `instrumentation.ts` starts the supervisor when the server boots; the root layout, `/api/health`, `/api/tasks`, and job routes also lazily start it as a safety net. Every 5 seconds it writes a worker heartbeat and checks the jobs table so work keeps moving with no browser open:
  - A running job whose worker lease is stale or empty is claimed atomically and scheduled again (for example after a crash or hot reload).
  - An autopilot job paused by a server crash or restart (`auto_resume = 1`) is set back to running and scheduled.
  - A failed autopilot job is restarted automatically after a 30-second cooldown, up to 5 job-level retries. After that, `auto_resume` is cleared and the job waits for the user.
  - Explicit user Pause and Stop set `auto_resume = 0`, so the supervisor never overrides them. Starting a new job retires old failed or stopped jobs so they cannot wake up later.
  - Worker liveness (`workerId`, PID, heartbeat) is persisted in `app_settings` and shown on `/tasks`.
- **Job ownership lease** — a worker claims a job with a conditional SQL update and renews `heartbeat_at` while it works. Another process can take over only after the heartbeat is 45 seconds stale, so two servers can never write the same project at once.
- **One writer per project** — background jobs, interactive chapter writes, and blueprint generation share a project lock with a 90-second lease. A second writer is rejected with `409` (a job waits for its next tick instead), and a crashed writer's lock is taken over after the lease expires.
- **Graceful shutdown** — on `SIGTERM`/`SIGINT` the worker pauses its running jobs, clears its lease so a restarted worker resumes immediately, and aborts in-flight model calls. The pipeline rolls back the unfinished chapter as it unwinds.
- **Crash-safe chapters** — a chapter caught mid-generation is saved as an **Interrupted draft** version before the live row is reset, so a crash during audit or memory extraction never loses the prose. SQLite runs with `synchronous = FULL`, so each committed chapter and memory snapshot survives a host crash.
- Progress shows chapter counts, percent, input/output tokens, and estimated cost (by provider pricing in `lib/llm/pricing.ts`; Demo writer is $0).

The runner can run inside the web server (default) or as the dedicated `npm run worker` process (`STORYLOOM_INLINE_WORKER=0` on the web server). Use one SQLite database; the lease makes a web + worker pair safe. Background work pauses only when no worker process is running at all; jobs resume when a worker or server starts again.

---

## Workspace guide

### Left sidebar

- **Chapters** — status badges, word counts, **Write Next Chapter**, and a notice when auto-write is running. Selecting a chapter loads it in the editor.
- **Story** — premise plus editable Story Bible fields with **Save Story Bible**.
- **Cast** — live states, inventory, knowledge, and arc stage for each character. Blueprint identity fields are locked after approval; live state can be edited.
- **Threads** — open, escalating, and resolved plot threads. Add, edit, resolve, or delete threads.
- **Lore** — grouped, searchable wiki. Add, edit, or delete entries.
- **Research** — search the web with the configured search provider and add useful results to Lore with their source URL.

### Center editor

- Chapter title, POV/timeline metadata, and collapsible chapter brief.
- Open-source CodeMirror 6 editor (spellcheck is on; Ctrl/Cmd+F opens find and replace).
- Write/Preview toggle, Markdown formatting buttons, live word count, and save status.
- Inline AI tools work on selected text: select a passage in the Write area, then choose Rewrite, Expand Scene, Deepen Dialogue, Fix Pacing, or Change Tone. The result replaces the selection as unsaved text; review it and save the chapter to archive the previous draft and trigger memory re-sync.
- **Regenerate** opens a dialog with optional direction for the new draft.

### Right sidebar

- **Memory** — injected packet (characters, rolling memory, open threads, lore, previous-chapter tail, beat sheet, raw JSON), and the Stage 4 memory diff after writing.
- **Audit** — Stage 3 report: pass/fail, issues, and rewrite information.
- **Review** — free offline style and readability check for the editor text, including unsaved changes. Click **Show in editor** on a flag to jump to that passage.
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
  research/                    Web search providers (Wikipedia, Tavily, Brave, Novada)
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
| `GET /api/health` | Health check (also touches the background supervisor) |
| `GET /api/auth/me` | Current signed-in local account, or `null` |
| `POST /api/auth/register` | Create a local account and set the session cookie |
| `POST /api/auth/login` | Sign in and set the session cookie |
| `POST /api/auth/logout` | Clear the session |
| `GET /api/tasks` | List all active and historical background tasks, worker status, and current user |
| `GET /api/tasks/:id` | Task detail with chronological event history |
| `GET /api/config` | Default provider, available providers, model catalog |
| `GET /api/models?provider=...` | List models and context lengths from an OpenAI-compatible provider |
| `GET /api/settings` | Masked settings for all LLM providers |
| `PUT /api/settings` | Save an API key, base URL, or default models for a provider |
| `DELETE /api/settings?provider=...` | Remove a saved API key without changing its base URL or models |
| `GET /api/settings/search` | Search provider settings and masked keys |
| `PUT /api/settings/search` | Choose a search provider and optionally save its key |
| `DELETE /api/settings/search?provider=...` | Remove a saved search API key |
| `GET /api/research?q=...&limit=...` | Search the web with the configured provider |
| `POST /api/brainstorm` | AI Brainstorm Premise |
| `GET /api/projects` | List projects with summary stats |
| `POST /api/projects` | Create a project in `draft` status |
| `GET /api/projects/:id` | Full project overview (project, bible, cast, threads, lore, chapters, jobs, usage) |
| `PATCH /api/projects/:id` | Update title, premise, author notes, or model config |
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
| `POST /api/projects/:id/auto-write` | Start the auto-write job (optional body `{ "source": "quick_start" }`) |
| `GET/POST /api/projects/:id/job` | Read active/latest job and usage; send `{ "action": "pause" \| "resume" \| "stop" }` |
| `GET /api/projects/:id/export?format=...` | Download `markdown`, `docx`, `epub`, `pdf`, `bible-json`, `bible-pdf`, or `bible-docx` |

Mutation routes return `409` while a job is active or still finishing. Chapters must be written in order. Manual saves and restores on a completed chapter start a re-sync job.

SSE events on the write stream: `status`, `context`, `token`, `draft`, `audit`, `rewrite`, `memory`, `resync`, `done`, `error`.

---

## Data, backups, and reset

- The SQLite file lives at `data/storyloom.db` by default. Because SQLite runs in WAL mode, back up while the server is stopped (or copy `storyloom.db`, `storyloom.db-wal`, and `storyloom.db-shm` together); copying only `storyloom.db` while the app runs can miss the newest chapters. For a clean online backup, run `VACUUM INTO 'backup.db'` on the database.
- To reset completely, stop the server and delete `data/storyloom.db*`. The schema is recreated on the next request.
- API keys saved in Settings are stored in the local SQLite database (`app_settings` table). Environment variables also work as a fallback. Keys are never sent to the browser.

---

## Current limitations

- Accounts are local and optional for ownership display; they are not a security boundary or multi-tenant access control. Run the app locally or put it behind your own access control before exposing it to a network.
- The job runner is single-node: one web process and one worker process against the same SQLite file. The heartbeat lease prevents double-writing, but do not run many workers against one database file on a network filesystem.
- The Demo writer is a deterministic fallback for exploring the product without keys; use a real LLM provider for full-length, publishable prose.
- Cost estimates are based on a static pricing table and may differ from your provider's current rates.
- Free reasoning models can take several minutes per stage. Background auto-write keeps running with no browser open; interactive chapter writes stream to the tab that started them.
- Run `npm run test:e2e` while the dev server is running to check settings, all LLM provider routes against a local mock server, web research with live Wikipedia search, and the research → lore → chapter-context flow. Run `npm run test:pipeline` to check background auto-write, previous-work preflight repair, memory-failure recovery, task usage attribution, and Stop/restart controls. Run `npm run test:durability` for the isolated job-lease, restart-recovery, graceful-shutdown, and research tests (no server needed). Use `npm run typecheck` and `npm run build` for the compile checks.
