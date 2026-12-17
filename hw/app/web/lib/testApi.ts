/**
 * API ทดสอบ (FR-15 · DESIGN §6.3) · เปิดเมื่อ ENABLE_TEST_API=1 และ header X-Test-Key ตรงกับ TEST_KEY
 *   ปิดอยู่ → 404 · key ผิด/ไม่มี → 403
 * hook ของ Dispatcher (ถ้า lib/dispatcher.ts ลงทะเบียน): globalThis[Symbol.for('coolercheck.dispatcher.hooks')]
 *   = { wake?(): void, onReset?(): void | Promise<void>, onPausedChange?(paused: boolean): void }
 */
import { timingSafeEqual } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { jsonError } from './api';

export function testApiEnabled(): boolean {
  return process.env.ENABLE_TEST_API?.trim() === '1' && !!process.env.TEST_KEY?.trim();
}

/** ผ่าน → null · ไม่ผ่าน → response ที่ต้องตอบ */
export function guardTestApi(req: Request): NextResponse | null {
  if (!testApiEnabled()) return jsonError(404, 'ไม่พบ');
  const want = Buffer.from(process.env.TEST_KEY!.trim());
  const got = Buffer.from((req.headers.get('x-test-key') || '').trim());
  if (got.length !== want.length || !timingSafeEqual(got, want)) return jsonError(403, 'X-Test-Key ไม่ถูกต้อง');
  return null;
}

export type DispatcherHooks = {
  wake?: () => void;
  onReset?: () => void | Promise<void>;
  onPausedChange?: (paused: boolean) => void;
};

export function dispatcherHooks(): DispatcherHooks | undefined {
  return (globalThis as Record<symbol, DispatcherHooks | undefined>)[Symbol.for('coolercheck.dispatcher.hooks')];
}
