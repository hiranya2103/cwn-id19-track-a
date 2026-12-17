/**
 * POST /api/items/[id]/override { status, reason } · แก้ผล (FR-08 · BR-G8 · DESIGN §2.4)
 *   ผู้ตรวจทานเท่านั้น (อื่น → 403) · status ∈ OK WARN ALERT INVALID · reason ≥ 10 ตัวอักษร (code point หลังตัดช่องว่าง)
 *   แก้ได้เฉพาะรายการที่จบแล้วและไม่เป็น ERROR · model_status (data-original-status) ไม่เปลี่ยน
 *   เก็บประวัติ: สถานะเดิม · สถานะใหม่ · ผู้แก้ · เวลา · เหตุผล
 *   200 { item, override, history } · 400 { error } (ไม่บันทึก) · 404 · 409
 * GET → ประวัติการแก้ (ผู้ตรวจทาน · ผู้ส่งงานเฉพาะหน่วยงานตัวเอง)
 */
import type { NextRequest } from 'next/server';
import { requireApiRole } from '@/lib/auth';
import { withTransaction } from '@/lib/db';
import { jsonError, jsonOk, readBody, serverError, UUID_RE } from '@/lib/api';
import { getItem, listOverrides } from '@/lib/items';
import { charCount, G8_REASON_MIN_CHARS, g8ReasonOk, isModelStatus, MODEL_STATUSES } from '@/lib/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

class HttpFail extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireApiRole(req, 'reviewer');
  if (auth.res) return auth.res;
  const user = auth.user;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(404, 'ไม่พบรายการ');

  try {
    const body = await readBody(req);
    if (!body) return jsonError(400, 'รูปแบบคำขอไม่ถูกต้อง');
    const newStatus = typeof body.status === 'string' ? body.status.trim().toUpperCase() : body.status;
    if (!isModelStatus(newStatus)) {
      return jsonError(400, `สถานะใหม่ต้องเป็น ${MODEL_STATUSES.join(' / ')}`);
    }
    const reason = typeof body.reason === 'string' ? body.reason : '';
    if (!g8ReasonOk(reason)) {
      return jsonError(
        400,
        `เหตุผลต้องมีอย่างน้อย ${G8_REASON_MIN_CHARS} ตัวอักษร (ตอนนี้ ${charCount(reason)} ตัว) · ยังไม่ได้บันทึก`,
        { chars: charCount(reason) },
      );
    }

    const override = await withTransaction(async (c) => {
      const r = await c.query<{ state: string; status: string | null }>(
        `SELECT state, status FROM items WHERE id = $1::uuid FOR UPDATE`,
        [id],
      );
      const it = r.rows[0];
      if (!it) throw new HttpFail(404, 'ไม่พบรายการ');
      if (it.state !== 'DONE' || !isModelStatus(it.status)) {
        throw new HttpFail(409, it.state !== 'DONE' ? 'รายการนี้ยังประมวลผลไม่เสร็จ' : 'รายการที่เป็น ERROR แก้ผลไม่ได้ ให้ส่งภาพใหม่');
      }
      const o = await c.query(
        `INSERT INTO overrides (item_id, reviewer_id, old_status, new_status, reason)
         VALUES ($1::uuid, $2::int, $3, $4, $5)
         RETURNING id, item_id, reviewer_id, old_status, new_status, reason, at`,
        [id, user.id, it.status, newStatus, reason.trim()],
      );
      await c.query(`UPDATE items SET status = $2 WHERE id = $1::uuid`, [id, newStatus]);
      return { ...o.rows[0], reviewer: user.username };
    });

    const [item, history] = await Promise.all([getItem(id), listOverrides(id)]);
    return jsonOk({ item, override, history });
  } catch (e) {
    if (e instanceof HttpFail) return jsonError(e.status, e.message);
    return serverError('POST /api/items/[id]/override', e);
  }
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireApiRole(req, 'reviewer', 'staff');
  if (auth.res) return auth.res;
  const user = auth.user;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(404, 'ไม่พบรายการ');
  try {
    const item = await getItem(id);
    if (!item || (user.role === 'staff' && item.unit !== user.unit)) return jsonError(404, 'ไม่พบรายการ');
    return jsonOk({ item, history: await listOverrides(id) });
  } catch (e) {
    return serverError('GET /api/items/[id]/override', e);
  }
}
