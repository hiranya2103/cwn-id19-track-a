/**
 * /submit (FR-02 · FR-03 · DESIGN §6.4 · §6.6) · ผู้ส่งงานเท่านั้น
 * data-testid: submit-files (input file multiple) · submit-urgent · submit-send · submit-error
 */
import { redirect } from 'next/navigation';
import { getCurrentUser, UNIT_LABEL } from '@/lib/auth';
import { G1_MAX_FILES, G3_URGENT_MAX_FILES } from '@/lib/rules';
import SubmitForm from './SubmitForm';

export const dynamic = 'force-dynamic';

export default async function SubmitPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=%2Fsubmit');
  if (user.role !== 'staff') redirect('/login?next=%2Fsubmit&denied=1');
  const unit = user.unit ? UNIT_LABEL[user.unit] ?? user.unit : '—';
  return (
    <main className="cc-main" style={{ maxWidth: 820 }}>
      <h1 className="cc-h1">ส่งภาพตู้แช่</h1>
      <p className="cc-sub">
        หน่วยงาน <strong>{unit}</strong> · ส่งได้ชุดละ 1–{G1_MAX_FILES} ภาพ · ไฟล์ JPG หรือ PNG ไม่เกิน 5 MB ต่อภาพ ·
        ชุดด่วนไม่เกิน {G3_URGENT_MAX_FILES} ภาพ · ถ้าไฟล์ใดผิดกติกา ระบบปฏิเสธทั้งชุดและไม่บันทึกรายการใด
      </p>
      <SubmitForm />
    </main>
  );
}
