import { ApiError, handleRouteError, parseChapterNumber, readJson } from '@/lib/api/helpers';
import { assertStoryEditable, requireProject } from '@/lib/api/guards';
import { writeRequestSchema } from '@/lib/api/validation';
import { getChapterByNumber, getNextIncompleteChapter } from '@/lib/db/chapters';
import { ensurePreviousWorkReady } from '@/lib/pipeline/preflight';
import { runChapterPipeline } from '@/lib/pipeline/write';
import {
  acquireProjectLock,
  heartbeatProjectLock,
  newLockOwner,
  releaseProjectLock,
  PROJECT_LOCK_HEARTBEAT_MS,
} from '@/lib/jobs/project-lock';
import type { SSEEvent } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Params = { params: Promise<{ id: string; n: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, n } = await params;
    const chapterNumber = parseChapterNumber(n);
    const project = requireProject(id);
    assertStoryEditable(id, 'writing a chapter');
    const body = await readJson(request);
    const parsed = writeRequestSchema.parse(body);
    const chapter = getChapterByNumber(id, chapterNumber);
    if (!chapter) throw new ApiError(404, `Chapter ${chapterNumber} not found.`);

    if (parsed.mode === 'write') {
      if (project.status === 'draft' || project.status === 'planned') {
        throw new ApiError(409, 'Approve the blueprint before writing chapters.');
      }
      if (chapter.status === 'completed') {
        throw new ApiError(409, `Chapter ${chapterNumber} is already complete. Use Regenerate to create a new version.`);
      }
      const next = getNextIncompleteChapter(id);
      if (next && next.chapterNumber !== chapterNumber) {
        throw new ApiError(409, `Chapters must be written in order. The next chapter to write is Chapter ${next.chapterNumber}.`);
      }
    } else if (chapter.status !== 'completed') {
      throw new ApiError(409, 'Only a completed chapter can be regenerated.');
    }

    // Run the previous-work check before opening the SSE stream so incomplete
    // chapters or stale story memory return a real 409 JSON response instead
    // of a 200 stream that fails in its first event.
    await ensurePreviousWorkReady(id, chapterNumber, { repair: false });

    // One writer per project: background jobs, blueprint generation, and other
    // tabs all contend for the same lock.
    const lockOwner = newLockOwner('write');
    if (!acquireProjectLock(id, lockOwner, 'write')) {
      throw new ApiError(409, 'Another write or background task is using this project. Wait for it to finish and try again.');
    }

    try {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          let lockLost = false;
          const send = (event: SSEEvent) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            } catch {
              closed = true;
            }
          };

          // The pipeline is aborted when the client disconnects or the lock is lost.
          const runController = new AbortController();
          const onRequestAbort = () => runController.abort();
          if (request.signal.aborted) runController.abort();
          else request.signal.addEventListener('abort', onRequestAbort, { once: true });
          const lockTimer = setInterval(() => {
            if (!heartbeatProjectLock(id, lockOwner)) {
              lockLost = true;
              runController.abort();
            }
          }, PROJECT_LOCK_HEARTBEAT_MS);
          lockTimer.unref?.();

          void runChapterPipeline(id, chapterNumber, {
            mode: parsed.mode,
            instructions: parsed.instructions,
            versionLabel: parsed.mode === 'regenerate' ? 'Regenerated' : 'Generated',
            onEvent: send,
            signal: runController.signal,
          })
            .catch((error: unknown) => {
              const message = lockLost
                ? 'Another process took over this project. The interrupted draft is saved in the chapter history.'
                : error instanceof Error
                  ? error.message
                  : String(error);
              send({ type: 'error', message });
            })
            .finally(() => {
              clearInterval(lockTimer);
              request.signal.removeEventListener('abort', onRequestAbort);
              releaseProjectLock(id, lockOwner);
              if (closed) return;
              try {
                controller.close();
              } catch {
                // The client may already have closed the connection.
              }
              closed = true;
            });
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    } catch (error) {
      releaseProjectLock(id, lockOwner);
      throw error;
    }
  } catch (error) {
    return handleRouteError(error);
  }
}
