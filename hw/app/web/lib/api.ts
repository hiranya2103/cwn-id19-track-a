/**
 * Helper ของ Route Handler (B04) · ฝั่ง Node เท่านั้น
 * รูปแบบ error ทุก API: { "error": "<ข้อความภาษาไทย>" , ...extra } (DESIGN §6.4 · submit-error / override-error)
 */
import { NextResponse } from 'next/server';

export const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export function jsonError(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): NextResponse {
  return NextResponse.json({ error, ...extra }, { status, headers: { ...NO_STORE, ...headers } });
}

export function jsonOk(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** log แล้วตอบ 500 โดยไม่เปิดเผยรายละเอียดภายใน */
export function serverError(where: string, e: unknown): NextResponse {
  console.error(`[api] ${where}:`, e instanceof Error ? e.stack || e.message : e);
  return jsonError(500, 'ระบบขัดข้อง กรุณาลองใหม่');
}

/** อ่าน body เป็น object จาก JSON · x-www-form-urlencoded · multipart (ค่าที่เป็นไฟล์ถูกข้าม) · อ่านไม่ได้ → null */
export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  try {
    if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
      const form = await req.formData();
      const out: Record<string, unknown> = {};
      for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
      return out;
    }
    const text = await req.text();
    if (!text.trim()) return {};
    const v = JSON.parse(text);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** true/false จาก boolean หรือข้อความ ("true" "1" "on" "yes" → true · "false" "0" "off" "no" "" → false) · อื่น ๆ → null */
export function parseBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(s)) return true;
  if (['false', '0', 'off', 'no', ''].includes(s)) return false;
  return null;
}

/** คำขอนี้มาจาก <form> ธรรมดา (ไม่ใช่ fetch ที่ต้องการ JSON) → ตอบเป็น redirect ได้ */
export function wantsRedirect(req: Request): boolean {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  const accept = (req.headers.get('accept') || '').toLowerCase();
  const isForm = ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data');
  return isForm && accept.includes('text/html') && !accept.includes('application/json');
}

/**
 * redirect แบบ Location สัมพัทธ์ (เช่น "/login") สำหรับ Route Handler
 * ไม่ใช้ NextResponse.redirect(new URL(path, req.url)) เพราะ req.url ของ Next เป็นที่อยู่ภายใน container
 * (http://localhost:3000) ไม่ใช่ที่อยู่ที่เบราว์เซอร์เปิด (http://127.0.0.1:3430)
 */
export function redirectTo(path: string, status: 302 | 303 | 307 = 303): NextResponse {
  return new NextResponse(null, { status, headers: { Location: path, ...NO_STORE } });
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
