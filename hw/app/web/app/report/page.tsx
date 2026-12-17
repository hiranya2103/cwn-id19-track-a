/**
 * /report — รายงานรายวัน (FR-09 · FR-10 · BR-G9 G10 G11 · DESIGN §6.4 · §6.6) · ผู้ตรวจทานเท่านั้น (BR-G12)
 *
 * - report-date (input date) เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · ?date=YYYY-MM-DD เลือกวันอื่น
 * - report-row 1 แถวต่อหน่วยงาน · attribute ตาม DESIGN §6.4:
 *     data-unit · data-ok-rate ("66.7" | "NA") · data-alert ("red" | "none") · data-total
 *     data-n-ok · data-n-warn · data-n-alert · data-n-invalid · data-n-error
 * - ค่าทุกตัวมาจาก dailyReport() ตัวเดียวกับ /api/report และ /api/report.csv → ตรงกับ CSV ทุกตัวเลข
 * - แถวที่อัตราปกติต่ำกว่า 60.0 (G10 · alert_attr = 'red') พื้นแดงอ่อนและตัวเลขแดง
 * - report-export-csv ดาวน์โหลด /api/report.csv?date=<วันที่เลือก>
 * - render ฝั่ง server ทุกครั้ง (force-dynamic) จึงเห็นผลหลังแก้ผลทันทีที่เปิดหน้า
 */
import type { CSSProperties } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { dailyReport, parseReportDate, shiftDate, todayBangkok, type ReportRow } from '@/lib/report';
import ReportControls from './ReportControls';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const C = {
  primary: '#b91c1c',
  text: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  red: '#dc2626',
  redBg: '#fee2e2',
  green: '#16a34a',
  yellow: '#ca8a04',
  gray: '#6b7280',
  purple: '#7c3aed',
};

const th: CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  fontSize: 12,
  fontWeight: 600,
  color: C.muted,
  background: '#f9fafb',
  borderBottom: `1px solid ${C.border}`,
  whiteSpace: 'nowrap',
};
const thNum: CSSProperties = { ...th, textAlign: 'right' };
const td: CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${C.border}`, fontSize: 14 };
const tdNum: CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'red' | 'green' }) {
  const color = tone === 'red' ? C.red : tone === 'green' ? C.green : C.text;
  return (
    <div
      style={{
        flex: '1 1 0',
        background: tone === 'red' ? '#fef2f2' : '#fff',
        border: `1px solid ${tone === 'red' ? '#fecaca' : C.border}`,
        borderRadius: 12,
        padding: '14px 16px',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
      }}
    >
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Row({ r }: { r: ReportRow }) {
  const red = r.alert_attr === 'red';
  const num = (color?: string): CSSProperties => ({ ...tdNum, color: red ? C.red : color, fontWeight: red ? 600 : 400 });
  return (
    <tr
      data-testid="report-row"
      data-unit={r.unit}
      data-ok-rate={r.ok_rate}
      data-alert={r.alert_attr}
      data-total={String(r.total)}
      data-n-ok={String(r.ok)}
      data-n-warn={String(r.warn)}
      data-n-alert={String(r.alert)}
      data-n-invalid={String(r.invalid)}
      data-n-error={String(r.error)}
      style={{ background: red ? C.redBg : '#fff' }}
    >
      <td style={{ ...td, fontWeight: 600, color: red ? C.red : C.text }}>
        {r.unit}
        {red && (
          <span
            style={{
              marginLeft: 8,
              fontSize: 11,
              fontWeight: 600,
              color: '#fff',
              background: C.red,
              borderRadius: 999,
              padding: '2px 8px',
            }}
          >
            ต่ำกว่าเกณฑ์
          </span>
        )}
      </td>
      <td style={num()}>{r.total}</td>
      <td style={num(C.green)}>{r.ok}</td>
      <td style={num(C.yellow)}>{r.warn}</td>
      <td style={num(C.red)}>{r.alert}</td>
      <td style={num(C.gray)}>{r.invalid}</td>
      <td style={num(C.purple)}>{r.error}</td>
      <td style={{ ...num(), fontWeight: 700 }}>{r.ok_rate === 'NA' ? 'NA' : `${r.ok_rate}%`}</td>
    </tr>
  );
}

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=%2Freport');
  if (user.role !== 'reviewer') redirect('/login?next=%2Freport&denied=1');

  const sp = await searchParams;
  const asked = typeof sp.date === 'string' ? sp.date.trim() : '';
  const today = todayBangkok();
  const parsed = asked ? parseReportDate(asked) : null;
  const badDate = asked !== '' && !parsed;
  const date = parsed ?? today;

  const report = await dailyReport(date);
  const s = report.summary;
  const pending = report.rows.reduce((a, r) => a + r.pending, 0);

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 24px 40px', color: C.text }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>รายงานรายวัน</h1>
          <p style={{ fontSize: 14, color: C.muted, margin: '4px 0 0' }}>
            วันที่ <strong style={{ color: C.text }}>{date}</strong> (เวลา Asia/Bangkok) · อัตราปกติ = OK ÷ (OK + WARN + ALERT) ·
            ต่ำกว่า 60.0% แสดงเป็นสีแดง · ไม่นับ INVALID และ ERROR
          </p>
        </div>
        <a
          data-testid="report-export-csv"
          href={`/api/report.csv?date=${date}`}
          download={`coolercheck-report-${date}.csv`}
          style={{
            display: 'inline-block',
            background: C.primary,
            color: '#fff',
            textDecoration: 'none',
            fontWeight: 600,
            fontSize: 14,
            padding: '9px 16px',
            borderRadius: 8,
          }}
        >
          ดาวน์โหลด CSV
        </a>
      </div>

      <ReportControls date={date} prev={shiftDate(date, -1)} next={shiftDate(date, 1)} today={today} />

      {badDate && (
        <p role="alert" style={{ color: C.red, fontSize: 14, margin: '0 0 12px' }}>
          วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD จึงแสดงรายงานของวันนี้แทน
        </p>
      )}

      <div style={{ display: 'flex', gap: 16, margin: '16px 0 20px' }}>
        <Card label="รายการที่ตรวจเสร็จ (ยอดรวม)" value={String(s.total)} sub={pending > 0 ? `กำลังรอผลอีก ${pending} รายการ` : undefined} />
        <Card
          label="อัตราปกติรวมทุกหน่วยงาน"
          value={s.ok_rate === 'NA' ? 'NA' : `${s.ok_rate}%`}
          sub={`OK ${s.ok} · WARN ${s.warn} · ALERT ${s.alert}`}
          tone={s.alert_attr === 'red' ? 'red' : s.ok_rate === 'NA' ? undefined : 'green'}
        />
        <Card
          label="หน่วยงานต่ำกว่าเกณฑ์ 60.0%"
          value={`${s.red_units} / ${s.units}`}
          sub="หน่วยงาน"
          tone={s.red_units > 0 ? 'red' : 'green'}
        />
      </div>

      <div style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 12, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>หน่วยงาน</th>
              <th style={thNum}>ยอดรวม</th>
              <th style={thNum}>OK</th>
              <th style={thNum}>WARN</th>
              <th style={thNum}>ALERT</th>
              <th style={thNum}>INVALID</th>
              <th style={thNum}>ERROR</th>
              <th style={thNum}>อัตราปกติ</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <Row key={r.unit} r={r} />
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
