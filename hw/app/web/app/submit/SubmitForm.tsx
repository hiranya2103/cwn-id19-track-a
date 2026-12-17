'use client';
/**
 * ฟอร์มส่งชุดภาพ · fetch POST /api/batches (multipart: files + urgent) · ไม่ใช้ Server Action เพื่อให้ได้ 429 จริง
 *   201 → แสดงผลรับแล้ว (submit-result) + ลิงก์ไป /results
 *   400 / 403 → submit-error · 429 → submit-error พร้อม Retry-After (วินาที)
 */
import { useRef, useState, type FormEvent } from 'react';

type Ok = { batch_id: string; count: number; urgent: boolean; unit: string };

export default function SubmitForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAfter, setRetryAfter] = useState<string>('');
  const [ok, setOk] = useState<Ok | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setRetryAfter('');
    setOk(null);
    const files = Array.from(inputRef.current?.files ?? []);
    const fd = new FormData();
    for (const f of files) fd.append('files', f, f.name);
    fd.append('urgent', urgent ? 'true' : 'false');
    setBusy(true);
    try {
      const res = await fetch('/api/batches', {
        method: 'POST',
        body: fd,
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}) as Record<string, unknown>);
      if (res.status === 201 || res.ok) {
        setOk({ batch_id: data.batch_id, count: data.count ?? files.length, urgent: !!data.urgent, unit: data.unit });
        if (inputRef.current) inputRef.current.value = '';
        setCount(0);
        setUrgent(false);
      } else if (res.status === 429) {
        const ra = res.headers.get('Retry-After') || (data.retry_after != null ? String(data.retry_after) : '');
        setRetryAfter(ra);
        setError(
          `${data.error || 'คิวงานปกติเต็ม ยังไม่ได้บันทึกรายการใด'}${ra ? `\nRetry-After: ${ra} วินาที` : ''}`,
        );
      } else if (res.status === 403) {
        setError(data.error || 'บัญชีนี้ไม่มีสิทธิ์ส่งงาน กรุณาเข้าสู่ระบบใหม่');
      } else {
        setError(data.error || `ส่งไม่สำเร็จ (รหัส ${res.status}) · ไม่ได้บันทึกรายการใด`);
      }
    } catch {
      setError('ส่งไม่สำเร็จ: เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ · ไม่ได้บันทึกรายการใด');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cc-card" onSubmit={onSubmit} noValidate>
      <div className="cc-field">
        <label className="cc-label" htmlFor="submit-files">
          เลือกภาพ (เลือกได้หลายไฟล์)
        </label>
        <input
          ref={inputRef}
          id="submit-files"
          name="files"
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          data-testid="submit-files"
          onChange={(e) => {
            setCount(e.target.files?.length ?? 0);
            setOk(null);
          }}
        />
        <div className="cc-muted" style={{ marginTop: 6 }}>
          เลือกแล้ว <strong data-testid="submit-count">{count}</strong> ภาพ
        </div>
      </div>
      <div className="cc-field">
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            name="urgent"
            data-testid="submit-urgent"
            checked={urgent}
            onChange={(e) => setUrgent(e.target.checked)}
          />
          <span>
            <strong className="cc-urgent">ด่วน</strong> <span className="cc-muted">(ไม่เกิน 5 ภาพ · ประมวลผลก่อนงานปกติ)</span>
          </span>
        </label>
      </div>
      <button type="submit" className="cc-btn" data-testid="submit-send" disabled={busy}>
        {busy ? 'กำลังส่ง…' : 'ส่งภาพ'}
      </button>
      {error && (
        <p className="cc-error" role="alert" data-testid="submit-error" data-retry-after={retryAfter}>
          {error}
        </p>
      )}
      {ok && (
        <p className="cc-success" data-testid="submit-result" data-batch={ok.batch_id} data-count={ok.count}>
          รับแล้ว {ok.count} ภาพ{ok.urgent ? ' (ด่วน)' : ''} · <a href="/results">ดูผล</a>
        </p>
      )}
    </form>
  );
}
