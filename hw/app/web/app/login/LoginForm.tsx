'use client';
/**
 * ฟอร์มเข้าสู่ระบบ · fetch POST /api/login (JSON) → 200 ไปหน้าแรกของบทบาท (หรือ ?next= ถ้ามีสิทธิ์) · 401 → login-error
 * ไม่มี JavaScript ก็ใช้ได้: <form method=post action=/api/login> → 303
 */
import { useState, type FormEvent } from 'react';
import { canOpen } from '@/lib/access';
import type { Role } from '@/lib/session';

export default function LoginForm({ next, initialError }: { next: string; initialError: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username, password }),
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        setBusy(false);
        return;
      }
      const role = data?.user?.role as Role | undefined;
      const safeNext = next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '';
      const to = safeNext && role && canOpen(role, safeNext.split('?')[0]) ? safeNext : data?.redirect || '/';
      window.location.assign(to);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่');
      setBusy(false);
    }
  }

  return (
    <form method="post" action="/api/login" onSubmit={onSubmit} noValidate>
      <div className="cc-field">
        <label className="cc-label" htmlFor="login-username">
          ชื่อผู้ใช้
        </label>
        <input
          id="login-username"
          name="username"
          className="cc-input"
          data-testid="login-username"
          autoComplete="username"
          autoFocus
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </div>
      <div className="cc-field">
        <label className="cc-label" htmlFor="login-password">
          รหัสผ่าน
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          className="cc-input"
          data-testid="login-password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button type="submit" className="cc-btn" data-testid="login-submit" disabled={busy} style={{ width: '100%' }}>
        {busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
      </button>
      {error && (
        <p className="cc-error" role="alert" data-testid="login-error">
          {error}
        </p>
      )}
    </form>
  );
}
