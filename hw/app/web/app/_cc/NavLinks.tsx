'use client';
/** เมนูตามบทบาท · ไฮไลต์หน้าปัจจุบันด้วยสีหลัก */
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname() || '';
  return (
    <nav className="cc-nav">
      {items.map((m) => {
        const active = path === m.href || path.startsWith(`${m.href}/`);
        return (
          <Link
            key={m.href}
            href={m.href}
            className={active ? 'active' : undefined}
            data-testid={`nav-${m.href.replace(/^\//, '')}`}
          >
            {m.label}
          </Link>
        );
      })}
    </nav>
  );
}
