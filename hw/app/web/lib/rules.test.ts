/**
 * ทดสอบหน่วยของ web/lib/rules.ts กับทุกค่าขอบใน TEST-DATA.md (R1–R4 · G1–G3 · G6 · G8 · G9 · G10)
 *
 * รัน (Node ≥ 22.18 ตัด type เองได้):
 *   cd web && BUG_MODE=0 node --test lib/rules.test.ts   → ผ่านทั้งหมด
 *   cd web && BUG_MODE=1 node --test lib/rules.test.ts   → ไม่ผ่าน 3 ข้อ: TC-R1-5 · TC-R4-5 · TC-G6-2
 *
 * กลุ่ม "spec" ใช้ export ที่ผูกกับ BUG_MODE ของ process (แบบที่ระบบใช้จริง) จึงจับบั๊กได้เมื่อ BUG_MODE=1
 * กลุ่ม "bug-mode" ใช้ makeRules(0|1) ตรวจว่าทั้งสองโหมดต่างจากโจทย์ตรง 3 จุดพอดี (ผ่านทุกโหมด)
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

// import แบบ dynamic เพื่อให้ `node --test` โหลด .ts ได้ และ tsc (moduleResolution bundler) ยังตรวจชนิดได้
const R: typeof import('./rules') = await import(new URL('./rules.ts', import.meta.url).href);
type ModelStatus = import('./rules').ModelStatus;
type Rules = import('./rules').Rules;

// ───────────── ตารางค่าขอบจาก TEST-DATA.md ─────────────

/** TEST-DATA §1 · [TC, cola, fanta, sprite, สถานะที่คาด] */
const STATUS_ROWS: Array<[string, number, number, number, ModelStatus]> = [
  ['TC-R1-1', 3, 3, 3, 'ALERT'],
  ['TC-R1-2', 4, 3, 3, 'WARN'],
  ['TC-R1-3', 5, 3, 3, 'WARN'],
  ['TC-R1-4', 7, 6, 6, 'WARN'],
  ['TC-R1-5', 8, 6, 6, 'OK'],
  ['TC-R1-6', 9, 6, 6, 'OK'],
  ['TC-R2-1', 12, 12, 0, 'ALERT'],
  ['TC-R3-1', 12, 12, 1, 'WARN'],
  ['TC-R3-2', 12, 12, 2, 'WARN'],
  ['TC-R3-3', 12, 12, 3, 'OK'],
  ['TC-R3-4', 12, 12, 4, 'OK'],
  ['TC-R4-1', 0, 0, 0, 'INVALID'],
  ['TC-R4-2', 1, 0, 0, 'ALERT'],
  ['TC-R4-3', 1, 1, 0, 'ALERT'],
  ['TC-R4-4', 20, 18, 6, 'OK'],
  ['TC-R4-5', 20, 19, 6, 'OK'],
  ['TC-R4-6', 20, 20, 6, 'INVALID'],
  ['TC-PRI-1', 0, 0, 0, 'INVALID'],
  ['TC-PRI-2', 30, 15, 1, 'INVALID'],
  ['TC-PRI-3', 3, 3, 3, 'ALERT'],
  ['TC-MOCK-1', 8, 8, 8, 'OK'],
  ['TC-MOCK-2', 9, 7, 5, 'OK'],
];

/** TEST-DATA §2 G6 · [TC, P, n, null = รับ | Retry-After ที่คาด] */
const G6_ROWS: Array<[string, number, number, number | null]> = [
  ['TC-G6-1', 199, 1, null], // P + n = 200 → รับ
  ['TC-G6-2', 200, 1, 60], // P + n = 201 → 429 Retry-After 60
  ['TC-G6-3', 198, 1, null], // P + n = 199 → รับ
  ['TC-G6-4', 200, 9, 120], // P + n = 209 → 429 Retry-After 120
  ['TC-G6-5', 194, 6, null], // 6 × 30 + 20 = 200 → รับ (ชุดสุดท้าย 20)
  ['TC-G6-6', 180, 20, null],
  ['TC-G6-7', 200, 2, 60], // 202 → 429 (BUG-3 ยังถูกจุดนี้)
  ['TC-G6-8', 200, 30, 240], // 230 → ⌈30/8⌉ = 4 → 240
];

