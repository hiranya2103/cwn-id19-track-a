/**
 * GET /api/items (FR-07 · BR-G12) · ผู้ส่งงาน: เฉพาะหน่วยงานตัวเอง · ผู้ตรวจทาน: ทุกหน่วย (?unit=U1 กรองได้)
 * ผู้ดูแลระบบ / ไม่ได้ล็อกอิน → 403 · ใหม่อยู่บน · ไม่แบ่งหน้า (?limit= ใช้ได้ถ้าต้องการ)
 *   200 { items: ItemDto[], count, pending, role, unit }
 */
import type { NextRequest } from 'next/server';
import { requireApiRole, visibleUnit } from '@/lib/auth';
import { jsonOk, serverError } from '@/lib/api';
import { listItems } from '@/lib/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, 'staff', 'reviewer');
  if (auth.res) return auth.res;
  const user = auth.user;
  try {
    // ผู้ส่งงานที่ไม่มีหน่วยงาน (ไม่ควรเกิด) ไม่เห็นรายการใดเลย
    if (user.role === 'staff' && !user.unit) return jsonOk({ items: [], count: 0, pending: 0, role: user.role, unit: null });
    let unit: string | null = visibleUnit(user);
    if (user.role === 'reviewer') {
      const q = req.nextUrl.searchParams.get('unit')?.trim();
      if (q) unit = q;
    }
    const limitRaw = Number(req.nextUrl.searchParams.get('limit') || 0);
    const items = await listItems(unit, Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined);
    const pending = items.filter((i) => i.state !== 'DONE').length;
    return jsonOk({ items, count: items.length, pending, role: user.role, unit });
  } catch (e) {
    return serverError('GET /api/items', e);
  }
}
