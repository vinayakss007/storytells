// Durability tests for background jobs and crash recovery.
// Run with `npm run test:durability` (node:test + tsx, no extra framework).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyloom-durability-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
process.env.AUTO_RESEARCH = '1';

import { getDb } from '@/lib/db/index';
import { createProject, getProject, setProjectStatus } from '@/lib/db/projects';
import { getChapterByNumber, insertChapter, listVersions, updateChapter } from '@/lib/db/chapters';
import {
  claimJob,
  createJob,
  demoteOrphanedRunningJobs,
  getJob,
  pauseRunningJobsForWorker,
  transitionJob,
  updateJob,
} from '@/lib/db/jobs';
import {
  acquireProjectLock,
  heartbeatProjectLock,
  isProjectLocked,
  releaseProjectLock,
} from '@/lib/jobs/project-lock';
import { autoResearchEnabled, gatherChapterResearch, renderResearchNotes } from '@/lib/research/auto';
import type { ChapterBeatSheet, ChapterContext, Project } from '@/lib/types';

const MINUTE = 60_000;

function resetData(): void {
  const db = getDb();
  db.prepare('DELETE FROM projects').run();
  db.prepare('DELETE FROM app_settings').run();
}

function makeProject() {
  return createProject({
    title: 'Durability Test',
    genre: 'Fantasy',
    subGenre: 'Portal Fantasy',
    tone: 'Mysterious',
    pov: '3rd limited',
    tense: 'past',
    premise: 'A lamplighter discovers the harbor lantern stores memories.',
    targetChapters: 2,
    wordsPerChapter: 1000,
    modelConfig: {
      provider: 'demo',
      blueprintModel: 'demo-storyteller',
      writingModel: 'demo-storyteller',
      auditModel: 'demo-storyteller',
      memoryModel: 'demo-storyteller',
    },
  });
}

function makeChapter(projectId: string) {
  const beatSheet: ChapterBeatSheet = {
    chapter_number: 1,
    title: 'The Lantern',
    pov_character: 'Mara',
    timeline_marker: 'Day 1',
    beats: [{ goal: 'Light the harbor', conflict: 'The lantern speaks', outcome: 'She listens' }],
    character_arc_progression: 'Mara starts to trust the lantern.',
    plot_threads_advanced: [],
    plot_threads_resolved: [],
    ending_hook: 'A second voice answers.',
  };
  return insertChapter(projectId, { chapterNumber: 1, title: beatSheet.title, povCharacterId: null, beatSheet });
}

/** Drop the cached connection so the next getDb() runs startup recovery, like a fresh process. */
function simulateRestart(): void {
  getDb().close();
  globalThis.__storyloomDb = undefined;
  getDb();
}

