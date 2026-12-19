/**
 * Playwright ของทุก Test Case ใน TEST-PLAN.md (รายการอยู่ใน cases.json)
 *   bash test/run.sh        เว็บปกติ (BUG_MODE=0)   → TEST-REPORT.md + evidence/gif/TC-*.gif
 *   bash test/run.sh bug    เว็บที่มีบั๊ก (BUG_MODE=1) → test/evidence/bughunt/
 */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  A, APP, CASES, PASSWORD, RESULTS, T, api, as, bkk, bulk, checkAllCovered, compose, count, data, many, override, pause, raw, report, reset,
  results, row, s, say, settle, sql, submit, tc, up, type Up,
} from './helpers';

const like = (re: RegExp) => CASES.filter((c) => re.test(c.id));

// ---------------------------------------------------------------- R1–R4 · G7 · mock
for (const c of CASES.filter((x) => x.file))
  tc(c.id, async () => {
    await as('staff1');
    expect((await submit([up(...(c.file === 'a6_f5_s0.jpg' ? [T.normal, c.file] : [c.file]) as [string, string?])])).status).toBe(201);
    await settle(1);
    const r = (await results()).find((x) => x.item === c.file)!;
    say(`${r.item} → ${r.status}`);
    expect([r.status, r.originalStatus]).toEqual([c.status, c.status]);
  });

// ---------------------------------------------------------------- สรุปชุด (แทร็ก B)
async function batchCard() {
  await expect(s.page.getByTestId('batch-summary')).toHaveAttribute('data-done', 'true', { timeout: 60_000 });
  const n = Object.fromEntries((await data('batch-status-count')).map((x) => [x.status, x.count]));
  return { n, top: await data('batch-top-row') };
}
tc('TC-SUM-1', async () => {
  await as('staff1');
  await submit(['p10', 'p45', 'p72', 'p90'].map((x) => up(`${x}.png`)));
  const { n, top } = await batchCard();
  say(`OK ${n.OK} · WARN ${n.WARN} · ALERT ${n.ALERT} · ${top.map((x) => x.item).join(' → ')}`);
  expect([n.OK, n.WARN, n.ALERT, n.INVALID, n.ERROR]).toEqual(['1', '1', '2', '0', '0']);
  expect(top.map((x) => x.item)).toEqual(['p90.png', 'p72.png', 'p45.png']);
  for (const p of [90, 72, 45]) await expect(s.page.getByTestId('batch-summary')).toContainText(`สรุปจำลอง p${p}`);
});
tc('TC-SUM-2', async () => {
  await as('staff1');
  await submit(['p72_a', 'p72_b', 'p10'].map((x) => up(`${x}.png`)));
  const { top } = await batchCard();
  say(top.map((x) => `${x.item} (seq ${x.seq})`).join(' → '));
  expect(top.map((x) => x.pPct)).toEqual(['72', '72', '10']);
  expect(Number(top[0].seq)).toBeLessThan(Number(top[1].seq));
});
tc('TC-SUM-3', async () => {
  await as('staff1');
  await submit([up('p10_poison.png')]);
  const { n, top } = await batchCard();
  say(`ERROR ${n.ERROR} · 3 อันดับมี ${top.length} รายการ`);
  expect([n.ERROR, top.length]).toEqual(['1', 0]);
  await expect(s.page.getByTestId('batch-top-empty')).toBeVisible();
});
tc('TC-SUM-4', async () => {
  await as('staff1');
  await submit([up(T.normal)]);
  const url = new URL(s.page.url()).pathname;
  await as('staff2');
  const other = (await s.page.goto(url))!.status();
  await expect(s.page.getByTestId('batch-summary')).toHaveCount(0);
  const junk = (await s.page.goto('/batches/zzz'))!.status();
  say(`ชุดของ staff1 → ${other} · รหัสมั่ว → ${junk}`);
  expect([other, junk]).toEqual([404, 404]);
});

