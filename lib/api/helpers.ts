import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { LLMError } from '@/lib/llm';
import { ExportError } from '@/lib/export/data';
import { ContextError } from '@/lib/pipeline/context';
import { PreviousWorkError } from '@/lib/pipeline/preflight';
import { BlueprintError } from '@/lib/pipeline/blueprint';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function jsonError(message: string, status = 400, details?: unknown): NextResponse {
  return NextResponse.json({ error: message, ...(details !== undefined ? { details } : {}) }, { status });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON.');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return jsonError(error.message, error.status, error.details);
  }
  if (error instanceof ZodError) {
    const messages = error.issues.slice(0, 6).map((issue) => {
      const path = issue.path.length ? issue.path.join('.') : 'body';
      return `${path}: ${issue.message}`;
    });
    return jsonError(messages.join('; ') || 'Validation failed.', 400, {
      issues: error.issues.slice(0, 12).map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  if (error instanceof BlueprintError || error instanceof ContextError || error instanceof ExportError) {
    return jsonError(error.message, 400);
  }
  if (error instanceof PreviousWorkError) {
    return jsonError(error.message, 409, { report: error.report });
  }
  if (error instanceof LLMError) {
    let status = 502;
    if (error.code === 'config' || error.code === 'demo_invalid') status = 400;
    else if (error.status === 429) status = 429;
    else if (error.status === 401 || error.status === 403) status = 502;
    return jsonError(error.message, status);
  }
  const raw = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint failed/i.test(raw)) {
    return jsonError('A conflicting record already exists. Refresh and try again.', 409);
  }
  if (/FOREIGN KEY constraint failed/i.test(raw)) {
    return jsonError('That change conflicts with a linked record. Refresh and try again.', 409);
  }
  console.error('[api] Unhandled route error:', error);
  return jsonError('Internal server error.', 500);
}

export function parseChapterNumber(value: string): number {
  if (!/^\d+$/.test(value)) throw new ApiError(400, 'Chapter number must be a positive integer.');
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 200) throw new ApiError(400, 'Chapter number is out of range.');
  return n;
}
