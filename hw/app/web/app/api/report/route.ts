/**
 * GET /api/report?date=YYYY-MM-DD (FR-09 · BR-G9 G10 · BR-G12: ผู้ตรวจทานเท่านั้น)
 *   ไม่ส่ง date → วันนี้ตามเวลา Asia/Bangkok · date ผิดรูปแบบ → 400 { error }
 *   200 { date, tz, today, prev, next, rows: ReportRow[], summary }
 *   ReportRow → report-row: unit → data-unit · ok_rate → data-ok-rate · alert_attr → data-alert
 *                           total ok warn alert invalid error → data-total data-n-ok … data-n-error
 */
import type { NextRequest } from 'next/server';
import { requireApiRole } from '@/lib/auth';
import { jsonError, jsonOk, serverError } from '@/lib/api';
import { dailyReport, parseReportDate, shiftDate, todayBangkok } from '@/lib/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, 'reviewer');
  if (auth.res) return auth.res;
  const today = todayBangkok();
  const q = req.nextUrl.searchParams.get('date');
  const date = q === null || q.trim() === '' ? today : parseReportDate(q);
  if (!date) return jsonError(400, 'วันที่ไม่ถูกต้อง ใช้รูปแบบ YYYY-MM-DD');
  try {
    const report = await dailyReport(date);
    return jsonOk({ ...report, today, prev: shiftDate(date, -1), next: shiftDate(date, 1) });
  } catch (e) {
    return serverError('GET /api/report', e);
  }
}
