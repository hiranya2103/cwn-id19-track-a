/**
 * CoolerCheck · smoke test V1–V17 (DESIGN.md §6.5 · TEST-DATA.md) · ป้ายเครื่อง hw-19a-c1ox9l
 *
 * ใช้ไฟล์จาก test/fixtures/out (สร้างด้วย `python3 test/fixtures/make_fixtures.py`)
 * เว็บต้องเปิดอยู่แล้ว (cp .env.example .env · docker compose up -d --build) · รันด้วย test/run-smoke.sh
 *
 * env:
 *   SMOKE_BASE_URL       ค่าเริ่ม http://127.0.0.1:3430
 *   SMOKE_COMPOSE_DIR    โฟลเดอร์ที่มี docker-compose.yml (ค่าเริ่ม ..) · ใช้กับ V15 (ล็อก) V16 (stop mock-ai-1) V17 (สลับ BUG_MODE)
 *   COMPOSE_PROJECT_NAME ชื่อ project ของ docker compose ถ้าไม่ใช่ชื่อโฟลเดอร์
 *
 * ทุก test เริ่มด้วย POST /api/test/reset จึงรันแยกกันได้ (--grep "V9") · ห้ามรันขนาน (workers 1)
 * V17 สร้าง web ใหม่ด้วย BUG_MODE=1 ชั่วคราว รันกติกาที่ค่าขอบซ้ำ แล้วคืนค่าเดิมของ .env
 * (ไฟล์นี้ไม่อ่าน BUG_MODE เอง · ส่งค่าให้ docker compose เท่านั้น)
 */
import {
  test,
  expect,
  request as pwRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3430';
const TEST_KEY = process.env.SMOKE_TEST_KEY || 'hw-test-key';
const PASSWORD = process.env.SMOKE_PASSWORD || 'Hw-test-pass';
const TAG = 'hw-19a-c1ox9l';
const FIX = path.join(__dirname, 'fixtures', 'out');
const COMPOSE_DIR = path.resolve(process.env.SMOKE_COMPOSE_DIR || path.join(__dirname, '..'));
const NGINX_LOG = path.join(COMPOSE_DIR, 'logs', 'nginx_access.log');
const CSV_HEADER = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate';

// ---------------------------------------------------------------- fixtures

/** ไฟล์ใน fixtures/out · หรือ { name, src } = อัปโหลดเนื้อไฟล์ src ภายใต้ชื่อใหม่ (ชื่อซ้ำในชุดเดียวกันตาม TEST-DATA) */
type Upload = string | { name: string; src: string };

const pad2 = (i: number) => String(i).padStart(2, '0');
const series = (prefix: string, from: number, to: number, ext = '.jpg') =>
  Array.from({ length: to - from + 1 }, (_, k) => `${prefix}_${pad2(from + k)}${ext}`);
/** n ไฟล์ชื่อไม่ซ้ำที่ mock ให้ผลเท่ากับ src (เช่น a7_f6_s6_w01.jpg → WARN) */
const copies = (src: string, tag: string, n: number): Upload[] =>
  Array.from({ length: n }, (_, k) => ({ name: src.replace(/(\.[a-z]+)$/, `_${tag}${pad2(k + 1)}$1`), src }));

const uploadName = (u: Upload) => (typeof u === 'string' ? u : u.name);
const fixturePath = (name: string) => {
  const p = path.join(FIX, name);
  if (!fs.existsSync(p)) throw new Error(`ไม่พบ fixture ${p} · รัน python3 test/fixtures/make_fixtures.py ก่อน`);
  return p;
};
const mimeOf = (name: string) =>
  name.endsWith('.png') ? 'image/png' : name.endsWith('.txt') ? 'text/plain' : 'image/jpeg';
function payload(u: Upload) {
  const name = uploadName(u);
  const src = typeof u === 'string' ? u : u.src;
  return { name, mimeType: mimeOf(name), buffer: fs.readFileSync(fixturePath(src)) };
}

// ---------------------------------------------------------------- sessions

let contexts: BrowserContext[] = [];
let apis: APIRequestContext[] = [];

test.afterEach(async () => {
  for (const c of contexts) await c.close().catch(() => {});
  for (const a of apis) await a.dispose().catch(() => {});
  contexts = [];
  apis = [];
});

async function loginUI(page: Page, user: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

async function blankPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ baseURL: BASE, acceptDownloads: true });
  contexts.push(ctx);
  return ctx.newPage();
}

async function userPage(browser: Browser, user: string): Promise<Page> {
  const page = await blankPage(browser);
  await loginUI(page, user);
  return page;
}

async function apiAs(user?: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  apis.push(ctx);
  if (user) {
    const r = await ctx.post('/api/login', {
      data: { username: user, password: PASSWORD },
      headers: { Accept: 'application/json' },
    });
    expect(r.status(), `API login ${user}`).toBe(200);
  }
  return ctx;
}

async function testApi(p: string, data: Record<string, unknown> = {}) {
  const ctx = await apiAs();
  const r = await ctx.post(p, { headers: { 'X-Test-Key': TEST_KEY }, data });
  expect(r.status(), `${p} → ${await r.text()}`).toBe(200);
}
const reset = () => testApi('/api/test/reset');
const setPaused = (paused: boolean) => testApi('/api/test/dispatcher', { paused });

// ---------------------------------------------------------------- items

type Item = {
  id: string;
  filename: string;
  unit: string;
  urgent: boolean;
  state: string;
  status: string;
  original_status: string;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
};

async function itemsApi(api: APIRequestContext): Promise<Item[]> {
  const r = await api.get('/api/items');
  expect(r.status(), 'GET /api/items').toBe(200);
  return ((await r.json()) as { items: Item[] }).items;
}

/** รอให้มี n รายการและทุกรายการได้สถานะสุดท้าย (state DONE) */
async function settle(api: APIRequestContext, n: number, timeout = 60_000): Promise<Item[]> {
  let last: Item[] = [];
  await expect
    .poll(
      async () => {
        last = await itemsApi(api);
        return `${last.filter((i) => i.state === 'DONE').length}/${last.length}`;
      },
      { timeout, intervals: [250, 500, 1000], message: `รอ ${n} รายการได้สถานะสุดท้าย` },
    )
    .toBe(`${n}/${n}`);
  return last;
}

type Row = {
  id: string;
  item: string;
  unit: string;
  urgent: string;
  status: string;
  original: string;
  seq: string;
  attempts: string;
  upstream: string;
  requestId: string;
};