/** TEST-DATA §2 G9 · G10 · [TC, ok, warn, alert, data-ok-rate, data-alert] */
const RATE_ROWS: Array<[string, number, number, number, string, 'red' | 'none']> = [
  ['TC-G9-1', 2, 1, 0, '66.7', 'none'],
  ['TC-G9-2', 1, 7, 0, '12.5', 'red'],
  ['TC-G9-3', 3, 13, 0, '18.8', 'red'],
  ['TC-G9-4', 0, 0, 0, 'NA', 'none'], // มีเฉพาะ INVALID · ERROR
  ['TC-G9-5', 3, 0, 0, '100.0', 'none'], // หลังแก้ผล WARN → OK
  ['TC-G10-1', 599, 401, 0, '59.9', 'red'],
  ['TC-G10-2', 3, 2, 0, '60.0', 'none'],
  ['TC-G10-3', 601, 399, 0, '60.1', 'none'],
  ['TC-G10-4', 2, 2, 0, '50.0', 'red'],
  ['TC-G10-5', 5, 3, 0, '62.5', 'none'],
  ['TC-G9-6', 1, 0, 2, '33.3', 'red'], // ALERT อยู่ในตัวหาร
];

/** ค่าขอบที่ BUGS-SECRET.md ระบุว่าผิดเมื่อ BUG_MODE=1 */
const BUG_POINTS = ['TC-R1-5', 'TC-R4-5', 'TC-G6-2'];

function g6Expect(r: Rules, p: number, n: number): number | null {
  const g = r.g6Check(p, n);
  return g.ok ? null : g.retryAfter;
}

/** คืนรายชื่อ TC ที่ผลของชุดกติกา r ไม่ตรงตารางของโจทย์ */
function mismatches(r: Rules): string[] {
  const out: string[] = [];
  for (const [tc, a, f, s, want] of STATUS_ROWS) if (r.status(a, f, s) !== want) out.push(tc);
  for (const [tc, p, n, want] of G6_ROWS) if (g6Expect(r, p, n) !== want) out.push(tc);
  return out;
}

// ───────────── spec: export ที่ระบบใช้จริง (ตาม BUG_MODE ของ process) ─────────────

describe(`spec · R1–R4 + G7 (BUG_MODE=${R.BUG})`, () => {
  for (const [tc, a, f, s, want] of STATUS_ROWS) {
    test(`${tc} a${a}_f${f}_s${s} (T ${a + f + s}) → ${want}`, () => {
      assert.equal(R.status(a, f, s), want);
      assert.equal(R.statusOf({ cola: a, fanta: f, sprite: s }), want);
    });
  }
});

describe(`spec · G6 (BUG_MODE=${R.BUG})`, () => {
  for (const [tc, p, n, want] of G6_ROWS) {
    test(`${tc} P ${p} + n ${n} = ${p + n} → ${want === null ? 'รับ' : `429 Retry-After ${want}`}`, () => {
      const g = R.g6Check(p, n);
      if (want === null) assert.deepEqual(g, { ok: true });
      else assert.deepEqual(g, { ok: false, retryAfter: want });
    });
  }
  test('retryAfter() ตามสูตร max(60, ⌈(P+n−200)/8⌉×60)', () => {
    assert.equal(R.retryAfter(200, 1), 60);
    assert.equal(R.retryAfter(200, 8), 60);
    assert.equal(R.retryAfter(200, 9), 120);
    assert.equal(R.retryAfter(200, 16), 120);
    assert.equal(R.retryAfter(200, 17), 180);
    assert.equal(R.retryAfter(0, 0), 60);
  });
});

