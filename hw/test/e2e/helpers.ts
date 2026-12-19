/**
 * เครื่องมือร่วมของ homework.spec.ts · ไฟล์นี้ใช้ร่วมกันทั้งแทร็ก A และ B (แยกค่าด้วย T)
 * แต่ละข้อใช้หน้าต่างเดียว จึงได้วิดีโอ 1 ไฟล์ต่อ 1 Test Case · report.py แปลงเป็น GIF
 */
import { test, expect, request as pwRequest, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export type Case = { id: string; title: string; data: string; expected: string; [k: string]: any };
export const CASES: Case[] = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));
export const APP = path.resolve(__dirname, '../../app');
export const RESULTS = path.resolve(__dirname, '../../results');
const FIX = path.join(APP, 'test/fixtures/out');
const VIDEO = path.resolve(__dirname, '../test-results/video');

export const A = fs.readFileSync(path.join(APP, '.env.example'), 'utf8').includes('hw-19a-');
export const T = A
  ? {
      base: 'http://localhost:3430', tag: 'hw-19a-c1ox9l', stem: 'a8_f8_s8', ext: '.jpg',
      normal: 'a8_f8_s8_01.jpg', warn: 'a7_f6_s6.jpg', alert: 'a3_f3_s3.jpg', invalid: 'a0_f0_s0.jpg', other: 'a8_f8_s8.png',
      size: 'a8_f8_s8_size_', ports: ['8101', '8201'], reason: 'ขวดนับผิด', api: '/v1/detect', seed: 1606438874,
    }
  : {
      base: 'http://localhost:3431', tag: 'hw-19b-w4rzne', stem: 'p10', ext: '.png',
      normal: 'p10_01.png', warn: 'p45.png', alert: 'p72.png', invalid: 'p10_w99.png', other: 'p10.jpg',
      size: 'p10_size_', ports: ['8001', '8002'], reason: 'ภาพเมฆหนา', api: '/v1/chat/completions', seed: 2356276125,
    };
export const BASE = process.env.E2E_BASE_URL || T.base;
export const PASSWORD = process.env.E2E_PASSWORD || 'Hw-test-pass';
const TEST_KEY = process.env.E2E_TEST_KEY || 'hw-test-key';

// ------------------------------------------------------------------ ไฟล์ทดสอบ
export type Up = { name: string; mimeType: string; buffer: Buffer };
const mime = (n: string) => (n.endsWith('.png') ? 'image/png' : n.endsWith('.txt') ? 'text/plain' : 'image/jpeg');
export const raw = (name: string, buffer: Buffer): Up => ({ name, mimeType: mime(name), buffer });
export const up = (src: string, name = src): Up => raw(name, fs.readFileSync(path.join(FIX, src)));
/** n ภาพจาก src ชื่อไม่ซ้ำ ยังคงรูปแบบชื่อที่ mock อ่าน */
export const many = (src: string, n: number, tag: string): Up[] =>
  Array.from({ length: n }, (_, i) => up(src, src.replace(/(\.\w+)$/, `_${tag}${String(i + 1).padStart(2, '0')}$1`)));

// ------------------------------------------------------------------ สถานะของข้อที่กำลังรัน
export const s = {} as { ctx: BrowserContext; page: Page; anon: APIRequestContext; got: string[]; consoleErrors: string[] };
export const say = (x: string) => s.got.push(x);

async function post(p: string, data: object = {}) {
  const r = await s.anon.post(p, { headers: { 'X-Test-Key': TEST_KEY }, data });
  expect(r.status(), p).toBe(200);
}
export const reset = () => post('/api/test/reset');
export const pause = (paused: boolean) => post('/api/test/dispatcher', { paused });

export async function api(user: string) {
  const c = await pwRequest.newContext({ baseURL: BASE });
  const r = await c.post('/api/login', { data: { username: user, password: PASSWORD }, headers: { Accept: 'application/json' } });
  expect(r.status(), `API login ${user}`).toBe(200);
  return c;
}