/** อ่านแอตทริบิวต์ของทุก result-row จากหน้า /results (DESIGN §6.4) */
async function domRows(page: Page): Promise<Row[]> {
  await page.goto('/results');
  await page.waitForLoadState('domcontentloaded');
  return page.getByTestId('result-row').evaluateAll((els) =>
    els.map((e) => ({
      id: e.getAttribute('data-id') ?? '',
      item: e.getAttribute('data-item') ?? '',
      unit: e.getAttribute('data-unit') ?? '',
      urgent: e.getAttribute('data-urgent') ?? '',
      status: e.getAttribute('data-status') ?? '',
      original: e.getAttribute('data-original-status') ?? '',
      seq: e.getAttribute('data-seq') ?? '',
      attempts: e.getAttribute('data-attempts') ?? '',
      upstream: e.getAttribute('data-upstream') ?? '',
      requestId: e.getAttribute('data-request-id') ?? '',
    })),
  );
}

function rowOf(rows: Row[], item: string): Row {
  const hit = rows.filter((r) => r.item === item);
  expect(hit.length, `result-row data-item="${item}"`).toBe(1);
  return hit[0];
}

// ---------------------------------------------------------------- submit

type Outcome = { status: number; retryAfter: string | null; error: string };

/** ส่งชุดผ่านหน้า /submit (submit-files · submit-urgent · submit-send) · คืนรหัส HTTP จริงของ POST /api/batches */
async function submitUI(page: Page, uploads: Upload[], urgent = false): Promise<Outcome> {
  if (new URL(page.url()).pathname !== '/submit') await page.goto('/submit');
  const input = page.getByTestId('submit-files');
  if (uploads.every((u) => typeof u === 'string')) await input.setInputFiles(uploads.map((u) => fixturePath(u as string)));
  else await input.setInputFiles(uploads.map(payload));
  const box = page.getByTestId('submit-urgent');
  if (urgent) await box.check();
  else await box.uncheck();
  const respP = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/batches' && r.request().method() === 'POST');
  await page.getByTestId('submit-send').click();
  const resp = await respP;
  const status = resp.status();
  let error = '';
  if (status === 201) {
    await expect(page.getByTestId('submit-result')).toBeVisible();
  } else {
    await expect(page.getByTestId('submit-error')).toBeVisible();
    error = await page.getByTestId('submit-error').innerText();
  }
  return { status, retryAfter: resp.headers()['retry-after'] ?? null, error };
}

/** ส่งชุดตรงที่ POST /api/batches (multipart เดียวกับหน้าเว็บ) · ใช้ใน V17 ที่ต้องส่งหลายร้อยรายการ */
async function submitApi(api: APIRequestContext, uploads: Upload[], urgent = false): Promise<Outcome> {
  const fd = new FormData();
  for (const u of uploads) {
    const p = payload(u);
    fd.append('files', new Blob([p.buffer], { type: p.mimeType }), p.name);
  }
  fd.append('urgent', urgent ? 'true' : 'false');
  const r = await api.post('/api/batches', { multipart: fd });
  return { status: r.status(), retryAfter: r.headers()['retry-after'] ?? null, error: r.ok() ? '' : await r.text() };
}

// ---------------------------------------------------------------- report · telemetry

type ReportRow = {
  unit: string;
  okRate: string;
  alert: string;
  total: string;
  ok: string;
  warn: string;
  nAlert: string;
  invalid: string;
  error: string;
};

async function reportRows(page: Page): Promise<Record<string, ReportRow>> {
  const rows = await page.getByTestId('report-row').evaluateAll((els) =>
    els.map((e) => ({
      unit: e.getAttribute('data-unit') ?? '',
      okRate: e.getAttribute('data-ok-rate') ?? '',
      alert: e.getAttribute('data-alert') ?? '',
      total: e.getAttribute('data-total') ?? '',
      ok: e.getAttribute('data-n-ok') ?? '',
      warn: e.getAttribute('data-n-warn') ?? '',
      nAlert: e.getAttribute('data-n-alert') ?? '',
      invalid: e.getAttribute('data-n-invalid') ?? '',
      error: e.getAttribute('data-n-error') ?? '',
    })),
  );
  return Object.fromEntries(rows.map((r) => [r.unit, r]));
}

async function openReport(page: Page, date?: string) {
  await page.goto(date ? `/report?date=${date}` : '/report');
  await expect(page.getByTestId('report-row').first()).toBeAttached();
  return reportRows(page);
}

