/**
 * Session cookie แบบลงลายมือชื่อ HMAC-SHA256 (Web Crypto) · ใช้ได้ทั้ง middleware (edge) และ Node
 * เนื้อ cookie = base64url(JSON {id, username, role, unit, exp}) + "." + base64url(HMAC)
 * ไม่ import pg/bcrypt ในไฟล์นี้ เพื่อให้ middleware.ts import ได้
 */
export type Role = 'staff' | 'reviewer' | 'admin';
export type Unit = 'U1' | 'U2';

export type SessionUser = {
  id: number;
  username: string;
  role: Role;
  unit: Unit | null;
};

export const SESSION_COOKIE = 'cc_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: false, // เปิดผ่าน http://127.0.0.1:3430
  sameSite: 'lax' as const,
  path: '/',
};

const enc = new TextEncoder();
const dec = new TextDecoder();

function secret(): string {
  return process.env.SESSION_SECRET || 'coolercheck-dev-session-secret';
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

let keyPromise: Promise<CryptoKey> | null = null;
function hmacKey(): Promise<CryptoKey> {
  return (keyPromise ??= crypto.subtle.importKey(
    'raw',
    enc.encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  ));
}

export async function signSession(user: SessionUser, ttlSeconds = SESSION_TTL_SECONDS): Promise<string> {
  const payload = { ...user, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

/** คืนผู้ใช้จาก cookie ที่ลายมือชื่อถูกและยังไม่หมดอายุ · ไม่งั้น null */
export async function verifySession(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  try {
    const sig = fromB64url(token.slice(dot + 1));
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(), sig, enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(dec.decode(fromB64url(body)));
    if (typeof p.exp !== 'number' || p.exp < Math.floor(Date.now() / 1000)) return null;
    if (!['staff', 'reviewer', 'admin'].includes(p.role)) return null;
    return { id: Number(p.id), username: String(p.username), role: p.role, unit: p.unit ?? null };
  } catch {
    return null;
  }
}
