/**
 * Layout ทุกหน้า (DESIGN §6.6 · B06): แถบบนตามบทบาท (เมื่อล็อกอินแล้ว) + build-stamp ท้ายทุกหน้า
 * หน้าย่อยไม่ต้องใส่ TopBar / BuildStamp เอง (ห้ามมี build-stamp ซ้ำ)
 */
import type { ReactNode } from 'react';
import { getCurrentUser } from '@/lib/auth';
import TopBar from './_cc/TopBar';
import BuildStamp from './_cc/BuildStamp';
import './globals.css';

export const metadata = { title: 'CoolerCheck', icons: { icon: '/logo.svg' } };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser().catch(() => null);
  return (
    <html lang="th">
      <body>
        {user && <TopBar user={user} />}
        {children}
        <BuildStamp />
      </body>
    </html>
  );
}