after(() => {
  try {
    getDb().close();
  } catch {
    // Already closed.
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('job lease prevents double ownership', () => {
  resetData();
  const project = makeProject();
  const job = createJob({ projectId: project.id, type: 'auto_write', status: 'running' });

  updateJob(job.id, { workerId: 'other', heartbeatAt: new Date().toISOString() });
  assert.equal(claimJob(job.id, 'me'), false, 'a live lease cannot be stolen');

  assert.equal(claimJob(job.id, 'other'), true, 'the owner can renew its own lease');

  updateJob(job.id, { heartbeatAt: new Date(Date.now() - 10 * MINUTE).toISOString() });
  assert.equal(claimJob(job.id, 'me'), true, 'a stale lease can be taken over');
  assert.equal(getJob(job.id)?.workerId, 'me');
});

test('restart pauses a stale job, preserves the interrupted draft, and resets the chapter', () => {
  resetData();
  const project = makeProject();
  const chapter = makeChapter(project.id);
  updateChapter(chapter.id, { status: 'auditing', content: 'Half-written prose that must not be lost.', wordCount: 7 });
  setProjectStatus(project.id, 'writing');
  const job = createJob({ projectId: project.id, type: 'auto_write', status: 'running' });
  updateJob(job.id, { workerId: 'dead-worker', heartbeatAt: new Date(Date.now() - 10 * MINUTE).toISOString() });

  simulateRestart();

  assert.equal(getJob(job.id)?.status, 'paused', 'stale running job becomes resumable');
  const recovered = getChapterByNumber(project.id, 1);
  assert.equal(recovered?.status, 'planned');
  assert.equal(recovered?.content, '');
  assert.equal(getProject(project.id)?.status, 'paused');

  const interrupted = listVersions(chapter.id).find((version) => version.label === 'Interrupted draft');
  assert.ok(interrupted, 'the interrupted prose is archived as a version');
  assert.equal(interrupted?.content, 'Half-written prose that must not be lost.');
  assert.equal(interrupted?.isActive, false);
  assert.equal(interrupted?.wordCount, 7);
});

test('restart leaves a live worker and its chapter alone', () => {
  resetData();
  const project = makeProject();
  const chapter = makeChapter(project.id);
  updateChapter(chapter.id, { status: 'auditing', content: 'Work owned by a live process.', wordCount: 6 });
  setProjectStatus(project.id, 'writing');
  const job = createJob({ projectId: project.id, type: 'auto_write', status: 'running' });
  updateJob(job.id, { workerId: 'live-worker', heartbeatAt: new Date().toISOString() });

  simulateRestart();

  assert.equal(getJob(job.id)?.status, 'running');
  const chapterAfter = getChapterByNumber(project.id, 1);
  assert.equal(chapterAfter?.status, 'auditing');
  assert.equal(chapterAfter?.content, 'Work owned by a live process.');
  assert.equal(getProject(project.id)?.status, 'writing');
});

test('restart does not reset a chapter owned by a live interactive write', () => {
  resetData();
  const project = makeProject();
  const chapter = makeChapter(project.id);
  updateChapter(chapter.id, { status: 'auditing', content: 'Interactive prose still being audited.', wordCount: 6 });
  setProjectStatus(project.id, 'writing');
  assert.equal(acquireProjectLock(project.id, 'interactive-test', 'write'), true);

  simulateRestart();

  const after = getChapterByNumber(project.id, 1);
  assert.equal(after?.status, 'auditing', 'the interactive writer keeps its chapter');
  assert.equal(after?.content, 'Interactive prose still being audited.');
  assert.equal(getProject(project.id)?.status, 'writing');
  releaseProjectLock(project.id, 'interactive-test');
});

test('graceful shutdown pauses only this worker’s jobs and clears its lease', () => {
  resetData();
  const first = makeProject();
  const second = makeProject();
  const mine = createJob({ projectId: first.id, type: 'auto_write', status: 'running' });
  const other = createJob({ projectId: second.id, type: 'resync', status: 'running' });
  updateJob(mine.id, { workerId: 'w1', heartbeatAt: new Date().toISOString() });
  updateJob(other.id, { workerId: 'w2', heartbeatAt: new Date().toISOString() });

  const affected = pauseRunningJobsForWorker('w1');

  assert.deepEqual(affected, [first.id]);
  assert.equal(getJob(mine.id)?.status, 'paused');
  assert.equal(getJob(mine.id)?.heartbeatAt, null, 'the lease is released for a fast restart');
  assert.equal(getJob(other.id)?.status, 'running', 'another worker’s job is untouched');
});

test('project lock is exclusive and steals only expired leases', () => {
  resetData();
  const project = makeProject();

  assert.equal(acquireProjectLock(project.id, 'owner-a', 'write'), true);
  assert.equal(acquireProjectLock(project.id, 'owner-b', 'job'), false, 'a live owner keeps the lock');
  assert.equal(isProjectLocked(project.id), true);
  assert.equal(heartbeatProjectLock(project.id, 'owner-a'), true);
  assert.equal(heartbeatProjectLock(project.id, 'owner-b'), false);

  getDb()
    .prepare('UPDATE project_locks SET heartbeat_at = ? WHERE project_id = ?')
    .run(new Date(Date.now() - 10 * MINUTE).toISOString(), project.id);

  assert.equal(acquireProjectLock(project.id, 'owner-b', 'job'), true, 'an expired lease can be taken over');
  assert.equal(heartbeatProjectLock(project.id, 'owner-a'), false, 'the old owner is fenced out');
  releaseProjectLock(project.id, 'owner-a');
  assert.equal(isProjectLocked(project.id), true, 'the old owner cannot release the new lock');
  releaseProjectLock(project.id, 'owner-b');
  assert.equal(isProjectLocked(project.id), false);
});

test('conditional job transitions cannot resurrect a stopped job', () => {
  resetData();
  const project = makeProject();
  const job = createJob({ projectId: project.id, type: 'auto_write', status: 'running' });

  const stopped = transitionJob(job.id, ['running'], { status: 'stopped', autoResume: false });
  assert.equal(stopped?.status, 'stopped');

  const resurrected = transitionJob(job.id, ['running'], { status: 'paused', autoResume: false });
  assert.equal(resurrected, null, 'a stale running read cannot overwrite the stopped state');
  assert.equal(getJob(job.id)?.status, 'stopped');

  // The supervisor only auto-resumes jobs that are still marked auto_resume = 1.
  const paused = createJob({ projectId: project.id, type: 'auto_write', status: 'paused' });
  updateJob(paused.id, { autoResume: false });
  const autoResumed = transitionJob(
    paused.id,
    ['paused'],
    { status: 'running' },
    { autoResume: true },
  );
  assert.equal(autoResumed, null);
  assert.equal(getJob(paused.id)?.status, 'paused');
});

test('orphaned running jobs are demoted only when no worker is online', () => {
  resetData();
  const project = makeProject();
  setProjectStatus(project.id, 'writing');
  const job = createJob({ projectId: project.id, type: 'auto_write', status: 'running' });
  updateJob(job.id, { heartbeatAt: new Date(Date.now() - 10 * MINUTE).toISOString() });

  const now = new Date().toISOString();
  getDb()
    .prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
    .run(
      'worker:heartbeat',
      JSON.stringify({ workerId: 'w', pid: 1, startedAt: now, lastHeartbeatAt: now, activeProjects: 0 }),
      now,
    );
  assert.equal(demoteOrphanedRunningJobs(), 0, 'a live worker keeps its job running');
  assert.equal(getJob(job.id)?.status, 'running');

  getDb().prepare('DELETE FROM app_settings WHERE key = ?').run('worker:heartbeat');
  assert.equal(demoteOrphanedRunningJobs(), 1);
  assert.equal(getJob(job.id)?.status, 'paused');
  assert.equal(getProject(project.id)?.status, 'paused');
});

test('research helpers are opt-out and render prompt notes', async () => {
  assert.equal(autoResearchEnabled(), true);
  process.env.AUTO_RESEARCH = '0';
  try {
    assert.equal(autoResearchEnabled(), false);
    const demoProject = { id: 'p', modelConfig: { provider: 'demo' } } as unknown as Project;
    const notes = await gatherChapterResearch({
      project: demoProject,
      context: {} as ChapterContext,
      chapterNumber: 1,
    });
    assert.deepEqual(notes, []);
  } finally {
    process.env.AUTO_RESEARCH = '1';
  }

  assert.equal(renderResearchNotes([]), '');
  const rendered = renderResearchNotes([
    {
      query: 'Eiffel Tower',
      provider: 'wikipedia',
      results: [
        {
          title: 'Eiffel Tower',
          url: 'https://en.wikipedia.org/wiki/Eiffel_Tower',
          snippet: 'A tower in Paris.',
        },
      ],
    },
  ]);
  assert.match(rendered, /Search: Eiffel Tower \[wikipedia\]/);
  assert.match(rendered, /Eiffel Tower \(https:\/\/en\.wikipedia\.org\/wiki\/Eiffel_Tower\): A tower in Paris\./);
});