// ---------------------------------------------------------------- ล็อกอิน · health
tc('TC-AUTH-1', async () => {
  for (const [u, home] of [['staff1', '/submit'], ['staff2', '/submit'], ['reviewer1', '/results'], ['admin1', '/telemetry']]) {
    await as(u);
    const p = new URL(s.page.url()).pathname;
    say(`${u} → ${p}`);
    expect(p).toBe(home);
    await s.page.waitForTimeout(500);
  }
});
async function badLogin(u: string, p: string) {
  await s.page.goto('/login');
  await s.page.getByTestId('login-username').fill(u);
  await s.page.getByTestId('login-password').fill(p);
  await s.page.getByTestId('login-submit').click();
  await expect(s.page.getByTestId('login-error')).toBeVisible();
  await s.page.waitForTimeout(600);
  expect(new URL(s.page.url()).pathname).toBe('/login');
}
tc('TC-AUTH-2', async () => {
  await badLogin('staff1', 'wrong-password');
  await s.page.goto('/submit');
  await expect(s.page).toHaveURL(/\/login/);
  say('login-error · เปิด /submit → /login');
});
tc('TC-AUTH-3', async () => {
  await badLogin('', '');
  await badLogin('STAFF1', PASSWORD);
  say('login-error ทั้งสองครั้ง');
});
tc('TC-AUTH-4', async () => {
  await as('staff1');
  await submit([up(T.normal)]);
  await settle(1);
  await s.page.goto('/results');
  await expect(s.page.getByTestId('result-row')).toHaveCount(1);
  await s.page.getByTestId('logout').click();
  await s.page.waitForURL(/\/login/);
  await s.page.goBack();
  await s.page.waitForTimeout(1500);
  const n = await s.page.getByTestId('result-row').count();
  say(`อยู่ที่ ${new URL(s.page.url()).pathname} · เห็น ${n} แถว`);
  expect(n).toBe(0);
  await expect(s.page).toHaveURL(/\/login/);
});
tc('TC-HEALTH-1', async () => {
  const h = await s.anon.get('/api/health');
  expect(await h.json()).toMatchObject({ status: 'ok' });
  for (const [u, urls] of [['staff1', ['/submit', '/results']], ['reviewer1', ['/results', '/report']], ['admin1', ['/telemetry']]] as const) {
    await as(u);
    for (const url of urls) {
      await s.page.goto(url);
      const stamp = s.page.getByTestId('build-stamp');
      await expect(stamp).toHaveCount(1);
      await expect(stamp).toContainText(T.tag);
      await expect(stamp).toContainText(/mock/i);
      await s.page.waitForTimeout(400);
    }
  }
  say(`health ${h.status()} · build-stamp ครบ 5 หน้า`);
});

// ---------------------------------------------------------------- G1 · G2 · G3
for (const c of like(/^TC-G1-/))
  tc(c.id, async () => {
    await as('staff1');
    const t0 = Date.now();
    const o = await submit(many(T.normal, c.n, 'g'));
    if (c.accept) await settle(c.n, 60_000);
    if (c.n === 0) {
      // ไม่เชื่อแค่การตรวจในหน้าเว็บ: ส่งชุดว่างตรงที่ API ด้วย
      const r = await (await api('staff1')).post('/api/batches', { multipart: { urgent: 'false' } });
      say(`API ชุดว่าง → ${r.status()}`);
      expect(r.status()).toBe(400);
    }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const n = await count();
    say(`HTTP ${o.status} · ${n} แถว${c.accept ? ` · ครบใน ${secs} วินาที` : ''}`);
    expect([o.status, n]).toEqual(c.accept ? [201, c.n] : [400, 0]);
    if (c.accept) await results();
  });
for (const c of CASES.filter((x) => x.size))
  tc(c.id, async () => {
    await as('staff1');
    const f = up(`${T.size}${c.size}${T.ext}`);
    const o = await submit(c.accept ? [f] : [f, ...many(T.normal, 2, 'g')]);
    const n = await count();
    say(`${f.buffer.length.toLocaleString('en-US')} ไบต์ → HTTP ${o.status} · ${n} แถว`);
    expect([o.status, n]).toEqual(c.accept ? [201, 1] : [400, 0]);
    if (c.accept) {
      await settle(1);
      await results();
    }
  });
async function rejected(files: Up[]) {
  const o = await submit(files);
  say(`${files[0].name} → HTTP ${o.status}`);
  expect(o.status).toBe(400);
  expect(await count()).toBe(0);
  await s.page.waitForTimeout(700);
}
tc('TC-G2-4', async () => {
  await as('staff1');
  await rejected([up('notes.txt'), up(T.normal)]);
});
tc('TC-G2-5', async () => {
  await as('staff1');
  expect((await submit([up(T.other)])).status).toBe(201);
  await settle(1);
  const [r] = await results();
  say(`${r.item} → ${r.status}`);
  expect(r.status).toBe('OK');
});
tc('TC-G2-6', async () => {
  await as('staff1');
  await rejected([raw(`fake${T.ext}`, Buffer.from('not an image'))]);
  await rejected([raw(`zero${T.ext}`, Buffer.alloc(0))]);
});
for (const c of like(/^TC-G3-/))
  tc(c.id, async () => {
    await as('staff1');
    const o = await submit(many(T.normal, c.n, 'u'), true);
    const n = await count();
    say(`HTTP ${o.status} · ${n} แถว`);
    expect([o.status, n]).toEqual(c.accept ? [201, c.n] : [400, 0]);
    if (!c.accept) return;
    await settle(c.n);
    expect((await results()).map((r) => r.urgent)).toEqual(Array(c.n).fill('true'));
  });

