/**
 * อ่านรายการสำหรับ /results และ GET /api/items (FR-07 · BR-G12 · DESIGN §6.4)
 * ใหม่อยู่บน: ORDER BY received_at DESC (ในชุดเดียวกันเรียงตาม pos) · ไม่แบ่งหน้า
 * ค่าที่คืนตรงกับแอตทริบิวต์ของ result-row:
 *   filename → data-item · unit → data-unit · urgent → data-urgent · status → data-status
 *   original_status → data-original-status · seq → data-seq (null = ว่าง) · attempts → data-attempts
 *   upstream → data-upstream · request_id → data-request-id
 */
import type { PoolClient } from 'pg';
import { query } from './db';
import type { Unit } from './session';
import type { Answer, ItemStatus } from './rules';

export type ItemDto = {
  id: string;
  batch_id: string;
  pos: number;
  filename: string;
  unit: string;
  urgent: boolean;
  received_at: string;
  state: 'QUEUED' | 'PROCESSING' | 'DONE';
  /** สถานะที่แสดง: QUEUED · PROCESSING (ยังไม่จบ) หรือสถานะปัจจุบันหลังแก้ผล */
  status: ItemStatus;
  /** สถานะจากโมเดล (ไม่เปลี่ยนเมื่อแก้ผล) · ยังไม่จบ = เหมือน status */
  original_status: ItemStatus;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  answer: Answer | null;
  /** T = cola + fanta + sprite */
  total: number | null;
  error: string | null;
  done_at: string | null;
  override_count: number;
  overridden: boolean;
};

type Row = {
  id: string;
  batch_id: string;
  pos: number;
  filename: string;
  unit: string;
  urgent: boolean;
  received_at: Date;
  state: ItemDto['state'];
  status: string | null;
  model_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  answer: Partial<Answer> | null;
  error: string | null;
  done_at: Date | null;
  override_count: number;
};

const SELECT_ITEMS = `
  SELECT i.id, i.batch_id, i.pos, i.filename, i.unit, i.urgent, i.received_at, i.state, i.status,
         i.model_status, i.seq, i.attempts, i.upstream, i.request_id, i.answer, i.error, i.done_at,
         (SELECT count(*) FROM overrides o WHERE o.item_id = i.id)::int AS override_count
    FROM items i`;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function toItemDto(r: Row): ItemDto {
  const done = r.state === 'DONE';
  const status = (done ? r.status ?? 'ERROR' : r.state) as ItemStatus;
  const original = (done ? r.model_status ?? r.status ?? 'ERROR' : r.state) as ItemStatus;
  const answer =
    r.answer && typeof r.answer === 'object'
      ? { cola: num(r.answer.cola), fanta: num(r.answer.fanta), sprite: num(r.answer.sprite) }
      : null;
  return {
    id: r.id,
    batch_id: r.batch_id,
    pos: r.pos,
    filename: r.filename,
    unit: r.unit,
    urgent: r.urgent,
    received_at: new Date(r.received_at).toISOString(),
    state: r.state,
    status,
    original_status: original,
    seq: r.seq,
    attempts: r.attempts,
    upstream: r.upstream,
    request_id: r.request_id,
    answer,
    total: answer ? answer.cola + answer.fanta + answer.sprite : null,
    error: r.error,
    done_at: r.done_at ? new Date(r.done_at).toISOString() : null,
    override_count: r.override_count,
    overridden: r.override_count > 0 || (done && !!r.model_status && !!r.status && r.model_status !== r.status),
  };
}

/** unit = null → ทุกหน่วยงาน (ผู้ตรวจทาน) · ผู้ส่งงานส่ง unit ของบัญชีเสมอ */
export async function listItems(unit: Unit | string | null, limit?: number): Promise<ItemDto[]> {
  const params: unknown[] = [unit];
  let sql = `${SELECT_ITEMS}
   WHERE ($1::text IS NULL OR i.unit = $1::text)
   ORDER BY i.received_at DESC, i.batch_id, i.pos`;
  if (limit && Number.isInteger(limit) && limit > 0) {
    params.push(limit);
    sql += ` LIMIT $2`;
  }
  const rows = await query<Row>(sql, params);
  return rows.map(toItemDto);
}

export async function getItem(id: string, c?: PoolClient): Promise<ItemDto | null> {
  const sql = `${SELECT_ITEMS} WHERE i.id = $1::uuid`;
  const rows = c ? (await c.query<Row>(sql, [id])).rows : await query<Row>(sql, [id]);
  return rows[0] ? toItemDto(rows[0]) : null;
}

export type OverrideDto = {
  id: number;
  item_id: string;
  reviewer_id: number;
  reviewer: string | null;
  old_status: string;
  new_status: string;
  reason: string;
  at: string;
};

export async function listOverrides(itemId: string): Promise<OverrideDto[]> {
  const rows = await query<Omit<OverrideDto, 'at'> & { at: Date }>(
    `SELECT o.id, o.item_id, o.reviewer_id, u.username AS reviewer, o.old_status, o.new_status, o.reason, o.at
       FROM overrides o LEFT JOIN users u ON u.id = o.reviewer_id
      WHERE o.item_id = $1::uuid
      ORDER BY o.at DESC, o.id DESC`,
    [itemId],
  );
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}
