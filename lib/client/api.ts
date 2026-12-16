'use client';

import type { SSEEvent } from '@/lib/types';

export class ApiRequestError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.details = details;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const hasJsonBody = options.body !== undefined && !(options.body instanceof FormData);
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      cache: 'no-store',
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiRequestError('Could not reach the Storyloom server. Check that it is running and try again.', 0);
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const payload = (data || {}) as { error?: string; details?: unknown };
    const message =
      typeof payload.error === 'string' && payload.error
        ? payload.error
        : `Request failed with status ${response.status}.`;
    throw new ApiRequestError(message, response.status, payload.details);
  }
  return data as T;
}

/** POST and read a text/event-stream response, dispatching each SSE event. */
export async function streamChapterWrite(
  url: string,
  body: unknown,
  onEvent: (event: SSEEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiRequestError('Could not reach the Storyloom server. Check that it is running and try again.', 0);
  }

  if (!response.ok) {
    const text = await response.text();
    let message = `Request failed with status ${response.status}.`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) message = parsed.error;
    } catch {
      // Keep the generic message.
    }
    throw new ApiRequestError(message, response.status);
  }
  if (!response.body) throw new ApiRequestError('The server returned no stream.', 500);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let sawDone = false;
  let pipelineError: string | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload) return;
    let event: SSEEvent;
    try {
      event = JSON.parse(payload) as SSEEvent;
    } catch {
      return;
    }
    if (event.type === 'done') sawDone = true;
    if (event.type === 'error') pipelineError = event.message;
    onEvent(event);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.replace(/\r/g, '').split('\n')) handleLine(line);
    }
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      // Best-effort cancel of the server stream.
      try {
        await reader.cancel();
      } catch {
        // Ignore.
      }
      throw error;
    }
    throw error;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore.
    }
  }

  if (pipelineError) throw new ApiRequestError(pipelineError, 500);
  if (!sawDone) {
    throw new ApiRequestError('The connection closed before the chapter finished. Check the chapter status and try again.', 500);
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Trigger a browser download for an export; returns an error message instead of navigating on failure. */
export async function downloadExport(projectId: string, format: string, fallbackName: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch(`/api/projects/${projectId}/export?format=${encodeURIComponent(format)}`, { cache: 'no-store' });
    if (!response.ok) {
      let message = `Export failed with status ${response.status}.`;
      try {
        const data = await response.json();
        if (data?.error) message = data.error;
      } catch {
        // Keep generic message.
      }
      return { ok: false, error: message };
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^";]+)"?/i);
    const filename = match?.[1] || fallbackName;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}