const todayBangkok = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );
const shiftDay = (d: string, days: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

type Upstream = { upstream: string; state: string; count: number };
async function telemetryView(page: Page): Promise<{ pending: number; upstreams: Upstream[] }> {
  await page.goto('/telemetry');
  const txt = await page.getByTestId('telemetry-pending').innerText();
  const upstreams = await page.getByTestId('upstream-row').evaluateAll((els) =>
    els.map((e) => ({
      upstream: e.getAttribute('data-upstream') ?? '',
      state: e.getAttribute('data-state') ?? '',
      count: Number(e.getAttribute('data-count') ?? 'NaN'),
    })),
  );
  return { pending: Number(txt.replace(/[^\d]/g, '')), upstreams };
}

// ---------------------------------------------------------------- docker compose (V15–V17)

function compose(args: string[], env: Record<string, string> = {}): string {
  return execFileSync('docker', ['compose', ...args], {
    cwd: COMPOSE_DIR,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  });
}

async function waitHealth(timeout = 180_000) {
  const api = await apiAs();
  await expect
    .poll(
      async () => {
        try {
          const r = await api.get('/api/health', { timeout: 5_000 });
          return r.status();
        } catch {
          return 0;
        }
      },
      { timeout, intervals: [500, 1000, 2000], message: 'GET /api/health → 200' },
    )
    .toBe(200);
}

const note = (type: string, description: string) => {
  test.info().annotations.push({ type, description });
  console.log(`  [${type}] ${description}`);
};

// ================================================================= tests

test.beforeAll(() => {
  if (!fs.existsSync(FIX)) throw new Error(`ไม่พบ ${FIX} · รัน python3 test/fixtures/make_fixtures.py ก่อน`);
});

test.beforeEach(async () => {
  await reset();
});

test('V1 · เปิดระบบ · health · ล็อกอิน 4 บัญชี · รหัสผิด · cooler.jpg → OK', async ({ browser }) => {
  const anon = await apiAs();
  const h = await anon.get('/api/health');
  expect(h.status()).toBe(200);
  expect(await h.json()).toMatchObject({ status: 'ok' });

  // รหัสผิด → login-error · ไม่สร้างเซสชัน
  const p = await blankPage(browser);
  await p.goto('/login');
  await expect(p.getByTestId('build-stamp')).toHaveCount(1);
  await expect(p.getByTestId('build-stamp')).toContainText(TAG);
  await p.getByTestId('login-username').fill('staff1');
  await p.getByTestId('login-password').fill('wrong-password');
  await p.getByTestId('login-submit').click();
  await expect(p.getByTestId('login-error')).toBeVisible();
  expect(new URL(p.url()).pathname).toBe('/login');
  await p.goto('/submit');
  await expect(p).toHaveURL(/\/login/);

  // 4 บัญชี → หน้าแรกของบทบาท · build-stamp 1 ชิ้นทุกหน้า
  const homes: Array<[string, string]> = [
    ['staff1', '/submit'],
    ['staff2', '/submit'],
    ['reviewer1', '/results'],
    ['admin1', '/telemetry'],
  ];
  const pages: Record<string, Page> = {};
  for (const [user, home] of homes) {
    const page = await userPage(browser, user);
    expect(new URL(page.url()).pathname, `${user} หน้าแรก`).toBe(home);
    await expect(page.getByTestId('build-stamp')).toHaveCount(1);
    await expect(page.getByTestId('build-stamp')).toContainText(TAG);
    await expect(page.getByTestId('build-stamp')).toContainText(/mock/i);
    pages[user] = page;
  }

  // รายการปกติ cooler.jpg → a8_f8_s8 → OK
  const out = await submitUI(pages.staff1, ['cooler.jpg']);
  expect(out.status).toBe(201);
  await settle(await apiAs('reviewer1'), 1);
  const row = rowOf(await domRows(pages.reviewer1), 'cooler.jpg');
  expect(row).toMatchObject({ unit: 'U1', urgent: 'false', status: 'OK', original: 'OK', seq: '1', attempts: '1' });
  expect(row.upstream).toMatch(/:(8101|8201)/);
  expect(row.requestId).toMatch(/^[0-9a-f]{32}$/);
  note('V1', `cooler.jpg → ${row.status} seq ${row.seq} attempts ${row.attempts} upstream ${row.upstream}`);
});

// V2–V6 · ค่าขอบ R1–R4 และ G7 (TEST-DATA §1)
const RULE_CASES: Array<{ id: string; title: string; cases: Array<[string, string]> }> = [
  {
    id: 'V2',
    title: 'R1 สต็อกรวม · เส้น T 10 และ T 20',
    cases: [
      ['a3_f3_s3.jpg', 'ALERT'],
      ['a4_f3_s3.jpg', 'WARN'],
      ['a5_f3_s3.jpg', 'WARN'],
      ['a7_f6_s6.jpg', 'WARN'],
      ['a8_f6_s6.jpg', 'OK'],
      ['a9_f6_s6.jpg', 'OK'],
    ],
  },
  {
    id: 'V3',
    title: 'R2 ยี่ห้อหมด · N 0/1/2',
    cases: [
      ['a12_f12_s0.jpg', 'ALERT'],
      ['a12_f12_s1.jpg', 'WARN'],
      ['a12_f12_s2.jpg', 'WARN'],
    ],
  },
  {
    id: 'V4',
    title: 'R3 ยี่ห้อใกล้หมด · N 2/3/4',
    cases: [
      ['a12_f12_s2.jpg', 'WARN'],
      ['a12_f12_s3.jpg', 'OK'],
      ['a12_f12_s4.jpg', 'OK'],
    ],
  },
  {
    id: 'V5',
    title: 'R4 ภาพใช้ไม่ได้ · เส้น T 45 และ T 0',
    cases: [
      ['a20_f18_s6.jpg', 'OK'],
      ['a20_f19_s6.jpg', 'OK'],
      ['a20_f20_s6.jpg', 'INVALID'],
      ['a0_f0_s0.jpg', 'INVALID'],
      ['a1_f0_s0.jpg', 'ALERT'],
      ['a1_f1_s0.jpg', 'ALERT'],
    ],
  },
  {
    id: 'V6',
    title: 'G7 ลำดับความสำคัญ · ชื่อไฟล์จำลอง',
    cases: [
      ['a0_f0_s0_pri.jpg', 'INVALID'],
      ['a30_f15_s1.jpg', 'INVALID'],
      ['a3_f3_s3_pri.jpg', 'ALERT'],
      ['a12_f12_s1.jpg', 'WARN'],
      ['a9_f7_s5_a.jpg', 'OK'],
      ['cooler.jpg', 'OK'],
    ],
  },
];

for (const rc of RULE_CASES) {
  test(`${rc.id} · ${rc.title}`, async ({ browser }) => {
    const staff = await userPage(browser, 'staff1');
    const reviewer = await userPage(browser, 'reviewer1');
    const names = rc.cases.map(([n]) => n);
    expect((await submitUI(staff, names)).status).toBe(201);
    await settle(await apiAs('reviewer1'), names.length);
    const rows = await domRows(reviewer);
    const got = rc.cases.map(([n]) => `${n} → ${rowOf(rows, n).status}`);
    const want = rc.cases.map(([n, s]) => `${n} → ${s}`);
    note(rc.id, got.join(' · '));
    expect(got).toEqual(want);
    for (const [n] of rc.cases) expect(rowOf(rows, n).original, `${n} data-original-status`).toBe(rowOf(rows, n).status);
  });
}

test('V7 · G1 ชุด 0/1/29/30/31 · G2 ขนาดพอดี/เกิน · ไฟล์ไม่ใช่ภาพ', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const rev = await apiAs('reviewer1');
  const log: string[] = [];

  // G1 เส้น 1 และเส้น 30
  let o = await submitUI(staff, []);
  expect(o.status, 'G1 0 ไฟล์').toBe(400);
  o = await submitUI(staff, series('a8_f8_s8', 1, 31));
  expect(o.status, 'G1 31 ไฟล์').toBe(400);
  expect(o.error.length).toBeGreaterThan(0);
  expect(await itemsApi(rev), 'G1 ปฏิเสธทั้งชุด ไม่มีแถวใหม่').toHaveLength(0);
  log.push('0 → 400', '31 → 400 (0 แถว)');

  expect((await submitUI(staff, ['a8_f8_s8_01.jpg'])).status, 'G1 1 ไฟล์').toBe(201);
  expect((await submitUI(staff, series('a8_f8_s8', 1, 29))).status, 'G1 29 ไฟล์').toBe(201);
  await settle(rev, 30);
  const t0 = Date.now();
  expect((await submitUI(staff, series('a8_f8_s8', 1, 30))).status, 'G1 30 ไฟล์').toBe(201);
  await settle(rev, 60, 60_000);
  const secs = (Date.now() - t0) / 1000;
  log.push('1 → 201', '29 → 201', `30 → 201 เสร็จครบใน ${secs.toFixed(1)} s`);
  expect(secs, 'ชุด 30 รายการได้สถานะสุดท้ายภายใน 60 วินาที').toBeLessThanOrEqual(60);

  // G2 ขนาด 5,242,879 · 5,242,880 · 5,242,881 (+ ภาพปกติ 2) · .txt · PNG
  expect(fs.statSync(fixturePath('a8_f8_s8_size_eq.jpg')).size).toBe(5_242_880);
  expect((await submitUI(staff, ['a8_f8_s8_size_lt.jpg'])).status, 'G2 5,242,879').toBe(201);
  expect((await submitUI(staff, ['a8_f8_s8_size_eq.jpg'])).status, 'G2 5,242,880').toBe(201);
  o = await submitUI(staff, ['a8_f8_s8_size_gt_peer1.jpg', 'a8_f8_s8_size_gt.jpg', 'a8_f8_s8_size_gt_peer2.jpg']);
  expect(o.status, 'G2 5,242,881 + ภาพปกติ 2').toBe(400);
  o = await submitUI(staff, ['a8_f8_s8_01.jpg', 'notes.txt']);
  expect(o.status, 'G2 notes.txt + ภาพปกติ').toBe(400);
  expect((await submitUI(staff, ['a8_f8_s8.png'])).status, 'G2 PNG').toBe(201);
  const items = await settle(rev, 63);
  expect(items.filter((i) => i.filename.includes('size_gt')), 'ไม่มีแถวของชุดที่ถูกปฏิเสธ').toHaveLength(0);
  expect(items.filter((i) => i.filename === 'notes.txt')).toHaveLength(0);
  const rows = await domRows(await userPage(browser, 'reviewer1'));
  for (const n of ['a8_f8_s8_size_lt.jpg', 'a8_f8_s8_size_eq.jpg', 'a8_f8_s8.png']) expect(rowOf(rows, n).status, n).toBe('OK');
  log.push('5,242,879 → 201', '5,242,880 → 201', '5,242,881+2 → 400', 'txt+1 → 400', 'png → 201 OK');
  note('V7', log.join(' · '));
});

