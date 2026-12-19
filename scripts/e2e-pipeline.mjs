// End-to-end checks for background auto-write jobs, previous-work preflight,
// memory-failure repair, usage attribution, and job controls (stop/restart).
// Run with `npm run test:pipeline` while the dev server is on http://localhost:3002.
// Starts its own mock OpenAI-compatible LLM on port 3111 and deletes every
// project it creates.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const ROOT = process.cwd();
const BASE = 'http://localhost:3002';
const db = new DatabaseSync(path.join(ROOT, 'data', 'storyloom.db'));
db.exec('PRAGMA busy_timeout = 10000;');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cleanupIds = new Set();
let pass = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(method, route, body) {
  const response = await fetch(BASE + route, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON.
  }
  return { status: response.status, data, text };
}

const demoConfig = {
  provider: 'demo',
  baseUrl: '',
  blueprintModel: 'demo-storyteller',
  writingModel: 'demo-storyteller',
  auditModel: 'demo-storyteller',
  memoryModel: 'demo-storyteller',
  inlineModel: 'demo-storyteller',
  writingTemperature: 0.8,
  contextWindow: 128000,
  maxOutputTokens: 64000,
};

const customConfig = {
  provider: 'custom',
  baseUrl: 'http://127.0.0.1:3111/v1',
  blueprintModel: 'mock-model',
  writingModel: 'mock-model',
  auditModel: 'mock-model',
  memoryModel: 'mock-model',
  inlineModel: 'mock-model',
  writingTemperature: 0.8,
  contextWindow: 128000,
  maxOutputTokens: 64000,
};

async function createProject(title, config = demoConfig, targetChapters = 2) {
  const res = await api('POST', '/api/projects', {
    title,
    genre: 'Fantasy',
    subGenre: 'Portal Fantasy',
    tone: 'Mysterious',
    pov: '3rd limited',
    tense: 'past',
    premise: 'A lamplighter discovers the harbor lantern stores the memories of the town.',
    targetChapters,
    wordsPerChapter: 300,
    modelConfig: config,
  });
  if (res.status !== 201 || !res.data?.project?.id) {
    throw new Error(`create project failed: ${res.status} ${res.text.slice(0, 200)}`);
  }
  cleanupIds.add(res.data.project.id);
  return res.data.project.id;
}

async function waitJob(projectId, { timeoutMs = 30000, until = null } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await api('GET', `/api/projects/${projectId}/job`);
    const job = res.data?.job;
    if (until && job && until(job)) return job;
    if (!until && !res.data?.activeJob && job && ['completed', 'failed', 'stopped'].includes(job.status)) {
      return job;
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for job on ${projectId}`);
}

async function waitFor(condition, timeoutMs = 15000, intervalMs = 100) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await condition()) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function writeChapter(projectId, chapterNumber) {
  const res = await fetch(`${BASE}/api/projects/${projectId}/chapters/${chapterNumber}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: '{}',
  });
  return { status: res.status, text: await res.text() };
}

function chapterRows(projectId) {
  return db
    .prepare(
      'SELECT chapter_number, status, word_count, memory_stale, summary_150_words FROM chapters WHERE project_id = ? ORDER BY chapter_number',
    )
    .all(projectId);
}

// ---------------------------------------------------------------------------
// Mock OpenAI-compatible endpoint. Writing calls can be delayed so job
// controls (stop) can be exercised while a chapter is in flight.
// ---------------------------------------------------------------------------
let memoryChapter1Calls = 0;
let writingDelayMs = 0;
let auditDelayMs = 0;

