'use client';
/**
 * ตัวเลือกวันของ /report (B07) · report-date (input date) + ปุ่มวันก่อน/ถัดไป/วันนี้
 * เปลี่ยนวัน → /report?date=YYYY-MM-DD (server render ใหม่ด้วย dailyReport ตัวเดียวกับ CSV)
 */
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type CSSProperties } from 'react';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const btn: CSSProperties = {
  display: 'inline-block',
  background: '#fff',
  color: '#111827',
  border: '1px solid #d1d5db',
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 14,
  cursor: 'pointer',
};

export default function ReportControls({
  date,
  prev,
  next,
  today,
}: {
  date: string;
  prev: string;
  next: string;
  today: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(date);
  const [busy, startTransition] = useTransition();

  // server ส่งวันใหม่มา (กดปุ่ม / ย้อนกลับ) → ให้ช่องวันที่ตรงกับรายงานที่แสดง
  useEffect(() => setValue(date), [date]);

  const go = (d: string) => {
    if (!DATE_RE.test(d)) return;
    startTransition(() => router.push(`/report?date=${d}`));
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
      style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16, flexWrap: 'wrap' }}
    >
      <button type="button" style={btn} onClick={() => go(prev)}>
        ← วันก่อน
      </button>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, color: '#374151' }}>
        วันที่
        <input
          type="date"
          name="date"
          data-testid="report-date"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (DATE_RE.test(e.target.value) && e.target.value !== date) go(e.target.value);
          }}
          style={{ border: '1px solid #d1d5db', borderRadius: 8, padding: '6px 10px', fontSize: 14 }}
        />
      </label>
      <button type="button" style={btn} onClick={() => go(next)}>
        วันถัดไป →
      </button>
      {date !== today && (
        <button type="button" style={{ ...btn, color: '#b91c1c', borderColor: '#fca5a5' }} onClick={() => go(today)}>
          วันนี้
        </button>
      )}
      {busy && <span style={{ fontSize: 12, color: '#6b7280' }}>กำลังโหลด…</span>}
    </form>
  );
}