/** เปลี่ยนผู้ใช้ในหน้าต่างเดิม เพื่อให้ GIF เห็นครบทุกบทบาท */
export async function as(user: string, to?: string) {
  await s.ctx.clearCookies();
  await s.page.goto('about:blank'); // ตัดการเปลี่ยนหน้าที่ยังค้างของผู้ใช้คนก่อน
  await s.page.goto('/login');
  await s.page.getByTestId('login-username').fill(user);
  await s.page.getByTestId('login-password').fill(PASSWORD);
  await s.page.getByTestId('login-submit').click();
  await s.page.waitForURL((u) => !u.pathname.startsWith('/login'));
  if (to) await s.page.goto(to);
}

/** ส่งชุดผ่านหน้า /submit · คืนรหัส HTTP จริงของ POST /api/batches */
export async function submit(files: Up[], urgent = false, dbl = false): Promise<{ status: number; retry: string | null }> {
  const { page } = s;
  if (new URL(page.url()).pathname !== '/submit') await page.goto('/submit');
  await page.getByTestId('submit-files').setInputFiles(files);
  await page.getByTestId('submit-urgent').setChecked(urgent);
  const w = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/batches' && r.request().method() === 'POST');
  if (dbl) await page.getByTestId('submit-send').dblclick();
  else await page.getByTestId('submit-send').click();
  const r = await w;
  if (r.status() !== 201) await expect(page.getByTestId('submit-error')).toBeVisible();
  else if (A) await expect(page.getByTestId('submit-result')).toBeVisible();
  else await page.waitForURL(/\/batches\//);
  return { status: r.status(), retry: r.headers()['retry-after'] ?? null };
}

/** ส่งผ่าน API ตัวเดียวกับหน้าเว็บ · ใช้เติมคิวหรือเติมหลายร้อยรายการ */
export async function bulk(c: APIRequestContext, files: Up[], urgent = false) {
  const fd = new FormData();
  for (const f of files) fd.append('files', new Blob([new Uint8Array(f.buffer)], { type: f.mimeType }), f.name);
  fd.append('urgent', String(urgent));
  const r = await c.post('/api/batches', { multipart: fd, headers: { Accept: 'application/json' } });
  expect(r.status(), 'เติมข้อมูล').toBe(201);
}

const items = async (c: APIRequestContext) => ((await (await c.get('/api/items')).json()) as { items: any[] }).items;
/** รอให้ครบ n รายการและทุกรายการได้สถานะสุดท้าย */
export async function settle(n: number, timeout = 60_000) {
  const c = await api('reviewer1');
  await expect
    .poll(async () => { const l = await items(c); return `${l.filter((i) => i.state === 'DONE').length}/${l.length}`; }, { timeout, intervals: [300] })
    .toBe(`${n}/${n}`);
  return items(c);
}
export const count = async () => (await items(await api('reviewer1'))).length;

/** data-* ของทุก element ที่มี testid นี้ */
export const data = (id: string) =>
  s.page.getByTestId(id).evaluateAll((els) => els.map((e) => ({ ...(e as HTMLElement).dataset }) as Record<string, string>));
/** เปิดหน้าผลด้วยผู้ใช้ที่เลือก แล้วอ่านทุกแถว */
export async function results(user = 'reviewer1') {
  await as(user, '/results');
  return data('result-row');
}
export const row = (name: string) => s.page.locator(`[data-testid="result-row"][data-item="${name}"]`);
export async function override(name: string, status: string, reason: string) {
  await row(name).getByTestId('override-open').click();
  await s.page.getByTestId('override-status').selectOption(status);
  await s.page.getByTestId('override-reason').fill(reason);
  const w = s.page.waitForResponse((r) => r.url().includes('/override') && r.request().method() === 'POST');
  await s.page.getByTestId('override-submit').click();
  return (await w).status();
}
export async function report(date?: string) {
  await s.page.goto(date ? `/report?date=${date}` : '/report');
  await expect(s.page.getByTestId('report-row').first()).toBeVisible();
  return Object.fromEntries((await data('report-row')).map((r) => [r.unit, r]));
}
/** วันที่ไทย YYYY-MM-DD ห่างจากวันนี้ days วัน */
export const bkk = (days = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() + days * 864e5));

