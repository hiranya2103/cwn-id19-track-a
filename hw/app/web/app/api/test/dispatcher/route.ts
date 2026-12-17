/**
 * POST /api/test/dispatcher { "paused": true | false } (DESIGN §6.3 · §4.2) · ENABLE_TEST_API=1 + X-Test-Key
 * paused = true → worker ไม่หยิบ รายการค้าง QUEUED (ใช้ทดสอบ G4 G6)
 *   200 { paused, last_seq, urgent_streak } · body ผิด → 400
 * GET → สถานะปัจจุบัน
 */
import type { NextRequest } from 'next/server';
import { query } from '@/lib/db';
import { jsonError, jsonOk, parseBool, readBody, serverError } from '@/lib/api';
import { dispatcherHooks, guardTestApi } from '@/lib/testApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type State = { paused: boolean; last_seq: number; urgent_streak: number };

export async function POST(req: NextRequest) {
  const denied = guardTestApi(req);
  if (denied) return denied;
  try {
    const body = await readBody(req);
    const paused = body ? parseBool(body.paused) : null;
    if (paused === null || !body || !('paused' in body)) {
      return jsonError(400, 'ต้องส่ง {"paused": true} หรือ {"paused": false}');
    }
    const rows = await query<State>(
      `INSERT INTO dispatcher_state (id, paused) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused
       RETURNING paused, last_seq, urgent_streak`,
      [paused],
    );
    const hooks = dispatcherHooks();
    try {
      hooks?.onPausedChange?.(paused);
      if (!paused) hooks?.wake?.();
    } catch (e) {
      console.error('[test/dispatcher] dispatcher hook:', (e as Error).message);
    }
    return jsonOk(rows[0]);
  } catch (e) {
    return serverError('POST /api/test/dispatcher', e);
  }
}

export async function GET(req: NextRequest) {
  const denied = guardTestApi(req);
  if (denied) return denied;
  try {
    const rows = await query<State>(`SELECT paused, last_seq, urgent_streak FROM dispatcher_state WHERE id = 1`);
    return jsonOk(rows[0] ?? { paused: false, last_seq: 0, urgent_streak: 0 });
  } catch (e) {
    return serverError('GET /api/test/dispatcher', e);
  }
}
