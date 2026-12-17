/**
 * ตรวจสิทธิ์ทุกหน้าและ API ตาม BR-G12 (FR-12 · DESIGN §6.4)
 *   ไม่มีสิทธิ์ → หน้า: redirect /login · API: 403 { error }
 * กติกาอยู่ที่ lib/access.ts · Route Handler ตรวจซ้ำอีกชั้น
 * /api/batches ไม่ผ่าน middleware (ไม่ต้อง buffer body ชุดภาพ 150 MB ซ้ำ) และตรวจสิทธิ์ใน route เอง
 */
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from '@/lib/session';
import { decide } from '@/lib/access';

/**
 * origin ที่เบราว์เซอร์ใช้จริง (จาก Host / X-Forwarded-*) · req.url ของ Next เป็นที่อยู่ภายใน container
 * (http://localhost:3000) ถ้าใช้ตรง ๆ เบราว์เซอร์ที่เปิด http://127.0.0.1:3430 จะถูกส่งไปพอร์ตที่ไม่ได้เปิด
 */
function publicOrigin(req: NextRequest): string {
  const first = (v: string | null) => v?.split(',')[0]?.trim() || '';
  const host = first(req.headers.get('x-forwarded-host')) || first(req.headers.get('host'));
  if (!host || !/^[A-Za-z0-9.\-:[\]]+$/.test(host)) return new URL(req.url).origin;
  const proto = first(req.headers.get('x-forwarded-proto')) === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  const d = decide(user?.role ?? null, pathname, req.method);
  if (d.kind === 'allow') return NextResponse.next();
  if (d.kind === 'forbidden') {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.redirect(new URL(d.to, publicOrigin(req)), 307);
}

export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|api/batches).*)'],
};
