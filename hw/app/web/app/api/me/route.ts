/** GET /api/me → 200 { user, home, menu } ของผู้ที่ล็อกอิน · ไม่ได้ล็อกอิน → 403 (middleware + ตรวจซ้ำ) */
import type { NextRequest } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { ROLE_HOME, ROLE_MENU } from '@/lib/access';
import { jsonError, jsonOk } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return jsonError(403, 'ไม่มีสิทธิ์');
  return jsonOk({ user, home: ROLE_HOME[user.role], menu: ROLE_MENU[user.role] });
}