test('V8 · G3 ชุดด่วน 4/5/6 · data-urgent', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const rev = await apiAs('reviewer1');
  expect((await submitUI(staff, series('urgent4', 1, 4), true)).status, 'ด่วน 4').toBe(201);
  expect((await submitUI(staff, series('urgent5', 1, 5), true)).status, 'ด่วน 5').toBe(201);
  const o = await submitUI(staff, series('urgent6', 1, 6), true);
  expect(o.status, 'ด่วน 6').toBe(400);
  expect((await submitUI(staff, ['a8_f8_s8_01.jpg'], false)).status, 'ปกติ 1').toBe(201);
  await settle(rev, 10);
  const rows = await domRows(await userPage(browser, 'reviewer1'));
  expect(rows.filter((r) => r.item.startsWith('urgent6')), 'ด่วน 6 ไม่มีแถว').toHaveLength(0);
  expect(rows.filter((r) => r.urgent === 'true').map((r) => r.item).sort()).toEqual(
    [...series('urgent4', 1, 4), ...series('urgent5', 1, 5)].sort(),
  );
  expect(rowOf(rows, 'a8_f8_s8_01.jpg').urgent).toBe('false');
  note('V8', 'ด่วน 4 → 201 · ด่วน 5 → 201 · ด่วน 6 → 400 (0 แถว) · data-urgent true 9 แถว · ปกติ false');
});

function urgentPattern(rows: Row[]): { pattern: string; seqs: number[] } {
  const sorted = [...rows].sort((a, b) => Number(a.seq) - Number(b.seq));
  return { pattern: sorted.map((r) => (r.urgent === 'true' ? 'U' : 'N')).join(''), seqs: sorted.map((r) => Number(r.seq)) };
}

test('V9 · G4 ด่วนติดกัน ≤ 4 ขณะมีปกติรอ · ไม่มีปกติรอ → ติดกันได้', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const reviewer = await userPage(browser, 'reviewer1');
  const rev = await apiAs('reviewer1');

  await setPaused(true);
  expect((await submitUI(staff, series('n', 1, 10))).status).toBe(201);
  expect((await submitUI(staff, series('u1', 1, 5), true)).status).toBe(201);
  expect((await submitUI(staff, series('u2', 1, 5), true)).status).toBe(201);
  await setPaused(false);
  await settle(rev, 20);
  const rows = await domRows(reviewer);
  const { pattern, seqs } = urgentPattern(rows);
  expect(seqs, 'data-seq 1..20 ไม่ซ้ำ').toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  const maxRun = Math.max(...pattern.split('N').slice(0, -1).map((s) => s.length));
  expect(maxRun, 'ด่วนติดกันขณะมีปกติรอ').toBeLessThanOrEqual(4);
  const thirdNormal = seqs[pattern.split('').map((c, i) => (c === 'N' ? i : -1)).filter((i) => i >= 0)[2]];
  for (const r of rows.filter((x) => x.urgent === 'true')) expect(Number(r.seq), `${r.item} ก่อนปกติรายการที่ 3`).toBeLessThan(thirdNormal);
  expect(pattern).toBe('UUUUNUUUUNUUNNNNNNNN');
  // ในกลุ่มเดียวกันเรียงตามเวลารับ
  const order = (prefix: string) => rows.filter((r) => r.item.startsWith(prefix)).sort((a, b) => Number(a.seq) - Number(b.seq)).map((r) => r.item);
  expect(order('n_')).toEqual(series('n', 1, 10));
  expect([...order('u1_'), ...order('u2_')]).toEqual([...series('u1', 1, 5), ...series('u2', 1, 5)]);

  // ไม่มีปกติรอ → ด่วน 10 รายการติดกันได้
  await reset();
  await setPaused(true);
  expect((await submitUI(staff, series('u1', 1, 5), true)).status).toBe(201);
  expect((await submitUI(staff, series('u2', 1, 5), true)).status).toBe(201);
  await setPaused(false);
  await settle(rev, 10);
  const only = urgentPattern(await domRows(reviewer));
  expect(only.pattern).toBe('UUUUUUUUUU');
  expect(only.seqs).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
  note('V9', `ปกติ 10 + ด่วน 5 + ด่วน 5 → ${pattern} (ด่วนติดกันสูงสุด ${maxRun}) · ด่วนล้วน 10 → ${only.pattern}`);
});

test('V10 · G5 fail2 → OK ครั้งที่ 3 · poison → ERROR 3 ครั้ง · ok → 1 ครั้ง', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const reviewer = await userPage(browser, 'reviewer1');
  const names = ['a8_f8_s8_fail2.jpg', 'a8_f8_s8_poison.jpg', 'a8_f8_s8_ok.jpg'];
  expect((await submitUI(staff, names)).status).toBe(201);
  await settle(await apiAs('reviewer1'), 3);
  await reviewer.waitForTimeout(1_500); // ไม่มีครั้งที่ 4
  const rows = await domRows(reviewer);
  const got = names.map((n) => `${n} ${rowOf(rows, n).status}/${rowOf(rows, n).attempts}`);
  note('V10', got.join(' · '));
  expect(got).toEqual(['a8_f8_s8_fail2.jpg OK/3', 'a8_f8_s8_poison.jpg ERROR/3', 'a8_f8_s8_ok.jpg OK/1']);
  // ERROR แก้ผลไม่ได้ (ผู้ส่งต้องส่งภาพใหม่เป็นรายการใหม่)
  await expect(reviewer.locator('[data-testid="result-row"][data-item="a8_f8_s8_poison.jpg"] [data-testid="override-open"]')).toBeDisabled();
});

