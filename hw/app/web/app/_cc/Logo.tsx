/**
 * โลโก้ CoolerCheck · ใช้ public/logo.svg ถ้ามี (B08) ไม่งั้นวาดตู้แช่แบบง่ายสีหลัก #b91c1c
 * Server Component (ตรวจไฟล์ตอน render)
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

let cached: boolean | null = null;
function hasLogoFile(): boolean {
  if (cached === null) {
    try {
      cached = existsSync(join(process.cwd(), 'public', 'logo.svg'));
    } catch {
      cached = false;
    }
  }
  return cached;
}

export default function Logo() {
  if (hasLogoFile()) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/logo.svg" alt="CoolerCheck" />;
  }
  return (
    <svg viewBox="0 0 40 40" role="img" aria-label="CoolerCheck">
      <rect width="40" height="40" rx="9" fill="#b91c1c" />
      <rect x="11" y="6" width="18" height="28" rx="3" fill="#fff" />
      <rect x="13.5" y="9" width="13" height="10" rx="1.5" fill="#fecaca" />
      <rect x="13.5" y="21" width="13" height="10" rx="1.5" fill="#fecaca" />
      <rect x="15" y="11" width="2.6" height="6.5" rx="1" fill="#b91c1c" />
      <rect x="18.7" y="11" width="2.6" height="6.5" rx="1" fill="#ea580c" />
      <rect x="22.4" y="11" width="2.6" height="6.5" rx="1" fill="#16a34a" />
      <path d="M15.5 26.5l2.6 2.6 6-6" stroke="#b91c1c" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
