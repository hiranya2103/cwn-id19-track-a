/**
 * POST /api/batches · รับชุดภาพ (FR-02 · FR-03 · DESIGN §4.1 · BR-G1 G2 G3 G6 G12)
 *
 * คำขอ: multipart/form-data
 *   - ไฟล์ภาพ 1–30 ไฟล์ (ชื่อ field ใดก็ได้ · หน้า /submit ใช้ "files")
 *   - urgent = "true" | "1" | "on" (ไม่ส่ง = ชุดปกติ) · รับจาก query ?urgent=1 ได้ด้วย
 *   - หน่วยงานมาจากบัญชีเสมอ (ผู้ใช้เลือกหน่วยอื่นไม่ได้ · field unit ถูกข้าม)
 *
 * คำตอบ:
 *   201 { batch_id, unit, urgent, count, received_at, items: [{ id, pos, filename }] }
 *   400 { error, rule: "G1" | "G2" | "G3" | "BODY" }        ไม่เขียนฐานข้อมูล
 *   403 { error }                                         ไม่ใช่ผู้ส่งงาน (BR-G12)
 *   429 { error, rule: "G6", retry_after } + Retry-After    ชุดปกติและ P + n เกินเพดาน · ไม่เขียนฐานข้อมูล
 *
 * G6: ในธุรกรรมเดียว pg_advisory_xact_lock(6) → นับ P → ตัดสิน → INSERT → COMMIT
 *     2 ชุดที่ส่งพร้อมกันจึงนับ P ต่อกันถูกต้อง · ชุดด่วนไม่นับและไม่ถูกปฏิเสธด้วย G6
 * หน้าเว็บต้องเรียกด้วย fetch (ไม่ใช่ Server Action) เพื่อให้ได้ 429 + Retry-After จริง
 */
import type { NextRequest } from 'next/server';
import { requireApiRole } from '@/lib/auth';
import { withTransaction } from '@/lib/db';
import { jsonError, jsonOk, parseBool, serverError } from '@/lib/api';
import {
  G1_MAX_FILES,
  G1_MIN_FILES,
  G2_MAX_BYTES,
  G3_URGENT_MAX_FILES,
  g1Ok,
  g2Ok,
  g3Ok,
  g6Check,
  imageKind,
  type ImageKind,
} from '@/lib/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** key ของ pg_advisory_xact_lock สำหรับ G6 (DESIGN §4.1) */
const G6_LOCK_KEY = 6;

/** ขนาด body สูงสุดที่ยังเป็นชุดที่ถูกได้ (30 ภาพ × 5 MB + ส่วนหัว multipart) · ใหญ่กว่านี้ผิด G1 หรือ G2 แน่นอน */
const MAX_BODY_BYTES = G1_MAX_FILES * G2_MAX_BYTES + 8 * 1024 * 1024;

const MAX_FILENAME_CHARS = 200;

const nf = new Intl.NumberFormat('en-US');

type Accepted = { name: string; buf: Buffer };

class G6Rejected extends Error {
  constructor(
    readonly pending: number,
    readonly retryAfter: number,
  ) {
    super('G6');
  }
}

function badRequest(rule: 'G1' | 'G2' | 'G3' | 'BODY', error: string, extra: Record<string, unknown> = {}) {
  return jsonError(400, error, { rule, ...extra });
}

/** ชื่อไฟล์ที่บันทึก: ตัด path และอักขระควบคุม · ว่าง → image_<pos>.<ext> */
function cleanFilename(raw: string, pos: number, kind: ImageKind): string {
  const base = raw.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!base) return `image_${pos}.${kind}`;
  const chars = Array.from(base);
  return chars.length > MAX_FILENAME_CHARS ? chars.slice(0, MAX_FILENAME_CHARS).join('') : base;
}

function displayName(f: File, pos: number): string {
  const n = f.name.replace(/^.*[\\/]/, '').trim();
  return n ? `"${n}"` : `ไฟล์ที่ ${pos}`;
}