test('V11 · G6 P+n 200 รับ · 201 → 429 Retry-After 60 · 209 → 120 · ชุดด่วนยังรับ', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const admin = await userPage(browser, 'admin1');
  const rev = await apiAs('reviewer1');
  await setPaused(true);
  for (let g = 1; g <= 6; g++) expect((await submitUI(staff, series(`pending${g}`, 1, 30))).status, `ชุดปกติ ${g} × 30`).toBe(201);
  expect((await submitUI(staff, series('pending7', 1, 19))).status, 'P = 199').toBe(201);
  expect((await submitUI(staff, ['a8_f8_s8_01.jpg'])).status, 'P + n = 200 → รับ').toBe(201);
  await expect.poll(async () => (await telemetryView(admin)).pending, { message: 'telemetry-pending = 200' }).toBe(200);
  expect(await itemsApi(rev)).toHaveLength(200);

  const o201 = await submitUI(staff, ['a8_f8_s8_02.jpg']);
  expect(o201.status, 'P + n = 201 → 429').toBe(429);
  expect(o201.retryAfter, 'Retry-After ของ 201').toBe('60');
  expect(o201.error).toContain('60');
  await expect(staff.getByTestId('submit-error')).toHaveAttribute('data-retry-after', '60');
  expect(await itemsApi(rev), 'ไม่มีแถวใหม่หลัง 429').toHaveLength(200);

  const o209 = await submitUI(staff, series('a8_f8_s8', 2, 10));
  expect(o209.status, 'P + n = 209 → 429').toBe(429);
  expect(o209.retryAfter, 'Retry-After ของ 209').toBe('120');

  expect((await submitUI(staff, series('urgent5', 1, 5), true)).status, 'ชุดด่วน 5 ไม่ถูก G6 ปฏิเสธ').toBe(201);
  expect(await itemsApi(rev)).toHaveLength(205);
  expect((await telemetryView(admin)).pending, 'ชุดด่วนไม่นับใน P').toBe(200);
  await setPaused(false);
  note('V11', `P 199 + 1 → 201 · telemetry-pending 200 · +1 → ${o201.status} Retry-After ${o201.retryAfter} · +9 → ${o209.status} Retry-After ${o209.retryAfter} · ด่วน 5 → 201`);
});

test('V12 · G8 เหตุผล 9/10/11 ตัว · สถานะเดิมคงอยู่ · staff/admin แก้ไม่ได้', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const reviewer = await userPage(browser, 'reviewer1');
  const rev = await apiAs('reviewer1');
  expect((await submitUI(staff, ['a7_f6_s6.jpg', 'a12_f12_s0.jpg', 'a8_f8_s8_01.jpg'])).status).toBe(201);
  await settle(rev, 3);
  await reviewer.goto('/results');
  await expect(reviewer.getByTestId('override-open')).toHaveCount(3);
  const row = (n: string) => reviewer.locator(`[data-testid="result-row"][data-item="${n}"]`);

  async function override(item: string, status: string, reason: string) {
    await row(item).getByTestId('override-open').click();
    await reviewer.getByTestId('override-status').selectOption(status);
    await reviewer.getByTestId('override-reason').fill(reason);
    const respP = reviewer.waitForResponse((r) => r.url().includes('/override') && r.request().method() === 'POST');
    await reviewer.getByTestId('override-submit').click();
    return (await respP).status();
  }

  // 9 ตัว → ปฏิเสธ · ช่องว่างหัวท้ายไม่นับ
  expect(await override('a7_f6_s6.jpg', 'OK', 'ขวดนับผิด'), 'เหตุผล 9 ตัว').toBe(400);
  await expect(reviewer.getByTestId('override-error')).toBeVisible();
  await reviewer.getByTestId('override-reason').fill('  ขวดนับผิด  ');
  let respP = reviewer.waitForResponse((r) => r.url().includes('/override') && r.request().method() === 'POST');
  await reviewer.getByTestId('override-submit').click();
  expect((await respP).status(), 'เหตุผล 9 ตัวหลังตัดช่องว่าง').toBe(400);
  await expect(reviewer.getByTestId('override-error')).toBeVisible();
  // 10 ตัว → บันทึก
  await reviewer.getByTestId('override-reason').fill('ขวดนับผิด1');
  respP = reviewer.waitForResponse((r) => r.url().includes('/override') && r.request().method() === 'POST');
  await reviewer.getByTestId('override-submit').click();
  expect((await respP).status(), 'เหตุผล 10 ตัว').toBe(200);
  await expect(row('a7_f6_s6.jpg')).toHaveAttribute('data-status', 'OK');
  await expect(row('a7_f6_s6.jpg')).toHaveAttribute('data-original-status', 'WARN');
  // 11 ตัว → บันทึก
  expect(await override('a12_f12_s0.jpg', 'WARN', 'ขวดนับผิด12'), 'เหตุผล 11 ตัว').toBe(200);
  await expect(row('a12_f12_s0.jpg')).toHaveAttribute('data-status', 'WARN');
  await expect(row('a12_f12_s0.jpg')).toHaveAttribute('data-original-status', 'ALERT');

  // หลังโหลดใหม่ค่าเดิมยังอยู่ · ประวัติการแก้
  const rows = await domRows(reviewer);
  expect(rowOf(rows, 'a7_f6_s6.jpg')).toMatchObject({ status: 'OK', original: 'WARN' });
  expect(rowOf(rows, 'a12_f12_s0.jpg')).toMatchObject({ status: 'WARN', original: 'ALERT' });
  const target = rowOf(rows, 'a8_f8_s8_01.jpg');
  const hist = await rev.get(`/api/items/${rowOf(rows, 'a7_f6_s6.jpg').id}/override`);
  expect(hist.status()).toBe(200);
  const h = (await hist.json()).history as Array<{ reason: string; old_status: string; new_status: string }>;
  expect(h).toHaveLength(1);
  expect(h[0]).toMatchObject({ reason: 'ขวดนับผิด1', old_status: 'WARN', new_status: 'OK' });

  // staff1 · admin1 ไม่เห็นปุ่ม · เรียก API → 403
  await staff.goto('/results');
  await expect(staff.getByTestId('result-row').first()).toBeAttached();
  await expect(staff.getByTestId('override-open')).toHaveCount(0);
  for (const user of ['staff1', 'admin1']) {
    const api = await apiAs(user);
    const r = await api.post(`/api/items/${target.id}/override`, { data: { status: 'WARN', reason: 'ขวดนับผิด12345' } });
    expect(r.status(), `${user} แก้ผล`).toBe(403);
  }
  const admin = await userPage(browser, 'admin1');
  await admin.goto('/results');
  await expect(admin).toHaveURL(/\/login/);
  expect(rowOf(await domRows(reviewer), 'a8_f8_s8_01.jpg')).toMatchObject({ status: 'OK', original: 'OK' });
  note('V12', '9 ตัว → 400 · "␠␠9␠␠" → 400 · 10 ตัว → 200 (WARN→OK original WARN) · 11 ตัว → 200 (ALERT→WARN) · staff1/admin1 → 403');
});

