/**
 * ล็อกอิน · session cookie · บทบาท · หน่วยงาน (FR-01 · FR-12 · BR-G12) · ฝั่ง Node เท่านั้น
 * middleware.ts (edge) ให้ import จาก lib/session.ts แทน
 *
 * สิทธิ์ (BR-G12):
 *   staff    → ส่งงานและดูผลเฉพาะหน่วยงานตัวเอง (unit)
 *   reviewer → ดูทุกหน่วย · แก้ผล · รายงาน
 *   admin    → /telemetry อย่างเดียว
 */
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { query } from './db';
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  SESSION_TTL_SECONDS,
  signSession,
  verifySession,
  type Role,
  type SessionUser,
  type Unit,
} from './session';

export { SESSION_COOKIE, signSession, verifySession };
export type { Role, SessionUser, Unit };

export const ROLE_LABEL: Record<Role, string> = {
  staff: 'ผู้ส่งงาน',
  reviewer: 'ผู้ตรวจทาน',
  admin: 'ผู้ดูแลระบบ',
};

export const UNIT_LABEL: Record<Unit, string> = {
  U1: 'U1 เขตเหนือ',
  U2: 'U2 เขตใต้',
};

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

// hash สำรองให้ชื่อผู้ใช้ที่ไม่มีอยู่ใช้เวลาตรวจใกล้เคียงกัน
let dummyHash: Promise<string> | null = null;

/** ตรวจชื่อผู้ใช้ + รหัสผ่าน · คืน SessionUser หรือ null (ผิดทั้งสองกรณีคืน null เหมือนกัน) */
export async function authenticate(username: unknown, password: unknown): Promise<SessionUser | null> {
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  if (!username || !password || username.length > 100 || password.length > 200) return null;
  const rows = await query<SessionUser & { password_hash: string }>(
    `SELECT id, username, role, unit, password_hash FROM users WHERE username = $1`,
    [username.trim()],
  );
  const row = rows[0];
  const target = row?.password_hash ?? (await (dummyHash ??= hashPassword('dummy-password')));
  const ok = await bcrypt.compare(password, target);
  if (!row || !ok) return null;
  return { id: row.id, username: row.username, role: row.role, unit: row.unit };
}

/** ตั้ง session cookie ลงใน response (ใช้ใน POST /api/login) */
export async function setSessionCookie(res: NextResponse, user: SessionUser): Promise<void> {
  res.cookies.set(SESSION_COOKIE, await signSession(user), {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, '', { ...SESSION_COOKIE_OPTIONS, maxAge: 0 });
}

/** ผู้ใช้จาก Request (Route Handler) */
export function getUserFromRequest(req: NextRequest | Request): Promise<SessionUser | null> {
  const token =
    'cookies' in req && typeof (req as NextRequest).cookies?.get === 'function'
      ? (req as NextRequest).cookies.get(SESSION_COOKIE)?.value
      : parseCookie(req.headers.get('cookie'), SESSION_COOKIE);
  return verifySession(token);
}

/** ผู้ใช้ของคำขอปัจจุบัน (Server Component / Route Handler) */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return verifySession(store.get(SESSION_COOKIE)?.value);
}

export function hasRole(user: SessionUser | null, ...roles: Role[]): user is SessionUser {
  return !!user && roles.includes(user.role);
}

/** API: ผ่าน → { user } · ไม่ผ่าน → { res } เป็น 403 (FR-12) */
export async function requireApiRole(
  req: NextRequest | Request,
  ...roles: Role[]
): Promise<{ user: SessionUser; res?: undefined } | { user?: undefined; res: NextResponse }> {
  const user = await getUserFromRequest(req);
  if (!hasRole(user, ...roles)) {
    return { res: NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403 }) };
  }
  return { user };
}

/** ผู้ส่งงานเห็นเฉพาะหน่วยงานตัวเอง · ผู้ตรวจทานเห็นทุกหน่วย (null = ไม่จำกัด) */
export function visibleUnit(user: SessionUser): Unit | null {
  return user.role === 'staff' ? user.unit : null;
}

function parseCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}