describe('spec · G1 G2 G3 G8', () => {
  test('G1 · 0 ปฏิเสธ · 1 2 29 30 รับ · 31 ปฏิเสธ', () => {
    assert.equal(R.G1_MAX_FILES, 30);
    assert.deepEqual([0, 1, 2, 29, 30, 31].map(R.g1Ok), [false, true, true, true, true, false]);
  });
  test('G2 · 5,242,879 / 5,242,880 รับ · 5,242,881 ปฏิเสธ · magic bytes JPG/PNG', () => {
    const jpg = [0xff, 0xd8, 0xff, 0xe0];
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a];
    const txt = Array.from(new TextEncoder().encode('notes'));
    assert.equal(R.G2_MAX_BYTES, 5_242_880);
    assert.equal(R.g2Ok(5_242_879, jpg), true);
    assert.equal(R.g2Ok(5_242_880, jpg), true);
    assert.equal(R.g2Ok(5_242_881, jpg), false);
    assert.equal(R.g2Ok(1000, png), true);
    assert.equal(R.g2Ok(5, txt), false);
    assert.equal(R.g2Ok(2, [0xff, 0xd8]), false);
    assert.equal(R.imageKind(jpg), 'jpg');
    assert.equal(R.imageKind(new Uint8Array(png)), 'png');
  });
  test('G3 · ด่วน 4 5 รับ · 6 ปฏิเสธ · ปกติไม่จำกัดด้วย G3', () => {
    assert.deepEqual([4, 5, 6].map((n) => R.g3Ok(true, n)), [true, true, false]);
    assert.equal(R.g3Ok(false, 30), true);
  });
  test('G8 · 9 ปฏิเสธ · 10 11 รับ · ตัดช่องว่างหัวท้ายก่อนนับ', () => {
    assert.equal(R.charCount('ขวดนับผิด'), 9);
    assert.equal(R.g8ReasonOk('ขวดนับผิด'), false);
    assert.equal(R.g8ReasonOk('ขวดนับผิด1'), true);
    assert.equal(R.g8ReasonOk('ขวดนับผิด12'), true);
    assert.equal(R.g8ReasonOk('  ขวดนับผิด  '), false);
    assert.equal(R.g8ReasonOk(undefined), false);
  });
  test('G4 · G5 ค่าคงที่', () => {
    assert.equal(R.G4_URGENT_STREAK_MAX, 4);
    assert.equal(R.G5_MAX_ATTEMPTS, 3);
    assert.equal(R.G5_TIMEOUT_MS, 60_000);
  });
});

describe('spec · G9 G10', () => {
  for (const [tc, ok, warn, alert, text, red] of RATE_ROWS) {
    test(`${tc} OK ${ok} · WARN ${warn} · ALERT ${alert} → ${text} · ${red}`, () => {
      const r = R.okRate(ok, warn, alert);
      assert.equal(r.text, text);
      assert.equal(R.alertAttr(r), red);
      assert.equal(R.isRed(r.x10), red === 'red');
    });
  }
  test('G10 · เกณฑ์ 60.0 (x10 599 แดง · 600 601 ไม่แดง · NA ไม่แดง)', () => {
    assert.equal(R.isRed(599), true);
    assert.equal(R.isRed(600), false);
    assert.equal(R.isRed(601), false);
    assert.equal(R.isRed(null), false);
  });
});