const blueprintPayload = {
  story_bible: {
    world_rules: 'The harbor lantern records true memories when lit by a lamplighter of the line.',
    magic_or_tech_system: 'Brass lanterns store memories as warm light and release them when touched.',
    geography_and_locations: 'Oakhaven Harbor, the sea wall, and the old lighthouse.',
    factions_and_culture: 'The Lamplighters Guild keeps the harbor peace through forgotten memories.',
    core_themes: 'Memory, sacrifice, and the cost of peace.',
    style_guidelines: 'Atmospheric prose with grounded sensory detail and restrained dialogue.',
  },
  characters: [
    {
      name: 'Aria Vale',
      role: 'protagonist',
      personality: 'Observant and stubborn.',
      core_desire: 'To learn the truth behind the harbor lantern.',
      fatal_flaw: 'She trusts her own memory too much.',
      secret: 'She once saw the lantern burn without a flame.',
      voice_and_speech_pattern: 'Short, precise sentences.',
      arc_beginning: 'Curious apprentice.',
      arc_turning_point: 'Learns the lantern stores memories.',
      arc_climax: 'Chooses truth over comfort.',
      arc_resolution: 'Accepts the cost of remembering.',
      relationships: [{ name: 'Bram Holt', relationship: 'Mentor and reluctant ally' }],
    },
    {
      name: 'Bram Holt',
      role: 'supporting',
      personality: 'Guarded and pragmatic.',
      core_desire: 'To protect the town from what it forgot.',
      fatal_flaw: 'He hides the truth to keep order.',
      secret: 'He remembers the first lighting.',
      voice_and_speech_pattern: 'Measured and indirect.',
      arc_beginning: 'Keeper of the rules.',
      arc_turning_point: 'His secret is exposed.',
      arc_climax: 'Defends Aria from the guild.',
      arc_resolution: 'Shares the burden of memory.',
      relationships: [{ name: 'Aria Vale', relationship: 'Mentor and reluctant ally' }],
    },
  ],
  plot_outline: {
    setup: 'Aria tends the harbor lantern on a foggy evening.',
    inciting_incident: 'The lantern shows her a memory that is not hers.',
    rising_action: 'She investigates the guild records and Bram evades her questions.',
    midpoint_twist: 'She learns the town bargained away a memory to survive the plague.',
    dark_night_of_the_soul: 'Bram admits he helped erase the memory and begs her to stop.',
    climax: 'Aria lights the lantern before the whole town and releases the truth.',
    resolution: 'The harbor accepts its past and begins to rebuild.',
    subplots: [],
    chekhovs_guns: [],
  },
  plot_threads: [
    {
      title: 'The Missing Key',
      description: 'A brass key that opens the lantern vault is missing from the guild records.',
      introduced_in_chapter: 1,
      target_resolution_chapter: 2,
    },
  ],
  chapter_beats: [1, 2].map((n) => beatFor(n)),
};
const prose300 = Array.from({ length: 300 }, (_, i) => `lantern${i + 1}`).join(' ');

function beatFor(n) {
  return {
    chapter_number: n,
    title: `Chapter ${n}`,
    pov_character: 'Aria Vale',
    timeline_marker: `Day ${n} - Dusk`,
    beats: [1, 2, 3].map((b) => ({
      goal: `Aria pursues goal ${b} in chapter ${n}.`,
      conflict: `Bram blocks her attempt ${b} in chapter ${n}.`,
      outcome: `Aria learns fact ${b} in chapter ${n}.`,
    })),
    character_arc_progression: 'Aria moves from obedience toward defiance.',
    plot_threads_advanced: ['The Missing Key'],
    plot_threads_resolved: n === 2 ? ['The Missing Key'] : [],
    ending_hook: `Chapter ${n} ends on a new discovery.`,
  };
}

