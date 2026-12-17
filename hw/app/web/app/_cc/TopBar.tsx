/**
 * แถบบนทุกหน้าหลังล็อกอิน (DESIGN §6.6) · พื้น #111827 · CoolerCheck + ป้ายโหมด · เมนูตามบทบาท
 * มุมขวา: ชื่อผู้ใช้ · บทบาท · หน่วยงาน · ปุ่มออกจากระบบ (form POST /api/logout → 303 /login)
 */
import { ROLE_HOME, ROLE_MENU } from '@/lib/access';
import { ROLE_LABEL, UNIT_LABEL, type SessionUser } from '@/lib/auth';
import Logo from './Logo';
import NavLinks from './NavLinks';

export default function TopBar({ user }: { user: SessionUser }) {
  const mode = (process.env.AI_MODE || 'mock').trim().toLowerCase() === 'gpu' ? 'GPU' : 'MOCK';
  const unit = user.unit ? UNIT_LABEL[user.unit] ?? user.unit : 'ทุกหน่วยงาน';
  return (
    <header className="cc-topbar" data-testid="topbar" data-role={user.role}>
      <div className="cc-topbar-inner">
        <a href={ROLE_HOME[user.role]} className="cc-brand">
          <Logo />
          <span className="cc-brand-name">CoolerCheck</span>
          <span className="cc-mode" data-testid="ai-mode" data-mode={mode.toLowerCase()}>
            {mode}
          </span>
        </a>
        <NavLinks items={ROLE_MENU[user.role].map((m) => ({ href: m.href, label: m.label }))} />
        <div className="cc-user">
          <div className="cc-user-box">
            <strong data-testid="nav-user-name">{user.username}</strong>
            <br />
            <span data-testid="nav-user-role" data-role={user.role}>
              {ROLE_LABEL[user.role]}
            </span>
            <span> · </span>
            <span data-testid="nav-user-unit" data-unit={user.unit ?? ''}>
              {user.role === 'admin' ? '—' : unit}
            </span>
          </div>
          <form method="post" action="/api/logout">
            <button type="submit" className="cc-logout" data-testid="logout">
              ออกจากระบบ
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
