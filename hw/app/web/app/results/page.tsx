/**
 * /results (FR-07 · FR-08 · DESIGN §6.4 · §6.6) · ผู้ส่งงาน (หน่วยงานตัวเอง) และผู้ตรวจทาน (ทุกหน่วย)
 * ตารางเดียวไม่แบ่งหน้า (≥ 300 แถว) ใหม่อยู่บน · รีเฟรชทุก 2 วินาทีผ่าน GET /api/items
 * result-row: data-item · data-unit · data-urgent · data-status · data-original-status · data-seq
 *             data-attempts · data-upstream · data-request-id
 * ปุ่ม override-open เฉพาะผู้ตรวจทาน → กล่องแก้ผล override-status · override-reason · override-submit · override-error
 */
import { redirect } from 'next/navigation';
import { getCurrentUser, visibleUnit } from '@/lib/auth';
import { listItems, type ItemDto } from '@/lib/items';
import ResultsTable from './ResultsTable';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ResultsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=%2Fresults');
  if (user.role !== 'staff' && user.role !== 'reviewer') redirect('/login?next=%2Fresults&denied=1');

  let items: ItemDto[] = [];
  let loadError = '';
  try {
    items = user.role === 'staff' && !user.unit ? [] : await listItems(visibleUnit(user));
  } catch (e) {
    console.error('[results] listItems:', e);
    loadError = 'โหลดรายการไม่สำเร็จ กำลังลองใหม่…';
  }

  const isReviewer = user.role === 'reviewer';
  return (
    <main className="cc-main">
      <h1 className="cc-h1">ผลการตรวจ</h1>
      <p className="cc-sub">
        {isReviewer ? 'ทุกหน่วยงาน' : `หน่วยงาน ${user.unit ?? '—'}`} · รายการใหม่อยู่บน · แสดงทุกรายการในหน้าเดียว ·
        รีเฟรชเองทุก 2 วินาที{isReviewer ? ' · กด “แก้ผล” ท้ายแถวเพื่อแก้สถานะ (เหตุผลอย่างน้อย 10 ตัวอักษร)' : ''}
      </p>
      <ResultsTable initialItems={items} canOverride={isReviewer} initialError={loadError} />
    </main>
  );
}