// ---------------------------------------------------------------- G4 · G5
const bySeq = (r: Record<string, string>[]) => [...r].sort((a, b) => Number(a.seq) - Number(b.seq));
tc('TC-G4-1', async () => {
  await as('staff1');
  await pause(true);
  const n = many(T.normal, 10, 'n');
  const u = [many(T.normal, 5, 'u1'), many(T.normal, 5, 'u2')];
  await submit(n);
  for (const x of u) await submit(x, true);
  await pause(false);
  await settle(20);
  const r = bySeq(await results());
  const pattern = r.map((x) => (x.urgent === 'true' ? 'ด' : 'ป')).join('');
  say(`ลำดับ ${pattern}`);
  expect(pattern).toBe('ดดดดปดดดดปดดปปปปปปปป');
  expect(r.filter((x) => x.urgent !== 'true').map((x) => x.item)).toEqual(n.map((f) => f.name));
  expect(r.filter((x) => x.urgent === 'true').map((x) => x.item)).toEqual(u.flat().map((f) => f.name));
});
tc('TC-G4-2', async () => {
  await as('staff1');
  await pause(true);
  for (const g of ['u1', 'u2']) await submit(many(T.normal, 5, g), true);
  await pause(false);
  await settle(10);
  const r = bySeq(await results());
  say(`ด่วนติดกัน ${r.filter((x) => x.urgent === 'true').length} รายการ seq ${r[0].seq}–${r[9].seq}`);
  expect(r.map((x) => `${x.urgent}${x.seq}`)).toEqual(Array.from({ length: 10 }, (_, i) => `true${i + 1}`));
});
tc('TC-G4-3', async () => {
  await as('staff1');
  await pause(true);
  await submit(many(T.normal, 2, 'n'));
  await submit(many(T.normal, 4, 'u'), true);
  await pause(false);
  await settle(6);
  const pattern = bySeq(await results()).map((x) => (x.urgent === 'true' ? 'ด' : 'ป')).join('');
  say(`ลำดับ ${pattern}`);
  expect(pattern).toBe('ดดดดปป');
});
async function attempt(name: string, status: string, n: string) {
  await as('staff1');
  expect((await submit([up(T.normal, name)])).status).toBe(201);
  await settle(1);
  await s.page.waitForTimeout(2000); // ต้องไม่มีครั้งถัดไป
  const [r] = await results();
  say(`${r.status} · ส่ง ${r.attempts} ครั้ง`);
  expect([r.status, r.attempts]).toEqual([status, n]);
  return r;
}
tc('TC-G5-1', async () => void (await attempt(`${T.stem}_fail2${T.ext}`, 'OK', '3')));
tc('TC-G5-2', async () => void (await attempt(`${T.stem}_poison${T.ext}`, 'ERROR', '3')));
tc('TC-G5-3', async () => {
  const r = await attempt(T.normal, 'OK', '1');
  expect(T.ports).toContain(r.upstream.split(':').pop());
  expect(r.requestId).toMatch(/^[0-9a-f]{32}$/);
});
tc('TC-G5-4', async () => {
  // นาฬิกาผนังของ Docker Desktop ถูกปรับไปมาได้ ±1 วินาที จึงจับเวลาด้วย /proc/uptime ที่เดินหน้าอย่างเดียว (นาฬิกาชุดเดียวกับ timer ของเว็บ)
  // คืน [ครั้งที่, uptime ตอนเริ่มครั้งนั้น, uptime ตอนนี้]
  const picked = () => sql("SELECT attempts || ' ' || (up - extract(epoch FROM clock_timestamp() - picked_at)) || ' ' || up FROM items, (SELECT split_part(pg_read_file('/proc/uptime', 0, 64), ' ', 1)::numeric AS up) u").split(' ').map(Number);
  await as('staff1');
  compose('pause', 'mock-ai-0', 'mock-ai-1');
  let wait = 0;
  try {
    await submit([up(T.normal)]);
    await expect.poll(() => picked()[0], { timeout: 10_000 }).toBe(1);
    const t1 = picked()[1];
    const age = () => picked()[2] - t1;
    await as('reviewer1', '/results');
    await expect.poll(age, { timeout: 80_000, intervals: [200] }).toBeGreaterThanOrEqual(58.5);
    const [r] = await data('result-row');
    say(`วินาทีที่ 59: ${r.status} ครั้งที่ ${r.attempts}`);
    expect([r.status, r.attempts]).toEqual(['PROCESSING', '1']);
    await expect.poll(() => picked()[0], { timeout: 15_000, intervals: [300] }).toBe(2);
    wait = picked()[1] - t1;
    say(`ครั้งที่ 2 เริ่มวินาทีที่ ${wait.toFixed(1)}`);
  } finally {
    compose('unpause', 'mock-ai-0', 'mock-ai-1');
  }
  expect(wait).toBeGreaterThanOrEqual(59); // เผื่อ 1 วินาทีให้นาฬิกาของ Docker Desktop ที่ถูกปรับระหว่างวัด
  expect(wait).toBeLessThanOrEqual(65);
  await settle(1, 120_000);
  await s.page.waitForTimeout(2500);
  const [r] = await data('result-row');
  say(`หลังเปิด: ${r.status} ครั้งที่ ${r.attempts}`);
  expect(r.status).toBe('OK');
}, 300_000);