export async function POST(req: NextRequest) {
  // 1 · สิทธิ์ (BR-G12): ผู้ส่งงานเท่านั้น · หน่วยงาน = หน่วยงานของบัญชี
  const auth = await requireApiRole(req, 'staff');
  if (auth.res) return auth.res;
  const user = auth.user;
  if (!user.unit) return jsonError(403, 'บัญชีนี้ไม่มีหน่วยงาน จึงส่งงานไม่ได้');
  const unit = user.unit;

  try {
    // 2 · อ่าน multipart
    const ct = (req.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('multipart/form-data')) {
      return badRequest('BODY', 'ต้องส่งไฟล์ภาพแบบ multipart/form-data');
    }
    const declared = Number(req.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) {
      return badRequest('G2', `ชุดนี้ใหญ่เกินกำหนด: ส่งได้ไม่เกิน ${G1_MAX_FILES} ภาพ ภาพละไม่เกิน 5 MB (${nf.format(G2_MAX_BYTES)} ไบต์)`);
    }
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return badRequest('BODY', 'อ่านไฟล์ที่ส่งมาไม่ได้ กรุณาเลือกไฟล์แล้วส่งใหม่');
    }

    const files: File[] = [];
    for (const [, v] of form.entries()) {
      if (typeof v === 'string') continue;
      if (v.name === '' && v.size === 0) continue; // input file ที่ไม่ได้เลือกไฟล์
      files.push(v);
    }
    const n = files.length;

    let urgent = parseBool(form.get('urgent'));
    if (urgent === null) urgent = parseBool(req.nextUrl.searchParams.get('urgent'));
    urgent = urgent === true;

    // 3 · G1 · 1 ≤ n ≤ 30
    if (!g1Ok(n)) {
      return badRequest(
        'G1',
        n < G1_MIN_FILES
          ? 'กรุณาเลือกภาพอย่างน้อย 1 ภาพ'
          : `ส่งได้ชุดละ ${G1_MIN_FILES}–${G1_MAX_FILES} ภาพ (ชุดนี้มี ${n} ภาพ) · ไม่ได้บันทึกรายการใด`,
        { count: n },
      );
    }

    // 4 · G2 · ทุกไฟล์ ≤ 5,242,880 ไบต์ และ magic bytes เป็น JPG/PNG · ผิดไฟล์เดียวปฏิเสธทั้งชุด
    const kinds: ImageKind[] = [];
    for (let i = 0; i < n; i++) {
      const f = files[i];
      if (f.size > G2_MAX_BYTES) {
        return badRequest(
          'G2',
          `${displayName(f, i + 1)} ขนาด ${nf.format(f.size)} ไบต์ เกิน 5 MB (${nf.format(G2_MAX_BYTES)} ไบต์) · ไม่ได้บันทึกรายการใดในชุด`,
          { file: f.name, size: f.size },
        );
      }
      const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
      const kind = imageKind(head);
      if (!kind || !g2Ok(f.size, head)) {
        return badRequest('G2', `${displayName(f, i + 1)} ไม่ใช่ภาพ JPG หรือ PNG · ไม่ได้บันทึกรายการใดในชุด`, {
          file: f.name,
        });
      }
      kinds.push(kind);
    }

    // 5 · G3 · ชุดด่วนไม่เกิน 5 ภาพ
    if (!g3Ok(urgent, n)) {
      return badRequest('G3', `ชุดด่วนส่งได้ไม่เกิน ${G3_URGENT_MAX_FILES} ภาพ (ชุดนี้มี ${n} ภาพ) · ไม่ได้บันทึกรายการใด`, {
        count: n,
      });
    }

    // อ่านไฟล์ทั้งหมดก่อนเริ่มธุรกรรม เพื่อให้ถือ lock ของ G6 สั้นที่สุด
    const accepted: Accepted[] = [];
    for (let i = 0; i < n; i++) {
      accepted.push({
        name: cleanFilename(files[i].name, i + 1, kinds[i]),
        buf: Buffer.from(await files[i].arrayBuffer()),
      });
    }

    // 6 · G6 + INSERT ในธุรกรรมเดียว
    const isUrgent = urgent;
    const out = await withTransaction(async (c) => {
      if (!isUrgent) {
        await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [G6_LOCK_KEY]);
        const r = await c.query<{ p: number }>(
          `SELECT count(*)::int AS p FROM items WHERE NOT urgent AND state IN ('QUEUED', 'PROCESSING')`,
        );
        const pending = r.rows[0]?.p ?? 0;
        const g6 = g6Check(pending, n);
        if (!g6.ok) throw new G6Rejected(pending, g6.retryAfter); // → ROLLBACK
      }

      const b = await c.query<{ id: string; received_at: Date }>(
        `INSERT INTO batches (user_id, unit, urgent, received_at)
         VALUES ($1::int, $2::text, $3::boolean, now())
         RETURNING id, received_at`,
        [user.id, unit, isUrgent],
      );
      const batch = b.rows[0];

      // received_at = now() ของธุรกรรมนี้ (ค่าเดียวกันทั้งชุด) · เรียงในชุดด้วย pos
      const params: unknown[] = [batch.id, unit, isUrgent];
      const rows: string[] = [];
      accepted.forEach((f, i) => {
        const k = params.length;
        params.push(i + 1, f.name, f.buf);
        rows.push(
          `($1::uuid, $${k + 1}::int, $${k + 2}::text, $${k + 3}::bytea, $2::text, $3::boolean, now(), 'QUEUED', 0, now())`,
        );
      });
      const it = await c.query<{ id: string; pos: number; filename: string }>(
        `INSERT INTO items (batch_id, pos, filename, image, unit, urgent, received_at, state, attempts, next_try_at)
         VALUES ${rows.join(',\n')}
         RETURNING id, pos, filename`,
        params,
      );
      return { batch, items: it.rows.sort((a, z) => a.pos - z.pos) };
    });

    wakeDispatcher();

    return jsonOk(
      {
        batch_id: out.batch.id,
        unit,
        urgent: isUrgent,
        count: out.items.length,
        received_at: out.batch.received_at,
        items: out.items,
      },
      201,
    );
  } catch (e) {
    if (e instanceof G6Rejected) {
      const s = e.retryAfter;
      return jsonError(
        429,
        `คิวงานปกติเต็ม (รอประมวลผล ${nf.format(e.pending)} รายการ) · ลองส่งใหม่อีกครั้งใน ${s} วินาที · ชุดด่วนยังส่งได้ · ไม่ได้บันทึกรายการใด`,
        { rule: 'G6', retry_after: s, pending: e.pending },
        { 'Retry-After': String(s) },
      );
    }
    return serverError('POST /api/batches', e);
  }
}

/**
 * ปลุก Dispatcher ให้หยิบงานทันที (ถ้า lib/dispatcher.ts ลงทะเบียน hook ไว้) · ไม่มี hook = รอรอบถัดไปตามปกติ
 * hook: globalThis[Symbol.for('coolercheck.dispatcher.hooks')] = { wake?(): void, onReset?(): void | Promise<void>, onPausedChange?(paused: boolean): void }
 */
function wakeDispatcher(): void {
  try {
    const hooks = (globalThis as Record<symbol, { wake?: () => void } | undefined>)[
      Symbol.for('coolercheck.dispatcher.hooks')
    ];
    hooks?.wake?.();
  } catch {
    /* ไม่มีผลต่อการรับชุด */
  }
}
