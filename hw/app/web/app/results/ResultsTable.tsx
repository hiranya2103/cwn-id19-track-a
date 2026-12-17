'use client';
/**
 * ตารางผล + กล่องแก้ผล (FR-07 · FR-08 · BR-G8 · DESIGN §6.4 · §6.6)
 * ดึง GET /api/items ทุก 2 วินาที · แก้ผลด้วย POST /api/items/<id>/override { status, reason }
 * ไม่ตรวจเหตุผลฝั่งเบราว์เซอร์ (เซิร์ฟเวอร์ตัดสินตาม lib/rules.ts ที่เดียว) · ปฏิเสธ → override-error · ไม่บันทึก
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ItemDto, OverrideDto } from '@/lib/items';

const POLL_MS = 2000;
const STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID'] as const;
const STATUS_TH: Record<string, string> = {
  OK: 'ปกติ',
  WARN: 'เฝ้าระวัง',
  ALERT: 'เติมด่วน',
  INVALID: 'ภาพใช้ไม่ได้',
  ERROR: 'ผิดพลาด',
  QUEUED: 'รอคิว',
  PROCESSING: 'กำลังตรวจ',
};
const REASON_MIN = 10;

function chars(s: string): number {
  return Array.from(s.trim()).length;
}

function Badge({ s }: { s: string }) {
  return (
    <span className={`cc-badge cc-badge-${s}`} title={STATUS_TH[s] ?? s}>
      {s}
    </span>
  );
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
  } catch {
    return iso;
  }
}

export default function ResultsTable({
  initialItems,
  canOverride,
  initialError,
}: {
  initialItems: ItemDto[];
  canOverride: boolean;
  initialError: string;
}) {
  const [items, setItems] = useState<ItemDto[]>(initialItems);
  const [loadError, setLoadError] = useState(initialError);
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [editing, setEditing] = useState<ItemDto | null>(null);
  const inflight = useRef(false);
  const seqRef = useRef(0); // กันผลเก่าทับผลใหม่หลังแก้ผล

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    const mySeq = ++seqRef.current;
    try {
      const res = await fetch('/api/items', { cache: 'no-store', credentials: 'same-origin' });
      if (res.status === 403 || res.status === 401) {
        window.location.assign('/login?next=%2Fresults');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { items: ItemDto[] };
      if (mySeq === seqRef.current) {
        setItems(Array.isArray(data.items) ? data.items : []);
        setLoadError('');
        setUpdatedAt(new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false }));
      }
    } catch {
      setLoadError('โหลดรายการไม่สำเร็จ กำลังลองใหม่…');
    } finally {
      inflight.current = false;
    }
  }, []);

  useEffect(() => {
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const pending = items.filter((i) => i.status === 'QUEUED' || i.status === 'PROCESSING').length;

  function applyUpdated(item: ItemDto) {
    seqRef.current++; // ทิ้งผลของคำขอ poll ที่ค้างอยู่
    setItems((list) => list.map((x) => (x.id === item.id ? item : x)));
  }

  return (
    <>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', margin: '0 0 10px' }} className="cc-muted">
        <span>
          ทั้งหมด <strong data-testid="results-count">{items.length}</strong> รายการ
        </span>
        <span>
          ค้าง <strong data-testid="results-pending">{pending}</strong>
        </span>
        {updatedAt && <span>อัปเดต {updatedAt}</span>}
        {loadError && <span style={{ color: '#b91c1c' }}>{loadError}</span>}
      </div>
      <div className="cc-table-wrap">
        <table className="cc-table" data-testid="results-table">
          <thead>
            <tr>
              <th>ไฟล์</th>
              <th>หน่วยงาน</th>
              <th>ด่วน</th>
              <th className="cc-num">cola</th>
              <th className="cc-num">fanta</th>
              <th className="cc-num">sprite</th>
              <th className="cc-num">รวม T</th>
              <th>สถานะ</th>
              <th>สถานะเดิม</th>
              <th className="cc-num">seq</th>
              <th className="cc-num">ครั้งที่ส่ง</th>
              <th>upstream</th>
              <th>เวลารับ</th>
              {canOverride && <th></th>}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={canOverride ? 14 : 13} className="cc-muted" style={{ textAlign: 'center', padding: 28 }}>
                  ยังไม่มีรายการ
                </td>
              </tr>
            )}
            {items.map((it) => {
              const done = it.state === 'DONE';
              const changed = done && it.original_status !== it.status;
              const editable = done && it.status !== 'ERROR' && it.original_status !== 'ERROR';
              return (
                <tr
                  key={it.id}
                  data-testid="result-row"
                  data-id={it.id}
                  data-item={it.filename}
                  data-unit={it.unit}
                  data-urgent={it.urgent ? 'true' : 'false'}
                  data-status={it.status}
                  data-original-status={it.original_status}
                  data-seq={it.seq == null ? '' : String(it.seq)}
                  data-attempts={String(it.attempts ?? 0)}
                  data-upstream={it.upstream ?? ''}
                  data-request-id={it.request_id ?? ''}
                  data-overridden={it.overridden ? 'true' : 'false'}
                >
                  <td title={it.error ?? undefined}>{it.filename}</td>
                  <td>{it.unit}</td>
                  <td>{it.urgent ? <span className="cc-urgent">ด่วน</span> : <span className="cc-muted">–</span>}</td>
                  <td className="cc-num">{it.answer ? it.answer.cola : ''}</td>
                  <td className="cc-num">{it.answer ? it.answer.fanta : ''}</td>
                  <td className="cc-num">{it.answer ? it.answer.sprite : ''}</td>
                  <td className="cc-num">{it.total ?? ''}</td>
                  <td>
                    <Badge s={it.status} />
                  </td>
                  <td>{changed || it.overridden ? <Badge s={it.original_status} /> : <span className="cc-muted">–</span>}</td>
                  <td className="cc-num">{it.seq ?? ''}</td>
                  <td className="cc-num">{it.attempts}</td>
                  <td className="cc-mono">{it.upstream ?? ''}</td>
                  <td className="cc-muted">{fmtTime(it.received_at)}</td>
                  {canOverride && (
                    <td>
                      <button
                        type="button"
                        className="cc-btn cc-btn-sm"
                        data-testid="override-open"
                        disabled={!editable}
                        title={editable ? 'แก้ผล' : done ? 'รายการ ERROR แก้ผลไม่ได้' : 'รอประมวลผลเสร็จก่อน'}
                        onClick={() => setEditing(it)}
                      >
                        แก้ผล
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canOverride && editing && (
        <OverrideModal
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={(item) => {
            applyUpdated(item);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function OverrideModal({
  item,
  onClose,
  onSaved,
}: {
  item: ItemDto;
  onClose: () => void;
  onSaved: (item: ItemDto) => void;
}) {
  const [status, setStatus] = useState<string>(item.status);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<OverrideDto[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/items/${item.id}/override`, { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive) setHistory(Array.isArray(d?.history) ? d.history : []);
      })
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, [item.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/items/${item.id}/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status, reason }),
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.item) {
        setError(data?.error || `บันทึกไม่สำเร็จ (รหัส ${res.status}) · ยังไม่ได้บันทึก`);
        if (Array.isArray(data?.history)) setHistory(data.history);
        setBusy(false);
        return;
      }
      onSaved(data.item as ItemDto);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ · ยังไม่ได้บันทึก');
      setBusy(false);
    }
  }

  const n = chars(reason);
  return (
    <div
      className="cc-modal-back"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="cc-modal" role="dialog" aria-modal="true" aria-labelledby="override-title" data-testid="override-modal" data-item={item.filename}>
        <h2 id="override-title">แก้ผล</h2>
        <p className="cc-muted" style={{ margin: '0 0 14px' }}>
          <span className="cc-mono">{item.filename}</span> · หน่วยงาน {item.unit} · สถานะปัจจุบัน <Badge s={item.status} />
          {item.original_status !== item.status && (
            <>
              {' '}
              · จากโมเดล <Badge s={item.original_status} />
            </>
          )}
        </p>
        <form onSubmit={onSubmit} noValidate>
          <div className="cc-field">
            <label className="cc-label" htmlFor="override-status">
              สถานะใหม่
            </label>
            <select
              id="override-status"
              className="cc-select"
              data-testid="override-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s} · {STATUS_TH[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="cc-field">
            <label className="cc-label" htmlFor="override-reason">
              เหตุผล
            </label>
            <textarea
              id="override-reason"
              className="cc-textarea"
              data-testid="override-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="อย่างน้อย 10 ตัวอักษร"
            />
            <div
              data-testid="override-reason-count"
              style={{ textAlign: 'right', fontSize: 12, marginTop: 4, color: n >= REASON_MIN ? '#16a34a' : '#b91c1c' }}
            >
              {n} / {REASON_MIN}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="cc-btn cc-btn-ghost" data-testid="override-cancel" onClick={onClose} disabled={busy}>
              ยกเลิก
            </button>
            <button type="submit" className="cc-btn" data-testid="override-submit" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
          {error && (
            <p className="cc-error" role="alert" data-testid="override-error">
              {error}
            </p>
          )}
        </form>
        <div className="cc-history" data-testid="override-history">
          <strong>ประวัติการแก้</strong>
          {history === null ? (
            <p className="cc-muted">กำลังโหลด…</p>
          ) : history.length === 0 ? (
            <p className="cc-muted">ยังไม่เคยแก้ผล</p>
          ) : (
            <ul>
              {history.map((h) => (
                <li key={h.id} data-testid="override-history-row" data-old={h.old_status} data-new={h.new_status}>
                  <Badge s={h.old_status} /> → <Badge s={h.new_status} /> · {h.reviewer ?? `#${h.reviewer_id}`} ·{' '}
                  <span className="cc-muted">{fmtTime(h.at)}</span>
                  <div style={{ marginTop: 4 }}>{h.reason}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