// ---------------------------------------------------------------- G6
async function fillQueue(p: number) {
  await pause(true);
  const c = await api('staff1');
  for (let left = p, g = 1; left > 0; left -= 30, g++) await bulk(c, many(T.normal, Math.min(30, left), `q${g}_`));
  expect(await count()).toBe(p);
}
for (const c of CASES.filter((x) => x.p))
  tc(c.id, async () => {
    await fillQueue(c.p);
    await as('staff1');
    const o = await submit(many(T.normal, c.n, 'x'));
    const n = await count();
    say(`คิว ${c.p} + ${c.n} → HTTP ${o.status}${o.retry ? ` Retry-After ${o.retry}` : ''} · ${n} แถว`);
    expect([o.status, o.retry, n]).toEqual(c.retry ? [429, String(c.retry), c.p] : [201, null, c.p + c.n]);
  });
tc('TC-G6-5', async () => {
  await fillQueue(200);
  await as('staff1');
  const o = await submit(many(T.normal, 5, 'u'), true);
  await as('admin1', '/telemetry');
  const p = (await s.page.getByTestId('telemetry-pending').innerText()).replace(/\D/g, '');
  say(`ด่วน 5 → HTTP ${o.status} · telemetry-pending ${p}`);
  expect([o.status, p]).toEqual([201, '200']);
});

// ---------------------------------------------------------------- G8
async function oneWarn() {
  await as('staff1');
  await submit([up(T.warn)]);
  const [it] = await settle(1);
  await as('reviewer1', '/results');
  return it;
}
for (const c of CASES.filter((x) => x.reason))
  tc(c.id, async () => {
    await oneWarn();
    const http = await override(T.warn, 'OK', c.reason);
    if (c.accept) await expect(s.page.getByTestId('override-modal')).toHaveCount(0);
    else await expect(s.page.getByTestId('override-error')).toBeVisible();
    const [r] = await data('result-row');
    say(`HTTP ${http} · สถานะ ${r.status} · สถานะเดิม ${r.originalStatus}`);
    expect([http, r.status, r.originalStatus]).toEqual(c.accept ? [200, 'OK', 'WARN'] : [400, 'WARN', 'WARN']);
  });
tc('TC-G8-5', async () => {
  const it = await oneWarn();
  await as('staff1', '/results');
  await expect(s.page.getByTestId('result-row')).toHaveCount(1);
  await expect(s.page.getByTestId('override-open')).toHaveCount(0);
  for (const u of ['staff1', 'admin1']) {
    const r = await (await api(u)).post(`/api/items/${it.id}/override`, { data: { status: 'OK', reason: `${T.reason}12345` } });
    say(`${u} API → ${r.status()}`);
    expect(r.status()).toBe(403);
  }
  expect((await results())[0].status).toBe('WARN');
});
tc('TC-G8-6', async () => {
  await oneWarn();
  for (const how of ['cancel', 'esc']) {
    await row(T.warn).getByTestId('override-open').click();
    await s.page.getByTestId('override-status').selectOption('OK');
    await s.page.getByTestId('override-reason').fill(`${T.reason}12345`);
    await s.page.waitForTimeout(500);
    if (how === 'esc') await s.page.keyboard.press('Escape');
    else await s.page.getByTestId('override-cancel').click();
    await expect(s.page.getByTestId('override-modal')).toHaveCount(0);
  }
  await s.page.reload();
  const [r] = await data('result-row');
  await row(T.warn).getByTestId('override-open').click();
  await expect(s.page.getByTestId('override-history')).toContainText('ยังไม่เคยแก้ผล');
  say(`สถานะ ${r.status} · ไม่มีประวัติ`);
  expect(r.status).toBe('WARN');
});
tc('TC-G8-7', async () => {
  await oneWarn();
  expect(await override(T.warn, 'OK', `${T.reason} ครั้งแรก`)).toBe(200);
  await expect(row(T.warn)).toHaveAttribute('data-status', 'OK');
  expect(await override(T.warn, 'ALERT', `${T.reason} ครั้งที่สอง`)).toBe(200);
  await expect(row(T.warn)).toHaveAttribute('data-status', 'ALERT');
  await expect(row(T.warn)).toHaveAttribute('data-original-status', 'WARN');
  await row(T.warn).getByTestId('override-open').click();
  await expect(s.page.getByTestId('override-history-row')).toHaveCount(2);
  const h = (await data('override-history-row')).map((x) => `${x.old}→${x.new}`).sort();
  say(`ประวัติ ${h.join(' · ')} · สถานะเดิม WARN`);
  expect(h).toEqual(['OK→ALERT', 'WARN→OK']);
  await expect(s.page.getByTestId('override-history-row').first()).toContainText('reviewer1');
});
tc('TC-G8-8', async () => {
  await oneWarn();
  expect(await override(T.warn, 'OK', '<img src=x onerror="window.__xss=1"> ทดสอบ')).toBe(200);
  await expect(s.page.getByTestId('override-modal')).toHaveCount(0);
  await row(T.warn).getByTestId('override-open').click();
  await expect(s.page.getByTestId('override-history')).toContainText('<img src=x');
  await expect(s.page.getByTestId('override-history').locator('img')).toHaveCount(0);
  const ran = await s.page.evaluate(() => (window as any).__xss ?? null);
  say(`เห็นเป็นข้อความ · สคริปต์${ran ? '' : 'ไม่'}ทำงาน`);
  expect(ran).toBeNull();
});

