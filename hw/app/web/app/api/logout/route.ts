/**
 * POST /api/logout · ลบ session cookie
 *   fetch → 200 { ok: true, redirect: "/login" } · <form> → 303 /login · GET → 303 /login
 */
import { NextResponse, type NextRequest } from 'next/server';
import { clearSessionCookie } from '@/lib/auth';
import { NO_STORE, redirectTo, wantsRedirect } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function redirectToLogin(_req: NextRequest): NextResponse {
  const res = redirectTo('/login');
  clearSessionCookie(res);
  return res;
}

export async function POST(req: NextRequest) {
  if (wantsRedirect(req)) return redirectToLogin(req);
  const res = NextResponse.json({ ok: true, redirect: '/login' }, { headers: NO_STORE });
  clearSessionCookie(res);
  return res;
}

export async function GET(req: NextRequest) {
  return redirectToLogin(req);
}
