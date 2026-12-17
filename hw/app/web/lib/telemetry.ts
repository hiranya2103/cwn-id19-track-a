/**
 * สถานะระบบ (FR-11 · DESIGN §4.4 · §6.4) · ใช้ทั้ง GET /api/telemetry และหน้า /telemetry
 *
 * - pending = P ของ G6 = รายการปกติที่ QUEUED + PROCESSING ทั้งระบบ → telemetry-pending
 * - upstreams จากตาราง upstream_stats (Dispatcher อัปเดตทุกคำตอบ) → upstream-row
 *     upstream → data-upstream (ค่าตามที่บันทึกจาก X-Upstream) · state → data-state · count → data-count
 *     name = ชื่อที่อ่านง่าย (โหมดจำลอง: "mock-ai-1:8201" จาก IP:port) · ไม่รู้จัก = เท่ากับ upstream
 * - state = 'down' เมื่อ (ก) คำตอบล่าสุดจาก upstream นั้นล้มเหลว (last_ok = false) หรือ
 *           (ข) ไม่มีคำตอบจาก upstream นั้นใน 30 วินาทีล่าสุด ขณะที่ upstream อื่นมี · ไม่งั้น 'up'
 *   เวลาคิดด้วย now() ของฐานข้อมูล (ไม่ขึ้นกับนาฬิกาของ container web)
 */
import { lookup } from 'node:dns/promises';
import { query } from './db';

export const UPSTREAM_STALE_SECONDS = 30;

export type UpstreamRow = {
  upstream: string;
  name: string;
  state: 'up' | 'down';
  count: number;
  last_ok: boolean | null;
  last_ok_at: string | null;
  last_at: string | null;
  age_s: number | null;
};

export type Telemetry = {
  pending: number;
  queued: number;
  processing: number;
  urgent_pending: number;
  upstreams: UpstreamRow[];
  dispatcher: { paused: boolean; last_seq: number; urgent_streak: number };
  ai_mode: string;
  now: string;
};

// ── ชื่อ upstream ในโหมดจำลอง: IP ของ container → ชื่อ service (cache ไว้ เพราะ container ที่ถูก stop จะหาย DNS) ──
const NAME_KEY = Symbol.for('coolercheck.telemetry.upstreamNames');
const g = globalThis as unknown as Record<symbol, Map<string, string> | undefined>;
const ipToHost: Map<string, string> = (g[NAME_KEY] ??= new Map());
let lastResolve = 0;

function mockHosts(): Array<{ host: string; port: string }> {
  return (process.env.MOCK_AI_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((u) => {
      try {
        const x = new URL(u);
        return [{ host: x.hostname, port: x.port }];
      } catch {
        return [];
      }
    });
}

async function refreshNames(): Promise<void> {
  const now = Date.now();
  if (now - lastResolve < 10_000) return;
  lastResolve = now;
  await Promise.all(
    mockHosts().map(async ({ host, port }) => {
      try {
        const addrs = await Promise.race([
          lookup(host, { all: true }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('dns timeout')), 500)),
        ]);
        for (const a of addrs) ipToHost.set(`${a.address}:${port}`, `${host}:${port}`);
      } catch {
        /* container ถูก stop · ใช้ค่าที่ cache ไว้ */
      }
    }),
  );
}

export function upstreamName(upstream: string): string {
  return upstream
    .split(',')
    .map((s) => s.trim())
    .map((s) => ipToHost.get(s) ?? s)
    .join(', ');
}

type StatRow = {
  upstream: string;
  count: number;
  last_ok: boolean | null;
  last_ok_at: Date | null;
  last_at: Date | null;
  age_s: number | null;
};

/** กติกา up/down ของ DESIGN §4.4 (แยกไว้เพื่อทดสอบได้) */
export function upstreamStates(rows: Array<{ upstream: string; last_ok: boolean | null; age_s: number | null }>) {
  const recent = (age: number | null) => age !== null && age <= UPSTREAM_STALE_SECONDS;
  return rows.map((r) => {
    if (r.last_ok === false) return 'down' as const; // (ก)
    const othersRecent = rows.some((o) => o.upstream !== r.upstream && recent(o.age_s));
    if (!recent(r.age_s) && othersRecent) return 'down' as const; // (ข)
    return 'up' as const;
  });
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export async function telemetry(): Promise<Telemetry> {
  const [counts, stats, ds] = await Promise.all([
    query<{ pending: number; queued: number; processing: number; urgent_pending: number; now: Date }>(
      `SELECT count(*) FILTER (WHERE NOT urgent)::int                         AS pending,
              count(*) FILTER (WHERE state = 'QUEUED')::int                    AS queued,
              count(*) FILTER (WHERE state = 'PROCESSING')::int                AS processing,
              count(*) FILTER (WHERE urgent)::int                              AS urgent_pending,
              now()                                                            AS now
         FROM items WHERE state IN ('QUEUED', 'PROCESSING')`,
    ),
    query<StatRow>(
      `SELECT upstream, count, last_ok, last_ok_at, COALESCE(last_at, last_ok_at) AS last_at,
              EXTRACT(EPOCH FROM (now() - COALESCE(last_at, last_ok_at)))::float8 AS age_s
         FROM upstream_stats
        ORDER BY upstream`,
    ),
    query<{ paused: boolean; last_seq: number; urgent_streak: number }>(
      `SELECT paused, last_seq, urgent_streak FROM dispatcher_state WHERE id = 1`,
    ),
    refreshNames(),
  ]);

  const states = upstreamStates(stats);
  const c = counts[0];
  return {
    pending: c?.pending ?? 0,
    queued: c?.queued ?? 0,
    processing: c?.processing ?? 0,
    urgent_pending: c?.urgent_pending ?? 0,
    upstreams: stats.map((r, i) => ({
      upstream: r.upstream,
      name: upstreamName(r.upstream),
      state: states[i],
      count: r.count,
      last_ok: r.last_ok,
      last_ok_at: iso(r.last_ok_at),
      last_at: iso(r.last_at),
      age_s: r.age_s === null ? null : Math.round(r.age_s * 10) / 10,
    })),
    dispatcher: ds[0] ?? { paused: false, last_seq: 0, urgent_streak: 0 },
    ai_mode: process.env.AI_MODE || 'mock',
    now: iso(c?.now ?? new Date())!,
  };
}