describe('spec · answerFromRaw (FR-06)', () => {
  const box = (cls: string, conf: number) => ({ cls, conf, xyxy: [0, 0, 1, 1] });
  test('นับ conf ≥ conf_threshold · coca-cola → cola', () => {
    const raw = {
      boxes: [box('coca-cola', 0.9), box('coca-cola', 0.5), box('coca-cola', 0.49), box('fanta', 0.7), box('sprite', 0.1)],
      conf_threshold: 0.5,
      imgsz: 1280,
      server: 'mock-ai-0',
    };
    assert.deepEqual(R.answerFromRaw(raw), { cola: 2, fanta: 1, sprite: 0 });
    assert.deepEqual(R.answerFromRaw(JSON.stringify(raw)), { cola: 2, fanta: 1, sprite: 0 });
    assert.deepEqual(R.answerFromRaw(raw, 0.1), { cola: 3, fanta: 1, sprite: 1 });
  });
  test('ผลจาก mock a9_f7_s5 → OK', () => {
    const boxes = [
      ...Array.from({ length: 9 }, () => box('coca-cola', 0.9)),
      ...Array.from({ length: 7 }, () => box('fanta', 0.9)),
      ...Array.from({ length: 5 }, () => box('sprite', 0.9)),
    ];
    const r = R.evaluateRaw({ boxes, conf_threshold: 0.5 });
    assert.deepEqual(r.answer, { cola: 9, fanta: 7, sprite: 5 });
    assert.equal(r.status, 'OK');
  });
  test('boxes ว่าง → a0_f0_s0 → INVALID', () => {
    assert.equal(R.evaluateRaw({ boxes: [], conf_threshold: 0.5 }).status, 'INVALID');
  });
  test('raw ไม่มี boxes / แปลงไม่ได้ → RawParseError (ล้มเหลวตาม G5)', () => {
    assert.throws(() => R.answerFromRaw({ conf_threshold: 0.5 }), R.RawParseError);
    assert.throws(() => R.answerFromRaw('not json'), R.RawParseError);
    assert.throws(() => R.answerFromRaw(null), R.RawParseError);
    assert.throws(() => R.answerFromRaw({ boxes: [{ cls: 'fanta' }], conf_threshold: 0.5 }), R.RawParseError);
  });
});

describe('spec · G7', () => {
  test('INVALID > ALERT > WARN > OK', () => {
    assert.equal(R.worstStatus('OK', 'WARN'), 'WARN');
    assert.equal(R.worstStatus('ALERT', 'INVALID'), 'INVALID');
    assert.equal(R.worstStatus('WARN', 'ALERT', 'OK'), 'ALERT');
    assert.equal(R.worstStatus(), 'OK');
  });
});

// ───────────── bug-mode: ทั้งสองโหมดในรอบเดียว (ผ่านเสมอ) ─────────────

describe('bug-mode · makeRules()', () => {
  test('parseBugMode: เฉพาะ "1" (ตัดช่องว่าง) = 1', () => {
    assert.equal(R.parseBugMode('1'), 1);
    assert.equal(R.parseBugMode(' 1\n'), 1);
    assert.equal(R.parseBugMode('0'), 0);
    assert.equal(R.parseBugMode('true'), 0);
    assert.equal(R.parseBugMode(undefined), 0);
  });
  test('BUG_MODE=0 ตรงทุกค่าขอบของโจทย์', () => {
    assert.deepEqual(mismatches(R.makeRules(0)), []);
  });
  test('BUG_MODE=1 ผิดตรง 3 จุดตาม BUGS-SECRET (TC-R1-5 · TC-R4-5 · TC-G6-2)', () => {
    const r = R.makeRules(1);
    assert.deepEqual(mismatches(r), BUG_POINTS);
    assert.equal(r.status(8, 6, 6), 'WARN'); // BUG-1: T 20 → WARN
    assert.equal(r.status(20, 19, 6), 'INVALID'); // BUG-2: T 45 → INVALID
    assert.deepEqual(r.g6Check(200, 1), { ok: true }); // BUG-3: 201 → รับ
    assert.deepEqual(r.g6Check(200, 2), { ok: false, retryAfter: 60 });
  });
  test('export ที่ผูกกับ env ตรงกับ makeRules(BUG)', () => {
    const r = R.makeRules(R.BUG);
    assert.equal(R.R1_OK_MIN, r.R1_OK_MIN);
    assert.equal(R.R4_T_MAX, r.R4_T_MAX);
    assert.equal(R.G6_CAP, r.G6_CAP);
    assert.ok(R.BUG === 0 || R.BUG === 1); // อ่าน BUG_MODE ผ่าน rules.ts เท่านั้น
  });
});
