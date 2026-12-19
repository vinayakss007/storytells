// End-to-end check for Settings providers, masking, DELETE scope, web research, and research -> lore -> context.
// Run with `npm run test:e2e` while the dev server is on http://localhost:3002.
// Starts its own mock LLM on port 3100 and restores the database settings after the run.
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const ROOT = process.cwd();
const BASE = 'http://localhost:3002';
const MOCK = 'http://localhost:3100';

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

// Save existing settings so cleanup restores them exactly.
const dbFile = path.join(ROOT, 'data', 'storyloom.db');
const db = new DatabaseSync(dbFile);
db.exec('PRAGMA busy_timeout = 10000;');
const backupSettings = db.prepare('SELECT key, value, updated_at FROM app_settings').all();
const existingProjectIds = new Set(db.prepare('SELECT id FROM projects').all().map((row) => row.id));

const mock = spawn(process.execPath, ['mock-server.mjs'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let mockLog = '';
mock.stdout.on('data', (chunk) => (mockLog += chunk));
mock.stderr.on('data', (chunk) => (mockLog += chunk));

let projectId = null;
let exitCode = 0;

try {
  let mockReady = false;
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`${MOCK}/health`);
      if (res.ok) {
        mockReady = true;
        break;
      }
    } catch {
      // Retry.
    }
    await sleep(100);
  }
  if (!mockReady) throw new Error(`Mock LLM did not start: ${mockLog}`);

  const health = await api('GET', '/api/health');
  if (health.status !== 200) throw new Error(`Dev server is not healthy: ${health.text}`);

  // -----------------------------------------------------------------------
  // 1. Save settings for every stored provider and run a real request through each one.
  // -----------------------------------------------------------------------
  const initial = await api('GET', '/api/settings');
  check('GET /api/settings returns all 12 providers', initial.status === 200 && Object.keys(initial.data?.settings?.providers || {}).length === 12, `count=${Object.keys(initial.data?.settings?.providers || {}).length}`);

  const providerIds = [
    'custom',
    'openai',
    'anthropic',
    'gemini',
    'deepseek',
    'mistral',
    'groq',
    'xai',
    'openrouter',
    'together',
    'perplexity',
    'ollama',
  ];
  const savedKeys = {};
  const savedModels = {};
  const savedBaseUrls = {};

  const customModels = {
    blueprintModel: 'mock-blueprint',
    writingModel: 'mock-writing',
    auditModel: 'mock-audit',
    memoryModel: 'mock-memory',
    inlineModel: 'mock-inline',
  };

  for (let i = 0; i < providerIds.length; i += 1) {
    const id = providerIds[i];
    const key = `sk-e2e-${id}-${2000 + i}`;
    const baseUrl = id === 'anthropic' || id === 'ollama' ? MOCK : `${MOCK}/v1`;
    const models = id === 'custom' ? customModels : { ...initial.data.settings.providers[id].defaultModels };
    savedKeys[id] = key;
    savedModels[id] = models;
    savedBaseUrls[id] = baseUrl;

    const put = await api('PUT', '/api/settings', { provider: id, baseUrl, apiKey: key, models });
    const view = put.data?.settings?.providers?.[id];
    check(
      `PUT /api/settings saves ${id} key, base URL, and models`,
      put.status === 200 && view?.hasStoredKey === true && view?.keyHint === `••••${key.slice(-4)}` && view?.keySource === 'settings' && view?.baseUrl === baseUrl && view?.baseUrlSource === 'settings' && view?.configured === true && view?.models?.blueprintModel === models.blueprintModel,
      `status=${put.status} view=${JSON.stringify(view)}`,
    );
    check(`PUT /api/settings response for ${id} never includes the full key`, !put.text.includes(key));

    // Send a real request through Storyloom using only the saved base URL and key.
    await fetch(`${MOCK}/reset`, { method: 'POST' });
    const brainstorm = await api('POST', '/api/brainstorm', {
      genre: 'Fantasy',
      subGenre: 'Epic Fantasy',
      tone: 'Suspenseful',
      title: `E2E ${id}`,
      seedIdea: 'A test premise for the end-to-end check.',
      modelConfig: { provider: id, ...models },
    });
    const expectedReply =
      id === 'anthropic'
        ? 'Mock Anthropic response from Storyloom test server.'
        : id === 'ollama'
          ? 'Mock Ollama response from Storyloom test server.'
          : 'Mock OpenAI-compatible response from Storyloom test server.';
    check(
      `POST /api/brainstorm with ${id} reaches the endpoint and returns its reply`,
      brainstorm.status === 200 && brainstorm.data?.premise === expectedReply,
      `status=${brainstorm.status} body=${brainstorm.text.slice(0, 200)}`,
    );

    const dump = await fetch(`${MOCK}/dump`).then((response) => response.json());
    const request = (dump?.messages || []).find((entry) => entry.path !== '/reset' && entry.path !== '/dump');
    const expectedPath = id === 'anthropic' ? '/v1/messages' : id === 'ollama' ? '/api/chat' : '/v1/chat/completions';
    let requestBody = {};
    try {
      requestBody = JSON.parse(request?.body || '{}');
    } catch {
      requestBody = {};
    }
    const authOk =
      id === 'anthropic'
        ? request?.headers?.['x-api-key'] === key
        : request?.headers?.authorization === `Bearer ${key}`;
    check(
      `${id} request used the saved base URL path ${expectedPath}`,
      request?.path === expectedPath,
      `path=${request?.path}`,
    );
    check(`${id} request carried the saved key`, authOk, `headers=${JSON.stringify(request?.headers || {})}`);
    check(
      `${id} request used the saved default model`,
      requestBody?.model === models.blueprintModel,
      `model=${requestBody?.model} expected=${models.blueprintModel}`,
    );
  }

  // -----------------------------------------------------------------------
  // 2. Masking on read routes and config.
  // -----------------------------------------------------------------------
  const settingsAfter = await api('GET', '/api/settings');
  const configAfter = await api('GET', '/api/config');
  const settingsPage = await fetch(`${BASE}/settings`).then((r) => r.text());
  check('GET /api/settings is 200', settingsAfter.status === 200);
  check('GET /api/config is 200', configAfter.status === 200);
  check('GET /api/settings never returns any full test key', !Object.values(savedKeys).some((key) => settingsAfter.text.includes(key)));
  check('GET /api/config never returns any full test key', !Object.values(savedKeys).some((key) => configAfter.text.includes(key)));
  check('GET /settings page never returns any full test key', !Object.values(savedKeys).some((key) => settingsPage.includes(key)));
  check('GET /api/settings never includes an apiKey field', !/"apiKey"\s*:/.test(settingsAfter.text));
  check('GET /api/settings shows masked hints for every saved key', providerIds.every((id) => settingsAfter.data?.settings?.providers?.[id]?.keyHint === `••••${savedKeys[id].slice(-4)}`));

  // Blank apiKey keeps the saved key.
  const keep = await api('PUT', '/api/settings', { provider: 'openai', baseUrl: savedBaseUrls.openai, models: savedModels.openai });
  check(
    'PUT with a blank apiKey keeps the saved key',
    keep.status === 200 && keep.data?.settings?.providers?.openai?.hasStoredKey === true && keep.data.settings.providers.openai.keyHint === `••••${savedKeys.openai.slice(-4)}`,
  );

  // -----------------------------------------------------------------------
  // 3. DELETE removes only the stored key, not base URL or models.
  // -----------------------------------------------------------------------
  const beforeDelete = (await api('GET', '/api/settings')).data.settings.providers.deepseek;
  const del = await api('DELETE', '/api/settings?provider=deepseek');
  const afterDelete = del.data?.settings?.providers?.deepseek;
  check(
    'DELETE removes the stored key for deepseek',
    del.status === 200 && afterDelete?.hasStoredKey === false && afterDelete?.keyHint === null && afterDelete?.keySource === null,
    `status=${del.status} view=${JSON.stringify(afterDelete)}`,
  );
  check(
    'DELETE keeps the saved base URL and models for deepseek',
    afterDelete?.baseUrl === beforeDelete.baseUrl && afterDelete?.baseUrlSource === 'settings' && afterDelete?.models?.blueprintModel === beforeDelete.models.blueprintModel,
  );
  check('DELETE response never includes the full key', !del.text.includes(savedKeys.deepseek));
  const afterDeleteGet = await api('GET', '/api/settings');
  check('GET after DELETE never includes the deleted full key', !afterDeleteGet.text.includes(savedKeys.deepseek));
  check('GET after DELETE reports hasStoredKey=false for deepseek', afterDeleteGet.data?.settings?.providers?.deepseek?.hasStoredKey === false);
  const badDelete = await api('DELETE', '/api/settings?provider=not-real');
  check('DELETE with an unknown provider returns 400', badDelete.status === 400);

  // -----------------------------------------------------------------------
  // 4. Web research settings and live search.
  // -----------------------------------------------------------------------
  const searchInitial = await api('GET', '/api/settings/search');
  check(
    'GET /api/settings/search defaults to Wikipedia',
    searchInitial.status === 200 && searchInitial.data?.search?.provider === 'wikipedia' && searchInitial.data.search.providers.wikipedia.configured === true,
  );
  const searchNoKey = await api('PUT', '/api/settings/search', { provider: 'tavily' });
  check('PUT search provider without a required key returns 400', searchNoKey.status === 400, `status=${searchNoKey.status}`);
  const searchKey = 'tvly-e2e-SECRET-7788';
  const searchSave = await api('PUT', '/api/settings/search', { provider: 'tavily', apiKey: searchKey });
  check(
    'PUT /api/settings/search saves a search key and masks it',
    searchSave.status === 200 && searchSave.data?.search?.provider === 'tavily' && searchSave.data.search.providers.tavily.hasStoredKey === true && searchSave.data.search.providers.tavily.keyHint === '••••7788' && searchSave.data.search.providers.tavily.keySource === 'settings',
    `status=${searchSave.status} body=${searchSave.text.slice(0, 300)}`,
  );
  check('PUT search response never includes the full search key', !searchSave.text.includes(searchKey));
  const searchGet = await api('GET', '/api/settings/search');
  check('GET /api/settings/search never includes the full search key', !searchGet.text.includes(searchKey));
  const searchDel = await api('DELETE', '/api/settings/search?provider=tavily');
  check(
    'DELETE search key removes only the key and keeps the provider choice',
    searchDel.status === 200 && searchDel.data?.search?.provider === 'tavily' && searchDel.data.search.providers.tavily.hasStoredKey === false && searchDel.data.search.providers.tavily.keyHint === null,
  );
  check('DELETE search response never includes the full search key', !searchDel.text.includes(searchKey));
  const switchWiki = await api('PUT', '/api/settings/search', { provider: 'wikipedia' });
  check('PUT /api/settings/search switches back to Wikipedia', switchWiki.status === 200 && switchWiki.data?.search?.provider === 'wikipedia');
  const badSearchProvider = await api('PUT', '/api/settings/search', { provider: 'bogus' });
  check('PUT /api/settings/search with unknown provider returns 400', badSearchProvider.status === 400);
  const shortQuery = await api('GET', '/api/research?q=a');
  check('GET /api/research rejects a too-short query', shortQuery.status === 400);

  const research = await api('GET', `/api/research?q=${encodeURIComponent('glass archive')}&limit=3`);
  const researchResults = research.data?.results || [];
  check(
    'GET /api/research returns live Wikipedia results',
    research.status === 200 && research.data?.provider === 'wikipedia' && researchResults.length > 0 && researchResults.every((item) => item.title && /^https?:\/\//.test(item.url) && item.snippet),
    `status=${research.status} body=${research.text.slice(0, 300)}`,
  );
  check('Wikipedia results point to wikipedia.org', researchResults.every((item) => item.url.includes('wikipedia.org')));

  // -----------------------------------------------------------------------
  // 5. Project flow: add research to lore, then confirm chapter context includes it.
  // Use the offline Demo writer explicitly so this flow never calls a live provider.
  // -----------------------------------------------------------------------
  const demoModelConfig = {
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
  const create = await api('POST', '/api/projects', {
    title: 'E2E Research Test',
    genre: 'Fantasy',
    subGenre: 'Epic Fantasy',
    tone: 'Suspenseful',
    pov: '3rd limited',
    tense: 'past',
    premise: 'A cartographer discovers a map that redraws itself every night.',
    targetChapters: 3,
    wordsPerChapter: 300,
    modelConfig: demoModelConfig,
  });
  projectId = create.data?.project?.id || null;
  check('POST /api/projects creates a project', create.status === 201 && Boolean(projectId), `status=${create.status} body=${create.text.slice(0, 200)}`);
  if (!projectId) throw new Error('Cannot continue without a project id');

  const blueprint = await api('POST', `/api/projects/${projectId}/blueprint`, {});
  check(
    'POST blueprint generates a Story Bible and 3 chapters',
    blueprint.status === 200 && Array.isArray(blueprint.data?.chapters) && blueprint.data.chapters.length === 3 && Boolean(blueprint.data?.storyBible),
    `status=${blueprint.status} body=${blueprint.text.slice(0, 200)}`,
  );
  const approve = await api('POST', `/api/projects/${projectId}/approve`);
  check('POST approve moves the project to ready', approve.status === 200 && approve.data?.project?.status === 'ready', `status=${approve.status} projectStatus=${approve.data?.project?.status}`);

  const contextBefore = await api('GET', `/api/projects/${projectId}/chapters/1/context`);
  const beforeLore = contextBefore.data?.context?.relevantLore || [];
  check('GET chapter context works before adding research', contextBefore.status === 200 && Array.isArray(beforeLore));

  const chosen = researchResults[0];
  const loreDetails = `${chosen.snippet}\n\nSource: ${chosen.url}`.slice(0, 4000);
  const addLore = await api('POST', `/api/projects/${projectId}/lore`, {
    category: 'fact',
    title: chosen.title.slice(0, 240),
    details: loreDetails,
  });
  check('POST lore adds the research result', addLore.status === 201 && addLore.data?.lore?.title === chosen.title.slice(0, 240), `status=${addLore.status} body=${addLore.text.slice(0, 200)}`);

  const overview = await api('GET', `/api/projects/${projectId}`);
  const savedLore = (overview.data?.loreEntries || []).find((entry) => entry.title === chosen.title.slice(0, 240));
  check('Research result appears in the project Lore list', Boolean(savedLore) && savedLore.details.includes(chosen.url));

  const contextAfter = await api('GET', `/api/projects/${projectId}/chapters/1/context`);
  const afterLore = contextAfter.data?.context?.relevantLore || [];
  check(
    'Chapter context includes the added research lore',
    contextAfter.status === 200 && afterLore.some((entry) => entry.title === chosen.title.slice(0, 240) && entry.details.includes(chosen.url)),
    `loreCount=${afterLore.length}`,
  );

  // Write Chapter 1 with the offline demo writer through the real SSE route.
  const writeRes = await fetch(`${BASE}/api/projects/${projectId}/chapters/1/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: '{}',
  });
  const writeText = await writeRes.text();
  check(
    'POST chapter write finishes with a done SSE event',
    writeRes.status === 200 && writeText.includes('"type":"done"') && !writeText.includes('"type":"error"'),
    `status=${writeRes.status} tail=${writeText.slice(-200)}`,
  );
  const chapterDetail = await api('GET', `/api/projects/${projectId}/chapters/1`);
  check('Chapter 1 is completed after the write', chapterDetail.status === 200 && chapterDetail.data?.chapter?.status === 'completed', `status=${chapterDetail.data?.chapter?.status}`);

  const deleteProject = await api('DELETE', `/api/projects/${projectId}`);
  check('DELETE test project succeeds', deleteProject.status === 200);
  projectId = null;
} catch (error) {
  failures.push(`Unhandled test error: ${error.message}`);
  console.error('UNHANDLED', error);
} finally {
  try {
    if (projectId) {
      await api('DELETE', `/api/projects/${projectId}`);
    }
  } catch {
    // Ignore cleanup errors.
  }
  try {
    mock.kill('SIGTERM');
  } catch {
    // Ignore.
  }
  try {
    // Restore app_settings exactly as it was before this test.
    db.exec('PRAGMA busy_timeout = 10000;');
    db.exec('BEGIN IMMEDIATE');
    db.exec('DELETE FROM app_settings');
    const insert = db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)');
    for (const row of backupSettings) insert.run(row.key, row.value, row.updated_at);
    db.exec('COMMIT');
    // Remove the test project only if it is still there (it should already be gone via the API).
    for (const row of db.prepare('SELECT id FROM projects').all()) {
      if (!existingProjectIds.has(row.id)) db.prepare('DELETE FROM projects WHERE id = ?').run(row.id);
    }
  } catch (error) {
    failures.push(`Cleanup error: ${error.message}`);
  }
  db.close();
  exitCode = failures.length === 0 ? 0 : 1;
  console.log(`\nSUMMARY: ${pass} passed, ${failures.length} failed`);
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exit(exitCode);
}