// ---------------------------------------------------------------- G9 · G10 · G11
for (const c of CASES.filter((x) => x.rate))
  tc(c.id, async () => {
    await as('staff1');
    const extra = c.id === 'TC-G9-1' ? [up(T.invalid)] : [];
    const f = [...many(T.normal, c.ok, 'o'), ...many(T.warn, c.warn, 'w'), ...extra];
    expect((await submit(f)).status).toBe(201);
    await settle(f.length);
    await as('reviewer1');
    const r = (await report()).U1;
    say(`OK ${r.nOk} · WARN ${r.nWarn} · INVALID ${r.nInvalid} → ${r.okRate}`);
    expect([r.nOk, r.nWarn, r.nInvalid, r.okRate]).toEqual([String(c.ok), String(c.warn), String(extra.length), c.rate]);
  });
tc('TC-G9-4', async () => {
  await as('staff2');
  await submit([up(T.invalid), up(T.normal, `${T.stem}_poison${T.ext}`)]);
  await settle(2);
  await as('reviewer1');
  const r = (await report()).U2;
  say(`U2 อัตรา ${r.okRate} · total ${r.total}`);
  expect([r.okRate, r.total, r.nInvalid, r.nError]).toEqual(['NA', '2', '1', '1']);
});
tc('TC-G9-5', async () => {
  await as('staff1');
  await submit([...many(T.normal, 2, 'o'), up(T.warn)]);
  await settle(3);
  await as('reviewer1');
  const before = (await report()).U1.okRate;
  await s.page.waitForTimeout(700);
  await s.page.goto('/results');
  expect(await override(T.warn, 'OK', `${T.reason}12`)).toBe(200);
  const after = (await report()).U1.okRate;
  say(`${before} → ${after}`);
  expect([before, after]).toEqual(['66.7', '100.0']);
});
tc('TC-G9-6', async () => {
  await as('staff1');
  await submit([up(T.normal), up(T.warn)]);
  await settle(2);
  const [d1, d2] = [bkk(-2), bkk(-1)];
  sql(`UPDATE items SET received_at = '${d1} 23:59:59+07' WHERE filename = '${T.normal}';
       UPDATE items SET received_at = '${d2} 00:00:00+07' WHERE filename = '${T.warn}';`);
  await as('reviewer1');
  const a = (await report(d1)).U1;
  await s.page.waitForTimeout(800);
  const b = (await report(d2)).U1;
  say(`${d1}: OK ${a.nOk} WARN ${a.nWarn} · ${d2}: OK ${b.nOk} WARN ${b.nWarn}`);
  expect([a.nOk, a.nWarn, b.nOk, b.nWarn]).toEqual(['1', '0', '0', '1']);
});
tc('TC-G9-7', async () => {
  await as('reviewer1');
  await s.page.goto('/report?date=abc');
  await expect(s.page.getByTestId('report-date')).toHaveValue(bkk());
  await s.page.waitForTimeout(700);
  await s.page.getByTestId('report-date').fill(bkk(1));
  await expect(s.page).toHaveURL(new RegExp(bkk(1)));
  await expect(s.page.getByTestId('report-row')).toHaveCount(2);
  const r = await data('report-row');
  say(`date=abc → วันนี้ · พรุ่งนี้ ${r.map((x) => `${x.unit} ${x.okRate}`).join(' ')}`);
  expect(r.map((x) => [x.okRate, x.total])).toEqual([['NA', '0'], ['NA', '0']]);
});
for (const c of CASES.filter((x) => x.alert))
  tc(c.id, async () => {
    await as('staff1');
    await submit([up(T.normal)]); // OK 1 รายการจริง แล้วเติมอีก 999 แถว
    await settle(1);
    sql(`INSERT INTO items (batch_id, pos, filename, image, unit, received_at, state, seq, attempts, model_status, status)
         SELECT b.id, g + 100, 'seed_' || g || '${T.ext}', ''::bytea, 'U1', now(), 'DONE', g + 100, 1, x.s, x.s
         FROM batches b, generate_series(1, 999) g, LATERAL (SELECT CASE WHEN g < ${c.ok} THEN 'OK' ELSE 'WARN' END AS s) x;`);
    await as('reviewer1');
    const r = (await report()).U1;
    say(`OK ${r.nOk} · WARN ${r.nWarn} → ${r.okRate} · data-alert ${r.alert}`);
    expect([r.nOk, r.nWarn, r.okRate, r.alert]).toEqual([String(c.ok), String(1000 - c.ok), (c.ok / 10).toFixed(1), c.alert]);
  });
