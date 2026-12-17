import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/health → 200 {"status":"ok"} เมื่อเชื่อม db ได้และ migration เสร็จ (DESIGN §6.1) */
export async function GET() {
  try {
    await pool().query('SELECT 1 FROM dispatcher_state WHERE id = 1');
    return NextResponse.json({ status: 'ok' });
  } catch (e) {
    return NextResponse.json({ status: 'error', error: (e as Error).message }, { status: 503 });
  }
}
