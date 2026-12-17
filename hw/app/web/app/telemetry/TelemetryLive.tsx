'use client';
/**
 * ส่วนแสดงผลของ /telemetry (B07) · รีเฟรชทุก 2 วินาทีจาก GET /api/telemetry
 *   telemetry-pending = P ของ G6 (รายการปกติ QUEUED + PROCESSING)
 *   upstream-row: data-upstream (ค่า X-Upstream ที่บันทึก) · data-state (up/down) · data-count (จำนวนคำตอบ)
 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { Telemetry } from '@/lib/telemetry';

const C = {
  text: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  green: '#16a34a',
  red: '#dc2626',
  primary: '#b91c1c',
};

const th: CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  fontSize: 12,
  fontWeight: 600,
  color: C.muted,
  background: '#f9fafb',
  borderBottom: `1px solid ${C.border}`,
};
const td: CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${C.border}`, fontSize: 14 };

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function Card({ label, value, testid, sub }: { label: string; value: number; testid?: string; sub?: string }) {
  return (
    <div
      style={{
        flex: '1 1 0',
        background: '#fff',
        border: `1px solid ${C.border}`,
        borderRadius: 12,
        padding: '14px 16px',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
      }}
    >
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>{label}</div>
      <div
        data-testid={testid}
        style={{ fontSize: 28, fontWeight: 700, marginTop: 4, fontVariantNumeric: 'tabular-nums', color: C.text }}
      >
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

export default function TelemetryLive({ initial }: { initial: Telemetry }) {
  const [data, setData] = useState<Telemetry>(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch('/api/telemetry', { cache: 'no-store', credentials: 'same-origin' });
        if (res.status === 401 || res.status === 403) {
          window.location.href = '/login?next=%2Ftelemetry';
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as Telemetry;
        if (alive) {
          setData(body);
          setError(null);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    };
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 24px 40px', color: C.text }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>สถานะระบบ</h1>
      <p style={{ fontSize: 14, color: C.muted, margin: '4px 0 0' }}>
        รีเฟรชทุก 2 วินาที · อัปเดตล่าสุด {fmtTime(data.now)} · โหมด {data.ai_mode.toUpperCase()}
        {data.dispatcher.paused && <strong style={{ color: C.primary }}> · Dispatcher หยุดชั่วคราว</strong>}
        {error && <span style={{ color: C.red }}> · ดึงข้อมูลไม่สำเร็จ ({error})</span>}
      </p>

      <div style={{ display: 'flex', gap: 16, margin: '16px 0 20px' }}>
        <Card
          label="รายการค้าง (P · ปกติ QUEUED + PROCESSING)"
          value={data.pending}
          testid="telemetry-pending"
          sub={`รอคิว ${data.queued} · กำลังตรวจ ${data.processing}`}
        />
        <Card label="รายการด่วนค้าง" value={data.urgent_pending} />
        <Card label="seq ล่าสุดของ Dispatcher" value={data.dispatcher.last_seq} sub={`ด่วนติดกัน ${data.dispatcher.urgent_streak}`} />
      </div>

      <div style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 12, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>upstream</th>
              <th style={th}>สถานะ</th>
              <th style={{ ...th, textAlign: 'right' }}>จำนวนคำตอบ</th>
              <th style={th}>คำตอบล่าสุด</th>
            </tr>
          </thead>
          <tbody>
            {data.upstreams.length === 0 && (
              <tr>
                <td colSpan={4} style={{ ...td, color: C.muted, textAlign: 'center' }}>
                  ยังไม่มีคำตอบจาก upstream
                </td>
              </tr>
            )}
            {data.upstreams.map((u) => (
              <tr
                key={u.upstream}
                data-testid="upstream-row"
                data-upstream={u.upstream}
                data-state={u.state}
                data-count={String(u.count)}
              >
                <td style={{ ...td, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                  {u.name}
                  {u.name !== u.upstream && <span style={{ color: C.muted, fontSize: 12 }}> ({u.upstream})</span>}
                </td>
                <td style={td}>
                  <span
                    style={{
                      display: 'inline-block',
                      minWidth: 44,
                      textAlign: 'center',
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#fff',
                      background: u.state === 'up' ? C.green : C.red,
                      borderRadius: 999,
                      padding: '2px 10px',
                    }}
                  >
                    {u.state}
                  </span>
                </td>
                <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{u.count}</td>
                <td style={td}>
                  {fmtTime(u.last_at)}
                  {u.age_s !== null && <span style={{ color: C.muted, fontSize: 12 }}> ({u.age_s} วินาทีก่อน)</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