test('V13 · G9 G10 ค่าขอบ · ไม่นับ INVALID/ERROR · เปลี่ยนตามแก้ผล · CSV ตรง report-row', async ({ browser }) => {
  const s1 = await userPage(browser, 'staff1');
  const s2 = await userPage(browser, 'staff2');
  const reviewer = await userPage(browser, 'reviewer1');
  const rev = await apiAs('reviewer1');
  const today = todayBangkok();
  const log: string[] = [];
  const pick = (r: ReportRow) => `${r.okRate}/${r.alert}`;

  // ก · U1 OK 2 · WARN 1 (+ INVALID 1 ไม่นับ) → 66.7 · U2 INVALID 1 · ERROR 1 → NA total 2
  expect((await submitUI(s1, ['a8_f8_s8_01.jpg', 'a8_f8_s8_02.jpg', 'a7_f6_s6.jpg', 'a0_f0_s0.jpg'])).status).toBe(201);
  expect((await submitUI(s2, ['a0_f0_s0_pri.jpg', 'a8_f8_s8_poison.jpg'])).status).toBe(201);
  const items = await settle(rev, 6);
  let rep = await openReport(reviewer);
  await expect(reviewer.getByTestId('report-date')).toHaveValue(today);
  await expect(reviewer.getByTestId('report-row')).toHaveCount(2);
  expect(rep.U1).toMatchObject({ okRate: '66.7', alert: 'none', total: '4', ok: '2', warn: '1', nAlert: '0', invalid: '1', error: '0' });
  expect(rep.U2).toMatchObject({ okRate: 'NA', total: '2', ok: '0', invalid: '1', error: '1' });
  log.push(`OK2 WARN1 INVALID1 → ${pick(rep.U1)}`, `INVALID1 ERROR1 → ${rep.U2.okRate} total ${rep.U2.total}`);

  // G11 · CSV
  const [dl] = await Promise.all([reviewer.waitForEvent('download'), reviewer.getByTestId('report-export-csv').click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  expect(csv[0]).toBe(CSV_HEADER);
  const csvRows = Object.fromEntries(csv.slice(1).map((l) => l.split(',')).map((f) => [f[1], f]));
  for (const u of ['U1', 'U2']) {
    const r = rep[u];
    expect(csvRows[u], `CSV ${u}`).toEqual([today, u, r.total, r.ok, r.warn, r.nAlert, r.invalid, r.error, r.okRate]);
  }
  log.push(`CSV ${csv.length - 1} แถวตรง report-row`);

  // แก้ผล WARN → OK → 100.0
  const warn = items.find((i) => i.filename === 'a7_f6_s6.jpg')!;
  const ov = await rev.post(`/api/items/${warn.id}/override`, { data: { status: 'OK', reason: 'ขวดนับผิด1' } });
  expect(ov.status()).toBe(200);
  rep = await openReport(reviewer);
  expect(rep.U1).toMatchObject({ okRate: '100.0', alert: 'none', ok: '3', warn: '0' });
  log.push(`แก้ WARN→OK → ${rep.U1.okRate}`);

  // report-date · วันก่อนไม่มีรายการ → 1 แถวต่อหน่วยงาน NA
  await reviewer.getByTestId('report-date').fill(shiftDay(today, -1));
  await expect(reviewer).toHaveURL(new RegExp(`date=${shiftDay(today, -1)}`));
  await expect(reviewer.locator('[data-testid="report-row"][data-unit="U1"]')).toHaveAttribute('data-total', '0');
  rep = await reportRows(reviewer);
  expect(rep.U1).toMatchObject({ okRate: 'NA', total: '0' });
  expect(rep.U2).toMatchObject({ okRate: 'NA', total: '0' });

  // ข · G10 เส้น 60.0 และ G9 ปัดครึ่งขึ้น
  await reset();
  expect((await submitUI(s1, ['a8_f8_s8_01.jpg', 'a8_f8_s8_02.jpg', 'a7_f6_s6.jpg', 'a4_f3_s3.jpg'])).status).toBe(201);
  // U2: OK 1 · WARN 6 · ALERT 1 → 1/8 = 12.5
  expect((await submitUI(s2, ['a8_f8_s8_01.jpg', ...copies('a7_f6_s6.jpg', 'w', 6), 'a3_f3_s3.jpg'])).status).toBe(201);
  await settle(rev, 12);
  rep = await openReport(reviewer);
  expect(pick(rep.U1), 'OK2 WARN2 = 50.0').toBe('50.0/red');
  expect(pick(rep.U2), 'OK1 WARN6 ALERT1 = 12.5').toBe('12.5/red');
  log.push(`OK2 WARN2 → ${pick(rep.U1)}`, `OK1 WARN6 ALERT1 → ${pick(rep.U2)}`);

  expect((await submitUI(s1, ['a8_f8_s8_03.jpg'])).status).toBe(201);
  // U2: + OK 2 · WARN 6 → OK 3 / 16 = 18.75 → 18.8
  expect((await submitUI(s2, ['a8_f8_s8_02.jpg', 'a8_f8_s8_03.jpg', ...copies('a4_f3_s3.jpg', 'w', 6)])).status).toBe(201);
  await settle(rev, 21);
  rep = await openReport(reviewer);
  expect(pick(rep.U1), 'OK3 WARN2 = 60.0').toBe('60.0/none');
  expect(pick(rep.U2), 'OK3 WARN12 ALERT1 = 18.75').toBe('18.8/red');
  log.push(`OK3 WARN2 → ${pick(rep.U1)}`, `OK3/16 → ${pick(rep.U2)}`);

  expect((await submitUI(s1, ['a8_f8_s8_04.jpg', 'a8_f8_s8_05.jpg', 'a5_f3_s3.jpg'])).status).toBe(201);
  await settle(rev, 24);
  rep = await openReport(reviewer);
  expect(pick(rep.U1), 'OK5 WARN3 = 62.5').toBe('62.5/none');
  log.push(`OK5 WARN3 → ${pick(rep.U1)}`);
  note('V13', log.join(' · '));
});

test('V14 · G12 สิทธิ์ตามบทบาท (หน้า → /login · API → 403)', async ({ browser }) => {
  const s1 = await userPage(browser, 'staff1');
  const s2 = await userPage(browser, 'staff2');
  const reviewer = await userPage(browser, 'reviewer1');
  const admin = await userPage(browser, 'admin1');
  const rev = await apiAs('reviewer1');
  expect((await submitUI(s1, ['a8_f8_s8_01.jpg', 'a8_f8_s8_02.jpg'])).status).toBe(201);
  expect((await submitUI(s2, ['a8_f8_s8_03.jpg'])).status).toBe(201);
  await settle(rev, 3);

  const units = async (p: Page) => (await domRows(p)).map((r) => r.unit).sort();
  expect(await units(s2), 'staff2 ไม่เห็น U1').toEqual(['U2']);
  expect(await units(s1), 'staff1 ไม่เห็น U2').toEqual(['U1', 'U1']);
  expect(await units(reviewer), 'reviewer1 เห็นทุกหน่วย').toEqual(['U1', 'U1', 'U2']);
  await expect(s1.locator('a[href="/report"], a[href="/telemetry"]')).toHaveCount(0);

  const denied: Array<[Page, string, string]> = [
    [admin, 'admin1', '/submit'],
    [admin, 'admin1', '/results'],
    [admin, 'admin1', '/report'],
    [s1, 'staff1', '/telemetry'],
    [s1, 'staff1', '/report'],
    [reviewer, 'reviewer1', '/telemetry'],
    [reviewer, 'reviewer1', '/submit'],
  ];
  for (const [p, user, url] of denied) {
    await p.goto(url);
    await expect(p, `${user} เปิด ${url}`).toHaveURL(/\/login/);
  }
  const apiDenied: Array<[string | undefined, 'get' | 'post', string]> = [
    [undefined, 'get', '/api/items'],
    ['staff1', 'get', '/api/telemetry'],
    ['staff1', 'get', '/api/report'],
    ['reviewer1', 'get', '/api/telemetry'],
    ['admin1', 'get', '/api/items'],
    ['admin1', 'post', '/api/batches'],
    ['reviewer1', 'post', '/api/batches'],
  ];
  for (const [user, method, url] of apiDenied) {
    const api = await apiAs(user);
    const r = method === 'get' ? await api.get(url) : await api.post(url, { multipart: { urgent: 'false' } });
    expect(r.status(), `${user ?? 'ไม่ล็อกอิน'} ${method.toUpperCase()} ${url}`).toBe(403);
  }
  const s2items = await itemsApi(await apiAs('staff2'));
  expect(s2items.map((i) => i.unit)).toEqual(['U2']);
  note('V14', `staff2 เห็น U2 เท่านั้น · ${denied.length} หน้า → /login · ${apiDenied.length} API → 403`);
});

test('V15 · ชุด 30 → upstream-row 2 แถว data-count > 0 · ล็อกมี 2 upstream', async ({ browser }) => {
  const staff = await userPage(browser, 'staff1');
  const admin = await userPage(browser, 'admin1');
  const rev = await apiAs('reviewer1');
  expect(fs.existsSync(NGINX_LOG), `ไม่พบ ${NGINX_LOG}`).toBe(true);
  const offset = fs.statSync(NGINX_LOG).size;
  const t0 = Date.now();
  expect((await submitUI(staff, series('a8_f8_s8', 1, 30))).status).toBe(201);
  const items = await settle(rev, 30, 60_000);
  const secs = (Date.now() - t0) / 1000;
  const tel = await telemetryView(admin);
  expect(tel.upstreams, 'upstream-row 2 แถว').toHaveLength(2);
  for (const u of tel.upstreams) {
    expect(u.count, `${u.upstream} data-count`).toBeGreaterThan(0);
    expect(u.state, `${u.upstream} data-state`).toBe('up');
  }
  expect(tel.upstreams.reduce((a, u) => a + u.count, 0)).toBe(30);
  const ports = new Set(items.map((i) => (i.upstream ?? '').split(':').pop()));
  expect([...ports].sort()).toEqual(['8101', '8201']);

  // ล็อก hw: request_id|msec|upstream_addr|upstream_response_time|request_time|status|method|uri|tag
  await expect.poll(() => fs.statSync(NGINX_LOG).size).toBeGreaterThan(offset);
  const fd = fs.openSync(NGINX_LOG, 'r');
  const buf = Buffer.alloc(fs.statSync(NGINX_LOG).size - offset);
  fs.readSync(fd, buf, 0, buf.length, offset);
  fs.closeSync(fd);
  const lines = buf.toString('utf8').split('\n').filter((l) => l.includes('/v1/detect'));
  expect(lines.length).toBeGreaterThanOrEqual(30);
  for (const l of lines) {
    const f = l.split('|');
    expect(f, l).toHaveLength(9);
    expect(f[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(f[8]).toBe(TAG);
  }
  const logPorts = new Set(lines.map((l) => l.split('|')[2].split(':').pop()));
  expect([...logPorts].sort(), 'nginx_access.log มีทั้ง mock-ai-0 และ mock-ai-1').toEqual(['8101', '8201']);
  const ids = new Set(lines.map((l) => l.split('|')[0]));
  for (const i of items) expect(ids.has(i.request_id ?? ''), `request_id ${i.request_id} อยู่ในล็อก`).toBe(true);
  note('V15', `30 รายการเสร็จใน ${secs.toFixed(1)} s · ${tel.upstreams.map((u) => `${u.upstream}=${u.count} ${u.state}`).join(' · ')} · ล็อก ${lines.length} บรรทัด`);
});

test('V16 · stop mock-ai-1 → ชุด 20 ไม่มี ERROR · upstream mock-ai-1 down', async ({ browser }) => {
  test.setTimeout(300_000);
  const staff = await userPage(browser, 'staff1');
  const admin = await userPage(browser, 'admin1');
  const rev = await apiAs('reviewer1');
  compose(['stop', 'mock-ai-1']);
  try {
    await staff.waitForTimeout(10_000);
    const t0 = Date.now();
    expect((await submitUI(staff, series('a8_f8_s8', 1, 20))).status).toBe(201);
    const items = await settle(rev, 20, 180_000);
    const secs = (Date.now() - t0) / 1000;
    const bad = items.filter((i) => i.status === 'ERROR').map((i) => i.filename);
    expect(bad, 'ไม่มีรายการ ERROR').toEqual([]);
    expect(items.every((i) => i.status === 'OK')).toBe(true);
    const rows = await domRows(await userPage(browser, 'reviewer1'));
    expect(rows.filter((r) => r.status === 'ERROR')).toHaveLength(0);
    let tel = await telemetryView(admin);
    await expect
      .poll(async () => {
        tel = await telemetryView(admin);
        return tel.upstreams.find((u) => u.upstream.includes(':8201'))?.state ?? 'missing';
      }, { timeout: 45_000, message: 'upstream-row ของ mock-ai-1 (:8201) เป็น down' })
      .toBe('down');
    const up0 = tel.upstreams.find((u) => u.upstream.includes(':8101'));
    expect(up0?.state).toBe('up');
    expect(up0?.count).toBe(20);
    note('V16', `20 รายการ OK ทั้งหมดใน ${secs.toFixed(1)} s · ${tel.upstreams.map((u) => `${u.upstream}=${u.count} ${u.state}`).join(' · ')}`);
  } finally {
    compose(['start', 'mock-ai-1']);
    compose(['restart', 'nginx']); // ให้ nginx resolve ที่อยู่ของ mock-ai-1 ใหม่
  }
});

// ---------------------------------------------------------------- V17

/** รันกติกา R1–R4 · G3–G6 ที่ค่าขอบผ่าน API · คืนรายชื่อกติกาที่ผลไม่ตรงข้อกำหนด */
async function probeRules(details: string[]): Promise<string[]> {
  const failed = new Set<string>();
  const miss = (rule: string, msg: string) => {
    failed.add(rule);
    details.push(`${rule}: ${msg}`);
  };
  const staff = await apiAs('staff1');
  const rev = await apiAs('reviewer1');

  // R1–R4 + G5 ในชุดเดียว
  await reset();
  const cases: Array<[string, string, string, number?]> = [
    ['R1', 'a3_f3_s3.jpg', 'ALERT'],
    ['R1', 'a4_f3_s3.jpg', 'WARN'],
    ['R1', 'a5_f3_s3.jpg', 'WARN'],
    ['R1', 'a7_f6_s6.jpg', 'WARN'],
    ['R1', 'a8_f6_s6.jpg', 'OK'],
    ['R1', 'a9_f6_s6.jpg', 'OK'],
    ['R2', 'a12_f12_s0.jpg', 'ALERT'],
    ['R2', 'a12_f12_s1.jpg', 'WARN'],
    ['R3', 'a12_f12_s2.jpg', 'WARN'],
    ['R3', 'a12_f12_s3.jpg', 'OK'],
    ['R3', 'a12_f12_s4.jpg', 'OK'],
    ['R4', 'a20_f18_s6.jpg', 'OK'],
    ['R4', 'a20_f19_s6.jpg', 'OK'],
    ['R4', 'a20_f20_s6.jpg', 'INVALID'],
    ['R4', 'a0_f0_s0.jpg', 'INVALID'],
    ['R4', 'a1_f0_s0.jpg', 'ALERT'],
    ['R4', 'a1_f1_s0.jpg', 'ALERT'],
    ['G5', 'a8_f8_s8_fail2.jpg', 'OK', 3],
    ['G5', 'a8_f8_s8_poison.jpg', 'ERROR', 3],
    ['G5', 'a8_f8_s8_ok.jpg', 'OK', 1],
  ];
  const sub = await submitApi(staff, cases.map((c) => c[1]));
  expect(sub.status, `ส่งชุดกติกา ${sub.error}`).toBe(201);
  const items = await settle(rev, cases.length, 90_000);
  for (const [rule, name, want, attempts] of cases) {
    const it = items.find((i) => i.filename === name);
    if (!it) miss(rule, `${name} ไม่มีแถว`);
    else if (it.status !== want || (attempts !== undefined && it.attempts !== attempts))
      miss(rule, `${name} ได้ ${it.status}/${it.attempts} คาด ${want}${attempts ? `/${attempts}` : ''}`);
  }

  // G3 ด่วน 5 รับ · 6 ปฏิเสธ
  await reset();
  const u5 = await submitApi(staff, series('urgent5', 1, 5), true);
  if (u5.status !== 201) miss('G3', `ด่วน 5 ได้ ${u5.status} คาด 201`);
  const u6 = await submitApi(staff, series('urgent6', 1, 6), true);
  if (u6.status !== 400) miss('G3', `ด่วน 6 ได้ ${u6.status} คาด 400`);

  // G4 ปกติ 10 + ด่วน 5 + ด่วน 5
  await reset();
  await setPaused(true);
  await submitApi(staff, series('n', 1, 10));
  await submitApi(staff, series('u1', 1, 5), true);
  await submitApi(staff, series('u2', 1, 5), true);
  await setPaused(false);
  const g4 = await settle(rev, 20, 90_000);
  const pattern = [...g4]
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    .map((i) => (i.urgent ? 'U' : 'N'))
    .join('');
  if (pattern !== 'UUUUNUUUUNUUNNNNNNNN') miss('G4', `ลำดับ ${pattern}`);

  // G6 P = 199 → +1 รับ · +1 → 429 / 60 · +9 → 429 / 120
  await reset();
  await setPaused(true);
  for (let g = 1; g <= 6; g++) await submitApi(staff, series(`pending${g}`, 1, 30));
  await submitApi(staff, series('pending7', 1, 19));
  const at200 = await submitApi(staff, ['a8_f8_s8_01.jpg']);
  if (at200.status !== 201) miss('G6', `P+n=200 ได้ ${at200.status} คาด 201`);
  const at201 = await submitApi(staff, ['a8_f8_s8_02.jpg']);
  if (at201.status !== 429 || at201.retryAfter !== '60')
    miss('G6', `P+n=201 ได้ ${at201.status} Retry-After ${at201.retryAfter} คาด 429/60`);
  await reset();
  return [...failed];
}

test('V17 · BUG_MODE=1 → ชุดเดียวกันตก ≥ 3 กติกา (R1–R4 · G3–G6)', async () => {
  test.setTimeout(600_000);
  const details: string[] = [];
  let failed: string[] = [];
  try {
    compose(['up', '-d', '--no-deps', 'web'], { BUG_MODE: '1' });
    await waitHealth();
    failed = await probeRules(details);
  } finally {
    // คืนค่าตาม .env / env ของผู้รัน (ไม่บังคับค่า BUG_MODE)
    compose(['up', '-d', '--no-deps', 'web']);
    await waitHealth();
  }
  note('V17', `BUG_MODE=1 ตก ${failed.length} กติกา: ${failed.join(' ') || '-'}${details.length ? ` · ${details.join(' · ')}` : ''}`);
  expect(failed.length, 'จำนวนกติกาที่ตกเมื่อ BUG_MODE=1').toBeGreaterThanOrEqual(3);
});