export const compose = (...args: string[]) =>
  execFileSync('docker', ['compose', ...args], { cwd: APP, encoding: 'utf8', timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] });
export const sql = (q: string) =>
  execFileSync('docker', ['compose', 'exec', '-T', 'db', 'sh', '-c', 'psql -v ON_ERROR_STOP=1 -qtA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'], {
    cwd: APP, encoding: 'utf8', input: q, timeout: 60_000,
  }).trim();

// ------------------------------------------------------------------ ก่อน/หลังแต่ละข้อ
test.beforeEach(async ({ browser }) => {
  s.got = [];
  s.consoleErrors = [];
  s.anon = await pwRequest.newContext({ baseURL: BASE });
  await reset();
  s.ctx = await browser.newContext({
    baseURL: BASE, viewport: { width: 1200, height: 750 }, acceptDownloads: true,
    recordVideo: { dir: VIDEO, size: { width: 960, height: 600 } },
  });
  s.page = await s.ctx.newPage();
  s.page.on('console', (m) => { if (m.type() === 'error') s.consoleErrors.push(m.text()); });
});

test.afterEach(async ({}, info) => {
  const id = info.title.split(' ')[0];
  const c = CASES.find((x) => x.id === id)!;
  const skipped = info.status === 'skipped';
  const pass = !skipped && info.status === info.expectedStatus;
  const err = (info.error?.message ?? '').replace(/\u001b\[\d+m/g, '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 4).join(' ');
  const why = pass ? s.got.join(' · ') : `${s.got.join(' · ')} ${err}`.trim();
  info.annotations.push({ type: 'got', description: why });
  if (!skipped) {
    await s.page.waitForTimeout(500).catch(() => {});
    await s.page
      .evaluate(([title, exp, got, ok]) => {
        const d = document.createElement('div');
        d.style.cssText = `position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:14px 20px;color:#fff;font:15px/1.5 'Sarabun','Leelawadee UI',sans-serif;background:${ok ? '#14532d' : '#7f1d1d'}`;
        for (const t of [title, `คาด: ${exp}`, `ได้: ${got}`]) d.append(Object.assign(document.createElement('div'), { textContent: t }));
        document.body.append(d);
      }, [`${pass ? '✓ ผ่าน' : '✗ ไม่ผ่าน'} · ${id} · ${c.title}`, c.expected, why.slice(0, 420), pass ? '1' : ''])
      .catch(() => {});
    await s.page.waitForTimeout(2000).catch(() => {});
  }
  const v = s.page.video();
  await s.ctx.close();
  if (v && !skipped) await v.saveAs(path.join(VIDEO, `${id}.webm`));
  await v?.delete().catch(() => {});
  await s.anon.dispose();
});

/** ผูกสคริปต์กับ Test Case ในแผน · ข้อที่ไม่มีในแทร็กนี้จะถูกข้าม */
const done = new Set<string>();
export function tc(id: string, fn: (c: Case) => Promise<void>, timeout = 120_000) {
  const c = CASES.find((x) => x.id === id);
  if (!c) return;
  done.add(id);
  test(`${id} · ${c.title}`, async () => {
    test.setTimeout(timeout);
    await fn(c);
  });
}
/** ทุกข้อในแผนต้องมีสคริปต์ */
export function checkAllCovered() {
  const missing = CASES.filter((c) => !done.has(c.id)).map((c) => c.id);
  if (missing.length) throw new Error(`อยู่ในแผนแต่ไม่มีสคริปต์: ${missing.join(' ')}`);
}