tc('TC-G11-1', async () => {
  await as('staff1');
  await submit([...many(T.normal, 2, 'o'), up(T.warn), up(T.invalid)]);
  await as('staff2');
  await submit([up(T.alert), up(T.normal, `${T.stem}_poison${T.ext}`)]);
  await settle(6);
  await as('reviewer1');
  const r = await report();
  const [d] = await Promise.all([s.page.waitForEvent('download'), s.page.getByTestId('report-export-csv').click()]);
  const csv = fs.readFileSync((await d.path())!, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  say(`${csv.length - 1} แถว · ${csv[1]}`);
  expect(csv).toEqual([
    'date,unit,total,ok,warn,alert,invalid,error,ok_rate',
    ...['U1', 'U2'].map((u) => [bkk(), u, r[u].total, r[u].nOk, r[u].nWarn, r[u].nAlert, r[u].nInvalid, r[u].nError, r[u].okRate].join(',')),
  ]);
  expect([r.U1.total, r.U2.total, r.U1.okRate, r.U2.okRate]).toEqual(['4', '2', '66.7', '0.0']);
});

// ---------------------------------------------------------------- G12
tc('TC-G12-1', async () => {
  await as('staff1');
  await submit(many(T.normal, 2, 's1'));
  await as('staff2');
  await submit(many(T.normal, 1, 's2'));
  await settle(3);
  for (const [u, want] of [['staff1', 'U1 U1'], ['staff2', 'U2'], ['reviewer1', 'U1 U1 U2']]) {
    const units = (await results(u)).map((r) => r.unit).sort().join(' ');
    say(`${u}: ${units}`);
    expect(units).toBe(want);
    await s.page.waitForTimeout(500);
  }
});
tc('TC-G12-2', async () => {
  const deny = { admin1: ['/submit', '/results', '/report'], staff1: ['/telemetry', '/report'], reviewer1: ['/telemetry', '/submit'] };
  for (const [u, urls] of Object.entries(deny))
    for (const url of urls) {
      await as(u, url);
      await expect(s.page, `${u} ${url}`).toHaveURL(/\/login/);
    }
  say('7 หน้า → /login ทั้งหมด');
});
tc('TC-G12-3', async () => {
  const list: [string | null, 'get' | 'post', string][] = [
    [null, 'get', '/api/items'], ['staff1', 'get', '/api/telemetry'], ['staff1', 'get', '/api/report'], ['reviewer1', 'get', '/api/telemetry'],
    ['admin1', 'get', '/api/items'], ['admin1', 'post', '/api/batches'], ['reviewer1', 'post', '/api/batches'],
  ];
  await s.page.goto('/login');
  for (const [u, m, url] of list) {
    const c = u ? await api(u) : s.anon;
    const r = m === 'get' ? await c.get(url) : await c.post(url, { multipart: { urgent: 'false' } });
    say(`${u ?? 'ไม่ล็อกอิน'} ${m.toUpperCase()} ${url} ${r.status()}`);
    expect(r.status(), `${u} ${url}`).toBe(403);
  }
});

// ---------------------------------------------------------------- หน้าผล · การส่ง
tc('TC-LIST-1', async () => {
  const c = await api('staff1');
  for (let g = 1; g <= 10; g++) {
    await bulk(c, many(T.normal, 30, `l${g}_`));
    if (g % 5 === 0) await settle(g * 30, 90_000); // คิวปกติต้องไม่เกิน 200 (G6)
  }
  const r = await results();
  say(`${r.length} แถว · แถวแรก ${r[0].item}`);
  expect(r).toHaveLength(300);
  expect(r[0].item).toContain('_l10_');
  expect(r[299].item).toContain('_l1_');
}, 300_000);
tc('TC-NAME-1', async () => {
  const name = `ร้าน ที่ 5${T.ext}`;
  await as('staff1');
  await submit([up(T.normal, name)]);
  await settle(1);
  const [r] = await results();
  say(`"${r.item}" → ${r.status}`);
  expect(r.item).toBe(name);
});
tc('TC-DUP-1', async () => {
  await as('staff1');
  await submit([up(T.normal)], false, true);
  await s.page.waitForTimeout(1500);
  const n = await count();
  say(`${n} แถว`);
  expect(n).toBe(1);
  await s.page.goto('/results');
});

// ---------------------------------------------------------------- telemetry · failover
const upstreams = async () => Object.fromEntries((await data('upstream-row')).map((r) => [r.upstream.split(':').pop(), r]));
tc('TC-TEL-1', async () => {
  await as('staff1');
  await submit(many(T.normal, 30, 't'));
  const its = await settle(30);
  await as('admin1', '/telemetry');
  const u = await upstreams();
  const n = T.ports.map((p) => Number(u[p]?.count));
  say(T.ports.map((p) => `:${p} ${u[p]?.state} ${u[p]?.count}`).join(' · '));
  expect(T.ports.map((p) => u[p].state)).toEqual(['up', 'up']);
  expect(Math.min(...n)).toBeGreaterThan(0);
  expect(n[0] + n[1]).toBe(30);
  const log = fs.readFileSync(path.join(APP, 'logs/nginx_access.log'), 'utf8');
  const found = its.filter((i) => log.includes(`${i.request_id}|`)).length;
  say(`พบ request id ในล็อก ${found}/30`);
  expect(found).toBe(30);
});
tc('TC-TEL-2', async () => {
  const c = await api('staff1');
  await bulk(c, many(T.normal, 3, 'a'));
  await settle(3);
  await as('admin1', '/telemetry');
  const total = async () => (await data('upstream-row')).reduce((t, r) => t + Number(r.count), 0);
  expect(await total()).toBe(3);
  await s.page.evaluate(() => void ((window as any).__keep = 1));
  await bulk(c, many(T.normal, 3, 'b'));
  await expect.poll(total, { timeout: 20_000 }).toBe(6);
  say('3 → 6 โดยไม่โหลดหน้าใหม่');
  expect(await s.page.evaluate(() => (window as any).__keep)).toBe(1);
});
tc('TC-FAIL-1', async () => {
  compose('stop', 'mock-ai-1');
  try {
    await as('staff1');
    await submit(many(T.normal, 20, 'f'));
    const err = (await settle(20, 150_000)).filter((i) => i.status === 'ERROR').length;
    await as('admin1', '/telemetry');
    await expect.poll(async () => (await upstreams())[T.ports[1]]?.state ?? 'missing', { timeout: 60_000 }).toBe('down');
    const u = await upstreams();
    say(`ERROR ${err} จาก 20 · :${T.ports[0]} ${u[T.ports[0]].state} · :${T.ports[1]} down`);
    expect([err, u[T.ports[0]].state]).toEqual([0, 'up']);
  } finally {
    compose('start', 'mock-ai-1');
    compose('restart', 'nginx'); // ให้ NGINX หาที่อยู่ของ mock-ai-1 ใหม่
  }
}, 300_000);

// ---------------------------------------------------------------- หน้าจอ · API ทดสอบ · ความปลอดภัย
tc('TC-UI-1', async () => {
  await s.page.setViewportSize({ width: 375, height: 750 });
  const fits = async (url: string) => {
    await s.page.goto(url);
    const [w, v] = await s.page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    say(`${url} กว้าง ${w}/${v}`);
    expect(w, url).toBeLessThanOrEqual(v);
    await s.page.waitForTimeout(600);
  };
  await fits('/login');
  await as('staff1');
  await submit([up(T.normal), up(T.warn)]);
  for (const url of ['/submit', '/results']) {
    await fits(url);
    const b = (await s.page.getByTestId('logout').boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(375);
  }
});
tc('TC-UI-2', async () => {
  await s.page.goto('/login');
  for (const u of ['staff1', 'reviewer1', 'admin1']) {
    await as(u);
    await s.page.waitForTimeout(700);
  }
  const icon = await s.anon.get((await s.page.locator('link[rel="icon"]').first().getAttribute('href'))!);
  say(`console error ${s.consoleErrors.length} · ไอคอนแท็บ HTTP ${icon.status()}`);
  expect(s.consoleErrors).toEqual([]);
  expect(icon.status()).toBe(200);
});
tc('TC-API-1', async () => {
  await as('staff1');
  await submit([up(T.normal)]);
  await settle(1);
  const none = (await s.anon.post('/api/test/reset', { data: {} })).status();
  const bad = (await s.anon.post('/api/test/reset', { data: {}, headers: { 'X-Test-Key': 'wrong' } })).status();
  const kept = await count();
  await reset();
  const left = await count();
  say(`ไม่มี key ${none} · key ผิด ${bad} · ยังมี ${kept} แถว · key ถูก → เหลือ ${left}`);
  expect([none, bad, kept, left]).toEqual([403, 403, 1, 0]);
  await s.page.goto('/results');
});
tc('TC-SEC-1', async () => {
  await s.page.goto('/login');
  const js = `const u='http://nginx:8080${T.api}',f=h=>fetch(u,{method:'POST',headers:h}).then(r=>r.status);(async()=>console.log(await f({}),await f({Authorization:'Bearer wrong'})))()`;
  const out = compose('exec', '-T', 'web', 'node', '-e', js).trim();
  say(`ไม่มี key และ key ผิด → ${out}`);
  expect(out).toBe('401 401');
});

tc('TC-SEC-2', async () => {
  const repo = path.resolve(APP, '../..');
  const git = (...x: string[]) => execFileSync('git', x, { cwd: repo, encoding: 'utf8', maxBuffer: 64e6 });
  const files = git('ls-files').trim().split('\n');
  const secret = /github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{24,}|-----BEGIN [A-Z ]*PRIVATE KEY/;
  const hit = files.filter((f) => /\.(png|jpg|gif|mp4|webm)$/.test(f) === false && secret.test(fs.readFileSync(path.join(repo, f), 'utf8')));
  const conf = files.filter((f) => /nginx.*\.conf/.test(f)).map((f) => fs.readFileSync(path.join(repo, f), 'utf8')).join('\n');
  const hashes = sql('SELECT password_hash FROM users').split('\n');
  await s.page.goto('/login');
  say(`ค้น ${files.length} ไฟล์ พบ ${hit.length} · รหัสผ่าน bcrypt ${hashes.filter((h) => /^\$2[aby]\$/.test(h)).length}/${hashes.length}`);
  expect(hit).toEqual([]);
  expect(conf.match(/Bearer (?!<AI_API_KEY>)[^"\s]+/g) ?? []).toEqual([]);
  expect(hashes.every((h) => /^\$2[aby]\$/.test(h))).toBe(true);
});

// ---------------------------------------------------------------- ผลจากเครื่อง GPU (รันได้หลังระยะ C)
/** แสดงไฟล์ผลบนหน้าจอ เพื่อให้ GIF เห็นค่าที่ตรวจ */
async function show(title: string, text: string) {
  await s.page.setContent(`<meta charset="utf-8"><body style="font:15px/1.6 Consolas,monospace;padding:24px"><h2>${title}</h2><pre></pre>`);
  await s.page.locator('pre').evaluate((e, t) => void (e.textContent = t), text);
}
tc('TC-GPU-1', async () => {
  const f = path.join(RESULTS, 'serving/nginx.conf');
  test.skip(!fs.existsSync(f), 'รอผลจากเครื่อง GPU');
  const conf = fs.readFileSync(f, 'utf8');
  const servers = conf.split('\n').filter((l) => /^\s*server\s+[\w.]+:\d+/.test(l));
  await show('results/serving/nginx.conf (c3)', `${servers.join('\n')}\n\n${fs.readFileSync(path.join(RESULTS, 'serving/summary.json'), 'utf8').slice(0, 1200)}`);
  say(`upstream ${servers.length} ตัว · least_conn ${conf.includes('least_conn')}`);
  const log = fs.readFileSync(path.join(RESULTS, 'serving/nginx_access.log'), 'utf8').trim().split('\n').map((l) => l.split('|'));
  const ports = new Set(log.flatMap((l) => [...l[2].matchAll(/:(\d+)/g)].map((m) => m[1])));
  say(`ล็อก ${log.length} บรรทัด ถึง ${ports.size} upstream`);
  expect(servers).toHaveLength(A ? 8 : 2);
  for (const l of servers) expect(ports).toContain(l.match(/:(\d+)/)![1]);
  expect(log.every((l) => /^[0-9a-f]{32}$/.test(l[0]))).toBe(true);
  expect(conf).toContain('least_conn');
  expect(conf.match(/Bearer (?!<AI_API_KEY>)[^"\s]+/g) ?? []).toEqual([]);
});
tc('TC-GPU-2', async () => {
  const dir = path.join(RESULTS, 'train');
  test.skip(!fs.existsSync(path.join(dir, 'train-config.json')), 'รอผลจากเครื่อง GPU');
  for (const n of ['train-log.csv', 'val-log.csv', 'model-card.json', 'split.json']) expect(fs.existsSync(path.join(dir, n)), n).toBe(true);
  const conf = fs.readFileSync(path.join(dir, 'train-config.json'), 'utf8');
  const log = fs.readFileSync(path.join(dir, 'train-log.csv'), 'utf8').trim().split('\n');
  await show('results/train', `${conf.slice(0, 1200)}\n\n${log.slice(-5).join('\n')}`);
  say(`seed ${T.seed} ${conf.includes(String(T.seed)) ? 'ตรง' : 'ไม่ตรง'} · train-log ${log.length - 1} แถว`);
  const cfg = JSON.parse(conf);
  const card = JSON.parse(fs.readFileSync(path.join(dir, 'model-card.json'), 'utf8'));
  const files: string[] = card.files.map((f: { name: string }) => f.name);
  say(`${cfg.epochs} epoch · ${Math.round(card.train_seconds / 60)} นาที · ${files.join(' ')}`);
  expect(cfg.seed).toBe(T.seed);
  expect(log.length).toBeGreaterThan(5);
  expect(card.train_seconds).toBeLessThanOrEqual(3600);
  expect(cfg.selection_rule ?? 'validation').toMatch(/val/i);
  if (A) {
    expect(cfg.epochs).toBeGreaterThanOrEqual(10);
    expect(files).toEqual(expect.arrayContaining(['best.pt', 'baseline.pt']));
  } else expect(cfg.base_model).toContain('Qwen3-VL-2B-Instruct');
});

checkAllCovered();
