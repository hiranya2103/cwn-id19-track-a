/**
 * POST /api/test/reset (DESIGN §6.3 · §4.2) · ENABLE_TEST_API=1 + X-Test-Key
 * ล้างรายการ ผล ประวัติแก้ผล (รายงานคิดจากรายการ จึงหายไปด้วย) และ upstream_stats · คงบัญชี
 * dispatcher_state: paused = false · last_seq = 0 (data-seq เริ่มที่ 1 อีกครั้ง) · urgent_streak = 0
 * แล้วเรียก POST {mock}/reset ทุกตัวใน MOCK_AI_URLS เพื่อล้างตัวนับ fail2
 *   200 { ok: true, mock: [{ url, ok, status? , error? }] }
 */
import type { NextRequest } from 'next/server';
import { withTransaction } from '@/lib/db';
import { jsonOk, serverError } from '@/lib/api';
import { dispatcherHooks, guardTestApi } from '@/lib/testApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MOCK_RESET_TIMEOUT_MS = 5_000;

async function resetDb(): Promise<void> {
  await withTransaction(async (c) => {
    // ล็อกแถว dispatcher_state ก่อน (ลำดับเดียวกับการหยิบของ Dispatcher) เพื่อไม่ให้ deadlock กับ TRUNCATE
    await c.query('SELECT 1 FROM dispatcher_state WHERE id = 1 FOR UPDATE');
    await c.query('TRUNCATE overrides, items, batches, upstream_stats RESTART IDENTITY');
    await c.query(
      `INSERT INTO dispatcher_state (id, paused, last_seq, urgent_streak) VALUES (1, false, 0, 0)
       ON CONFLICT (id) DO UPDATE SET paused = false, last_seq = 0, urgent_streak = 0`,
    );
  });
}

async function resetMocks(): Promise<Array<{ url: string; ok: boolean; status?: number; error?: string }>> {
  const urls = (process.env.MOCK_AI_URLS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Promise.all(
    urls.map(async (url) => {
      try {
        const r = await fetch(`${url}/reset`, {
          method: 'POST',
          headers: process.env.AI_API_KEY ? { Authorization: `Bearer ${process.env.AI_API_KEY}` } : {},
          signal: AbortSignal.timeout(MOCK_RESET_TIMEOUT_MS),
          cache: 'no-store',
        });
        return { url, ok: r.ok, status: r.status };
      } catch (e) {
        // mock ที่ถูก stop (ทดสอบ failover) ไม่ทำให้ reset ล้ม · ตัวนับ fail2 อยู่ใน volume ร่วม ล้างตัวเดียวก็พอ
        return { url, ok: false, error: (e as Error).message };
      }
    }),
  );
}

export async function POST(req: NextRequest) {
  const denied = guardTestApi(req);
  if (denied) return denied;
  try {
    try {
      await resetDb();
    } catch (e) {
      if ((e as { code?: string }).code !== '40P01') throw e; // deadlock → ลองอีกครั้ง
      await resetDb();
    }
    const mock = await resetMocks();
    const hooks = dispatcherHooks();
    try {
      await hooks?.onReset?.();
      hooks?.onPausedChange?.(false);
      hooks?.wake?.();
    } catch (e) {
      console.error('[test/reset] dispatcher hook:', (e as Error).message);
    }
    return jsonOk({ ok: true, paused: false, mock });
  } catch (e) {
    return serverError('POST /api/test/reset', e);
  }
}
