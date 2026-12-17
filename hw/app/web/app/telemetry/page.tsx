/**
 * /telemetry — สถานะระบบ (FR-11 · DESIGN §4.4 · §6.4 · §6.6) · ผู้ดูแลระบบเท่านั้น (BR-G12)
 *   ผู้ใช้บทบาทอื่น (เช่น staff1) → redirect /login (middleware ตรวจก่อน · หน้านี้ตรวจซ้ำ)
 *   render ค่าแรกฝั่ง server แล้ว TelemetryLive ดึง /api/telemetry ใหม่ทุก 2 วินาที
 */
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { telemetry } from '@/lib/telemetry';
import TelemetryLive from './TelemetryLive';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function TelemetryPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=%2Ftelemetry');
  if (user.role !== 'admin') redirect('/login?next=%2Ftelemetry&denied=1');
  const initial = await telemetry();
  return <TelemetryLive initial={initial} />;
}