function mockReply(system) {
  const batch = system.match(/Write the chapter beat sheets for Chapters (\d+) through (\d+)/);
  if (batch) {
    const from = Number(batch[1]);
    const to = Number(batch[2]);
    return JSON.stringify({
      chapter_beats: Array.from({ length: to - from + 1 }, (_, index) => beatFor(from + index)),
    });
  }
  if (system.includes('building the core of a Novel Blueprint')) {
    return JSON.stringify({
      story_bible: blueprintPayload.story_bible,
      characters: blueprintPayload.characters,
      plot_outline: blueprintPayload.plot_outline,
      plot_threads: blueprintPayload.plot_threads,
    });
  }
  if (system.includes('master story architect')) return JSON.stringify(blueprintPayload);
  if (system.includes('master fiction author writing')) return prose300;
  if (system.includes('ruthless continuity editor')) return JSON.stringify({ passed: true, issues: [] });
  if (system.includes('database archivist')) {
    const match = system.match(/Read finalized Chapter (\d+)/);
    const chapter = Number(match?.[1] || 0);
    if (chapter === 1) {
      memoryChapter1Calls += 1;
      if (memoryChapter1Calls <= 3) return 'This is not valid JSON.';
      return JSON.stringify({
        chapter_summary: 'Chapter one memory extraction successful after repair.',
        timeline_marker: 'Day 1 - Dusk',
        character_updates: [
          {
            name: 'Aria Vale',
            location: 'Harbor',
            physical_state: 'tired but awake',
            emotional_state: 'resolved',
            inventory: { add: ['brass key'], remove: [] },
            new_knowledge_gained: ['The key was hidden inside the lantern'],
          },
        ],
        new_lore: [],
        plot_threads_opened: [],
        plot_threads_resolved: [],
        guide_additions: [],
        next_chapter_seed: 'Aria carries the brass key to the lantern vault.',
      });
    }
    return JSON.stringify({
      chapter_summary: 'Chapter two memory extraction completed successfully with all secrets revealed.',
      timeline_marker: 'Day 2 - Midnight',
      character_updates: [],
      new_lore: [],
      plot_threads_opened: [],
      plot_threads_resolved: ['The Missing Key'],
      guide_additions: [],
      next_chapter_seed: '',
    });
  }
  return 'Unknown prompt.';
}

const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    try {
      if (req.url !== '/v1/chat/completions') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      const parsed = JSON.parse(body);
      const system = parsed?.messages?.[0]?.content || '';
      const delay = system.includes('master fiction author writing')
        ? writingDelayMs
        : system.includes('ruthless continuity editor')
          ? auditDelayMs
          : 0;
      setTimeout(() => {
        // A model that answers through a tool call: plain requests are rejected
        // the way the live gateway does, while the forced final_answer tool is
        // accepted and carries the blueprint JSON in its arguments.
        if (parsed?.model === 'mock-toolcall-model') {
          if (!Array.isArray(parsed.tools) || parsed.tools.length === 0) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: { message: 'Toolcall requires a nonstreaming request with function tools enabled.' },
              }),
            );
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 'chatcmpl-tool',
              object: 'chat.completion',
              model: parsed.model,
              choices: [
                {
                  index: 0,
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'call_1',
                        type: 'function',
                        function: {
                          name: 'final_answer',
                          arguments: JSON.stringify({ answer: JSON.stringify(blueprintPayload) }),
                        },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 100 },
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-mock',
            object: 'chat.completion',
            model: 'mock-model',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: mockReply(system) },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 100 },
          }),
        );
      }, delay);
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(error) }));
    }
  });
});
await new Promise((resolve) => mock.listen(3111, '127.0.0.1', resolve));

