/**
 * สิทธิ์ตามเส้นทาง (BR-G12 · FR-12 · DESIGN §6.4) · ใช้ทั้ง middleware.ts และหน้าเว็บ
 * ไม่ import pg/bcrypt/next เพื่อให้ใช้ได้ทุก runtime
 *
 *   staff    → /submit · /results (เฉพาะหน่วยงานตัวเอง)
 *   reviewer → /results (ทุกหน่วย) · แก้ผล · /report
 *   admin    → /telemetry อย่างเดียว
 *
 * ไม่มีสิทธิ์ → หน้า: redirect /login · API: 403
 */
import type { Role } from './session';

export const ROLES: readonly Role[] = ['staff', 'reviewer', 'admin'];

/** หน้าแรกของแต่ละบทบาท (หลังล็อกอิน และเมื่อเปิด "/") */
export const ROLE_HOME: Readonly<Record<Role, string>> = {
  staff: '/submit',
  reviewer: '/results',
  admin: '/telemetry',
};

/** เมนูตามบทบาท (DESIGN §6.6) · เมนูที่ไม่มีสิทธิ์ไม่แสดง */
export const ROLE_MENU: Readonly<Record<Role, ReadonlyArray<{ href: string; label: string }>>> = {
  staff: [
    { href: '/submit', label: 'ส่งงาน' },
    { href: '/results', label: 'ผล' },
  ],
  reviewer: [
    { href: '/results', label: 'ผล' },
    { href: '/report', label: 'รายงานรายวัน' },
  ],
  admin: [{ href: '/telemetry', label: 'สถานะระบบ' }],
};

/** หน้าเว็บที่ต้องมีบทบาทเฉพาะ */
export const PAGE_ROLES: Readonly<Record<string, readonly Role[]>> = {
  '/submit': ['staff'],
  '/results': ['staff', 'reviewer'],
  '/report': ['reviewer'],
  '/telemetry': ['admin'],
};

/** หน้าและ API ที่ไม่ต้องล็อกอิน (API ทดสอบตรวจ X-Test-Key ใน Route Handler เอง) */
const PUBLIC_PAGES = ['/login'];
const PUBLIC_API = ['/api/health', '/api/login', '/api/logout', '/api/test'];

type ApiRule = { prefix: string; method?: string; roles: readonly Role[] };

/** เรียงจากเฉพาะเจาะจงไปกว้าง · ข้อแรกที่ตรงชนะ */
const API_RULES: readonly ApiRule[] = [
  { prefix: '/api/batches', roles: ['staff'] },
  { prefix: '/api/items/', method: 'POST', roles: ['reviewer'] }, // /api/items/[id]/override (G8)
  { prefix: '/api/items', roles: ['staff', 'reviewer'] },
  { prefix: '/api/report', roles: ['reviewer'] }, // /api/report และ /api/report.csv
  { prefix: '/api/telemetry', roles: ['admin'] },
  { prefix: '/api/me', roles: ROLES },
];

export type Decision =
  | { kind: 'allow' }
  | { kind: 'redirect'; to: string } // หน้า: ไม่ได้ล็อกอิน / ไม่มีสิทธิ์ / "/" → หน้าแรกของบทบาท
  | { kind: 'forbidden' }; // API: 403

function matches(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base.endsWith('/') ? base : `${base}/`) || pathname.startsWith(`${base}.`);
}

export function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

/** บทบาทนี้เปิดหน้า/เรียก API นี้ได้หรือไม่ (role = null คือยังไม่ล็อกอิน) */
export function decide(role: Role | null, pathname: string, method = 'GET'): Decision {
  const m = method.toUpperCase();

  if (isApiPath(pathname)) {
    if (PUBLIC_API.some((p) => matches(pathname, p))) return { kind: 'allow' };
    if (!role) return { kind: 'forbidden' };
    for (const r of API_RULES) {
      const hit = r.prefix.endsWith('/') ? pathname.startsWith(r.prefix) : matches(pathname, r.prefix);
      if (hit && (!r.method || r.method === m)) return r.roles.includes(role) ? { kind: 'allow' } : { kind: 'forbidden' };
    }
    return { kind: 'allow' }; // API อื่นที่ล็อกอินแล้ว · Route Handler ตรวจสิทธิ์ละเอียดเอง
  }

  // ไฟล์ใน public/ (logo.svg ฯลฯ)
  if (/\/[^/]+\.[a-z0-9]+$/i.test(pathname)) return { kind: 'allow' };
  if (PUBLIC_PAGES.some((p) => matches(pathname, p))) return { kind: 'allow' };

  const login = `/login?next=${encodeURIComponent(pathname)}`;
  if (!role) return { kind: 'redirect', to: pathname === '/' ? '/login' : login };
  if (pathname === '/') return { kind: 'redirect', to: ROLE_HOME[role] };

  for (const [base, roles] of Object.entries(PAGE_ROLES)) {
    if (matches(pathname, base)) return roles.includes(role) ? { kind: 'allow' } : { kind: 'redirect', to: `${login}&denied=1` };
  }
  return { kind: 'allow' };
}

export function canOpen(role: Role | null, pathname: string): boolean {
  return decide(role, pathname).kind === 'allow';
}
