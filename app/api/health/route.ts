import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/index';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const db = getDb();
    db.prepare('SELECT 1 AS ok').get();
    return NextResponse.json({ ok: true, database: 'ok', time: new Date().toISOString() });
  } catch (error) {
    console.error('[health] database check failed:', error);
    return NextResponse.json({ ok: false, database: 'error' }, { status: 503 });
  }
}