try {
  // ---- Test 1: blueprint usage is attributed to the background job ----
  const t1 = await createProject('Verify Blueprint Usage');
  const start1 = await api('POST', `/api/projects/${t1}/auto-write`, {});
  check('auto-write from scratch starts with 202', start1.status === 202 && Boolean(start1.data?.job?.id));
  const job1 = await waitJob(t1);
  check(
    'demo auto-write completes',
    job1.status === 'completed' && job1.progress === 100,
    `status=${job1.status} error=${job1.error}`,
  );
  const job1Stages = db
    .prepare('SELECT stage, COUNT(*) AS count FROM usage_events WHERE job_id = ? GROUP BY stage')
    .all(job1.id);
  const job1StageNames = new Set(job1Stages.map((row) => row.stage));
  check(
    'blueprint usage is recorded against the background job',
    ['blueprint', 'writing', 'audit', 'memory'].every((stage) => job1StageNames.has(stage)),
    `stages=${[...job1StageNames].join(',')}`,
  );
  const t1Chapters = chapterRows(t1);
  check(
    'auto-write completes both chapters with current memory',
    t1Chapters.length === 2 &&
      t1Chapters.every((c) => c.status === 'completed' && c.memory_stale === 0 && c.summary_150_words),
  );
  const t1Task = (await api('GET', '/api/tasks')).data?.tasks?.find((task) => task.id === job1.id);
  check(
    'task history reports requester, owner, tokens, and completion',
    Boolean(t1Task) &&
      t1Task.status === 'completed' &&
      t1Task.requestedByName === 'Guest' &&
      t1Task.projectOwnerName === 'Guest' &&
      t1Task.inputTokens > 0 &&
      t1Task.outputTokens > 0,
    `task=${JSON.stringify(t1Task)}`,
  );

  // ---- Test 2: interactive write 409 for stale memory; auto-write repairs it ----
  const t2 = await createProject('Verify Preflight Repair');
  const bp2 = await api('POST', `/api/projects/${t2}/blueprint`, {});
  check('demo blueprint generates', bp2.status === 200);
  const approve2 = await api('POST', `/api/projects/${t2}/approve`);
  check('blueprint approves', approve2.status === 200);
  const w1 = await writeChapter(t2, 1);
  check(
    'chapter 1 writes with SSE done',
    w1.status === 200 && w1.text.includes('"type":"done"') && !w1.text.includes('"type":"error"'),
  );
  db.prepare('UPDATE chapters SET memory_stale = 1 WHERE project_id = ? AND chapter_number = 1').run(t2);
  const blocked = await api('POST', `/api/projects/${t2}/chapters/2/write`, {});
  check(
    'interactive write returns HTTP 409 when previous memory is stale',
    blocked.status === 409 &&
      /stale story memory/i.test(blocked.data?.error || '') &&
      blocked.data?.details?.report?.issues?.[0]?.kind === 'stale_memory',
    `status=${blocked.status} body=${blocked.text.slice(0, 220)}`,
  );
  const start2 = await api('POST', `/api/projects/${t2}/auto-write`, {});
  check(
    'auto-write starts from next incomplete chapter after 409',
    start2.status === 202 && start2.data?.job?.currentChapter === 2,
  );
  const job2 = await waitJob(t2);
  check('auto-write repairs stale memory and finishes the book', job2.status === 'completed' && job2.progress === 100, `status=${job2.status} error=${job2.error}`);
  const t2Events = db.prepare('SELECT type, message FROM job_events WHERE job_id = ? ORDER BY rowid').all(job2.id);
  const repairIdx = t2Events.findIndex((e) => e.type === 'preflight' && /needs to repair/.test(e.message));
  const reextractIdx = t2Events.findIndex((e) => e.type === 'preflight' && /re-extracted memory for Chapter 1/.test(e.message));
  const ch2WriteIdx = t2Events.findIndex((e) => e.type === 'writing' && /Chapter 2/.test(e.message));
  check(
    'auto-write logs stale-memory repair before writing Chapter 2',
    repairIdx !== -1 && reextractIdx > repairIdx && ch2WriteIdx > reextractIdx,
    t2Events.map((e) => `${e.type}:${e.message.slice(0, 50)}`).join(' | '),
  );
  const t2Chapters = chapterRows(t2);
  check(
    'repaired and newly written chapters both have clean memory',
    t2Chapters.length === 2 && t2Chapters.every((c) => c.status === 'completed' && c.memory_stale === 0 && c.summary_150_words),
  );

  // ---- Test 3: failed memory extraction saves the chapter as stale; preflight repairs it ----
  const t3 = await createProject('Verify Memory Failure Repair', customConfig);
  const start3 = await api('POST', `/api/projects/${t3}/auto-write`, {});
  check('custom-provider auto-write starts', start3.status === 202);
  const job3 = await waitJob(t3, { timeoutMs: 60000 });
  check(
    'custom-provider auto-write finishes with valid chapters',
    job3.status === 'completed' && job3.progress === 100,
    `status=${job3.status} error=${job3.error}`,
  );
  const t3Chapters = chapterRows(t3);
  const ch1 = t3Chapters.find((c) => c.chapter_number === 1);
  const ch2 = t3Chapters.find((c) => c.chapter_number === 2);
  check(
    'failed memory extraction is repaired before Chapter 2',
    ch1?.status === 'completed' &&
      ch1.memory_stale === 0 &&
      /successful after repair/.test(ch1.summary_150_words || '') &&
      ch2?.status === 'completed' &&
      ch2.memory_stale === 0,
    JSON.stringify(t3Chapters),
  );
  const ch1MemoryCalls = db
    .prepare("SELECT COUNT(*) AS count FROM usage_events WHERE project_id = ? AND stage = 'memory' AND chapter_number = 1")
    .get(t3);
  check('memory extraction retries and repair calls are logged', Number(ch1MemoryCalls?.count || 0) >= 4, `count=${ch1MemoryCalls?.count}`);
  const t3Events = db.prepare('SELECT type, message FROM job_events WHERE job_id = ? ORDER BY rowid').all(job3.id);
  const failCh1DoneIdx = t3Events.findIndex((e) => e.type === 'chapter_done' && /Chapter 1 completed/.test(e.message));
  const t3RepairIdx = t3Events.findIndex((e) => e.type === 'preflight' && /needs to repair/.test(e.message));
  const t3ReextractIdx = t3Events.findIndex((e) => e.type === 'preflight' && /re-extracted memory for Chapter 1/.test(e.message));
  const t3Ch2WriteIdx = t3Events.findIndex((e) => e.type === 'writing' && /Chapter 2/.test(e.message));
  check(
    'task event log records failure-recovery ordering',
    failCh1DoneIdx !== -1 && t3RepairIdx > failCh1DoneIdx && t3ReextractIdx > t3RepairIdx && t3Ch2WriteIdx > t3ReextractIdx,
    t3Events.map((e) => `${e.type}:${e.message.slice(0, 45)}`).join(' | '),
  );
  const t3JobStages = db.prepare('SELECT DISTINCT stage FROM usage_events WHERE job_id = ?').all(job3.id).map((r) => r.stage);
  check(
    'custom-provider job includes blueprint usage',
    ['blueprint', 'writing', 'audit', 'memory'].every((stage) => t3JobStages.includes(stage)),
    `stages=${t3JobStages.join(',')}`,
  );

  // ---- Test 4: Stop aborts an in-flight audit; the draft is preserved and a new auto-write finishes the book ----
  writingDelayMs = 0;
  auditDelayMs = 2500;
  const t4 = await createProject('Verify Job Controls', customConfig);
  const start4 = await api('POST', `/api/projects/${t4}/auto-write`, {});
  check('control-test auto-write starts', start4.status === 202 && Boolean(start4.data?.job?.id));
  const inFlight = await waitFor(async () => {
    const row = db
      .prepare('SELECT status FROM chapters WHERE project_id = ? AND chapter_number = 1')
      .get(t4);
    return row?.status === 'auditing';
  }, 20000);
  check('Chapter 1 reaches the in-flight auditing state', inFlight);
  const stop4 = await api('POST', `/api/projects/${t4}/job`, { action: 'stop' });
  check('stop request is accepted', stop4.status === 200 && stop4.data?.job?.status === 'stopped', `status=${stop4.status} job=${stop4.data?.job?.status}`);
  const stopped4 = await waitJob(t4, { timeoutMs: 15000, until: (job) => job.status === 'stopped' });
  check('job ends as stopped', stopped4.status === 'stopped');
  const stoppedEvents = db
    .prepare("SELECT message FROM job_events WHERE job_id = ? AND type = 'stopped'")
    .all(stop4.data?.job?.id);
  check('stop is recorded in the task event log', stoppedEvents.length === 1 && /Stopped by Guest/.test(stoppedEvents[0].message));
  const t4AfterStop = chapterRows(t4);
  check(
    'stopped chapter is rolled back to planned and the book is not marked complete',
    t4AfterStop[0]?.status === 'planned' && t4AfterStop[0]?.word_count === 0,
    JSON.stringify(t4AfterStop),
  );
  const interrupted = await waitFor(
    async () =>
      db.prepare("SELECT 1 AS found FROM chapter_versions WHERE project_id = ? AND label = 'Interrupted draft'").all(t4)
        .length > 0,
    10000,
  )
    ? db.prepare("SELECT content FROM chapter_versions WHERE project_id = ? AND label = 'Interrupted draft'").all(t4)
    : [];
  check(
    'interrupted draft is preserved as a restorable version',
    interrupted.length >= 1 && interrupted[0].content.trim().length > 0,
    `versions=${interrupted.length}`,
  );
  writingDelayMs = 0;
  auditDelayMs = 0;
  const restart4 = await api('POST', `/api/projects/${t4}/auto-write`, {});
  check('a new auto-write can restart after stop', restart4.status === 202);
  const job4 = await waitJob(t4, { timeoutMs: 60000 });
  check(
    'restarted auto-write finishes the book after a stop',
    job4.status === 'completed' && job4.progress === 100,
    `status=${job4.status} error=${job4.error}`,
  );
  const t4Chapters = chapterRows(t4);
  check(
    'restarted book has both chapters completed',
    t4Chapters.length === 2 && t4Chapters.every((c) => c.status === 'completed'),
    JSON.stringify(t4Chapters),
  );

  // ---- Test 5: large books generate the blueprint in parts ----
  const t5 = await createProject('Verify Chunked Blueprint', customConfig, 10);
  const start5 = await api('POST', `/api/projects/${t5}/auto-write`, {});
  check('10-chapter auto-write starts', start5.status === 202);
  const job5 = await waitJob(t5, { timeoutMs: 90000 });
  check(
    '10-chapter auto-write completes',
    job5.status === 'completed' && job5.progress === 100,
    `status=${job5.status} error=${job5.error}`,
  );
  const t5Chapters = chapterRows(t5);
  check(
    'all 10 chapters are created and completed',
    t5Chapters.length === 10 && t5Chapters.every((c) => c.status === 'completed'),
    `count=${t5Chapters.length}`,
  );
  const t5BlueprintCalls = db
    .prepare("SELECT COUNT(*) AS count FROM usage_events WHERE job_id = ? AND stage = 'blueprint'")
    .get(job5.id);
  check(
    'blueprint is generated in parts (core + beat batches)',
    Number(t5BlueprintCalls?.count || 0) === 3,
    `calls=${t5BlueprintCalls?.count}`,
  );
  const t5BatchEvents = db
    .prepare("SELECT message FROM job_events WHERE job_id = ? AND type = 'blueprint' AND message LIKE 'Chapter beats%' ORDER BY rowid")
    .all(job5.id);
  check(
    'each beat batch is reported in the task log',
    t5BatchEvents.length === 2 && /1-5/.test(t5BatchEvents[0].message) && /6-10/.test(t5BatchEvents[1].message),
    t5BatchEvents.map((e) => e.message).join(' | '),
  );

  // ---- Test 6: a model that answers through a tool call is salvaged ----
  const toolConfig = { ...customConfig, blueprintModel: 'mock-toolcall-model' };
  const t6 = await createProject('Verify Tool-Call Fallback', toolConfig);
  const start6 = await api('POST', `/api/projects/${t6}/auto-write`, {});
  check('tool-call fallback auto-write starts', start6.status === 202);
  const job6 = await waitJob(t6, { timeoutMs: 60000 });
  check(
    'tool-call fallback completes the book',
    job6.status === 'completed' && job6.progress === 100,
    `status=${job6.status} error=${job6.error}`,
  );
  const t6Chapters = chapterRows(t6);
  check(
    'chapters from the tool-call answer are created and completed',
    t6Chapters.length === 2 && t6Chapters.every((c) => c.status === 'completed'),
    JSON.stringify(t6Chapters),
  );
} catch (error) {
  failures.push(`Unhandled test error: ${error.message}`);
  console.error('UNHANDLED', error);
} finally {
  for (const id of cleanupIds) {
    try {
      const job = await api('GET', `/api/projects/${id}/job`);
      if (job.data?.activeJob) await api('POST', `/api/projects/${id}/job`, { action: 'stop' });
      await api('DELETE', `/api/projects/${id}`);
    } catch {
      // Ignore cleanup errors.
    }
  }
  mock.close();
  db.close();
}

console.log(`\nSUMMARY: ${pass} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  - ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
