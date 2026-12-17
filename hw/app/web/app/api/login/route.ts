/**
 * POST /api/login (FR-01 · DESIGN §6.2)
 * body: JSON { username, password } หรือ form (username, password)
 *   200 { user: { id, username, role, unit }, redirect } + cookie cc_session
 *   401 { error } ผิด → ไม่สร้างเซสชัน (หน้า /login แสดงใน login-error)
 * ส่งจาก <form> ธรรมดา (Accept: text/html) → 303 ไปหน้าแรกของบทบาท หรือ /login?error=1
 */
import { NextResponse, type NextRequest } from 'next/server';
import { authenticate, clearSessionCookie, setSessionCookie } from '@/lib/auth';
import { ROLE_HOME } from '@/lib/access';
import { jsonError, NO_STORE, readBody, redirectTo, serverError, wantsRedirect } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LOGIN_ERROR = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';

export async function POST(req: NextRequest) {
  try {
    const redirectMode = wantsRedirect(req);
    const body = await readBody(req);
    if (!body) return jsonError(400, 'รูปแบบคำขอไม่ถูกต้อง');
    const user = await authenticate(body.username, body.password);
    if (!user) {
      if (redirectMode) {
        const res = redirectTo('/login?error=1');
        clearSessionCookie(res);
        return res;
      }
      const res = jsonError(401, LOGIN_ERROR);
      clearSessionCookie(res);
      return res;
    }
    const to = ROLE_HOME[user.role];
    const res = redirectMode
      ? redirectTo(to)
      : NextResponse.json({ user, redirect: to }, { headers: NO_STORE });
    await setSessionCookie(res, user);
    return res;
  } catch (e) {
    return serverError('POST /api/login', e);
  }
}

