/**
 * รายงานรายวัน (FR-09 · FR-10 · BR-G9 G10 G11 · DESIGN §5 · §6.4) · ใช้ทั้ง GET /api/report · /api/report.csv และหน้า /report
 *
 * - วัน = วันที่ส่ง (items.received_at) ตามเวลา Asia/Bangkok · ช่วงครึ่งเปิด [00:00:00, 24:00:00) ไทย
 *   → ส่ง 23:59:59 ไทย = วันนั้น · 00:00:00 = วันถัดไป
 * - นับสถานะปัจจุบัน (หลังแก้ผล) ของรายการที่จบแล้ว · total = OK + WARN + ALERT + INVALID + ERROR
 * - ok_rate = okRate(ok, warn, alert) ของ rules.ts (ไม่นับ INVALID ERROR · ตัวหาร 0 → "NA")
 * - alert = 'red' เมื่อ ok_rate < 60.0 (G10) · 'none' ในกรณีอื่นรวม NA
 * - 1 แถวต่อหน่วยงาน: ทุกหน่วยงานของบัญชี (U1 U2) + หน่วยงานที่มีรายการในวันนั้น · เรียงตามชื่อหน่วยงาน
 * - CSV (G11): หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ค่าเดียวกับ report-row ทุกตัว
 */
import { query } from './db';
import { alertAttr, okRate } from './rules';

export const REPORT_TZ = 'Asia/Bangkok';
export const CSV_HEADER = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate';

export type ReportRow = {
  date: string;
  unit: string;
  total: number;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  /** "66.7" · "100.0" · "NA" → data-ok-rate และคอลัมน์ ok_rate ของ CSV */
  ok_rate: string;
  /** อัตรา ×10 เป็นจำนวนเต็ม (667) · NA → null */
  ok_rate_x10: number | null;
  /** data-alert: 'red' | 'none' (G10) */
  alert_attr: 'red' | 'none';
  red: boolean;
  /** รายการของวันนั้นที่ยังไม่จบ (QUEUED/PROCESSING) · ไม่นับใน total */
  pending: number;
};

export type ReportSummary = Omit<ReportRow, 'unit'> & { units: number; red_units: number };

export type DailyReport = { date: string; tz: string; rows: ReportRow[]; summary: ReportSummary };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" ที่เป็นวันจริงในปฏิทิน → คืนค่าเดิม · อื่น ๆ → null */
export function parseReportDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2999 || mo < 1 || mo > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= last ? s : null;
}

/** วันนี้ตามเวลา Asia/Bangkok เป็น "YYYY-MM-DD" (ค่าเริ่มของ report-date) */
export function todayBangkok(now: Date = new Date()): string {
  // en-CA ให้รูปแบบ YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: REPORT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** วันก่อน/ถัดไปของ "YYYY-MM-DD" (ปุ่มวันก่อน/ถัดไปของหน้า /report) */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

type CountRow = {
  unit: string;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  pending: number;
};

function makeRow(date: string, unit: string, c: Omit<CountRow, 'unit'>): ReportRow {
  const rate = okRate(c.ok, c.warn, c.alert);
  const attr = alertAttr(rate);
  return {
    date,
    unit,
    total: c.ok + c.warn + c.alert + c.invalid + c.error,
    ok: c.ok,
    warn: c.warn,
    alert: c.alert,
    invalid: c.invalid,
    error: c.error,
    ok_rate: rate.text,
    ok_rate_x10: rate.x10,
    alert_attr: attr,
    red: attr === 'red',
    pending: c.pending,
  };
}

/** รายงานของวัน date ("YYYY-MM-DD" ที่ผ่าน parseReportDate แล้ว) · units = จำกัดหน่วยงาน (null = ทุกหน่วย) */
export async function dailyReport(date: string, units: string[] | null = null): Promise<DailyReport> {
  const counts = await query<CountRow>(
    `WITH day AS (
       SELECT ($1::date::timestamp AT TIME ZONE '${REPORT_TZ}') AS t0,
              (($1::date + 1)::timestamp AT TIME ZONE '${REPORT_TZ}') AS t1
     ),
     units AS (
       SELECT unit FROM users WHERE unit IS NOT NULL
       UNION
       SELECT i.unit FROM items i, day WHERE i.received_at >= day.t0 AND i.received_at < day.t1
     )
     SELECT u.unit,
            count(i.id) FILTER (WHERE i.state = 'DONE' AND i.status = 'OK')::int      AS ok,
            count(i.id) FILTER (WHERE i.state = 'DONE' AND i.status = 'WARN')::int    AS warn,
            count(i.id) FILTER (WHERE i.state = 'DONE' AND i.status = 'ALERT')::int   AS alert,
            count(i.id) FILTER (WHERE i.state = 'DONE' AND i.status = 'INVALID')::int AS invalid,
            count(i.id) FILTER (WHERE i.state = 'DONE' AND i.status = 'ERROR')::int   AS error,
            count(i.id) FILTER (WHERE i.state <> 'DONE')::int                         AS pending
       FROM units u
       CROSS JOIN day
       LEFT JOIN items i ON i.unit = u.unit AND i.received_at >= day.t0 AND i.received_at < day.t1
      WHERE ($2::text[] IS NULL OR u.unit = ANY($2::text[]))
      GROUP BY u.unit
      ORDER BY u.unit`,
    [date, units],
  );

  const rows = counts.map((c) => makeRow(date, c.unit, c));
  const sum = rows.reduce(
    (a, r) => ({
      ok: a.ok + r.ok,
      warn: a.warn + r.warn,
      alert: a.alert + r.alert,
      invalid: a.invalid + r.invalid,
      error: a.error + r.error,
      pending: a.pending + r.pending,
    }),
    { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0, pending: 0 },
  );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { unit: _all, ...total } = makeRow(date, 'ALL', sum);
  return {
    date,
    tz: REPORT_TZ,
    rows,
    summary: { ...total, units: rows.length, red_units: rows.filter((r) => r.red).length },
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV ตาม G11 · บรรทัดคั่นด้วย \n · ไม่มี BOM · ค่าตรงกับ report-row */
export function reportCsv(report: DailyReport): string {
  const lines = [CSV_HEADER];
  for (const r of report.rows) {
    lines.push(
      [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.ok_rate].map(csvCell).join(','),
    );
  }
  return lines.join('\n') + '\n';
}
