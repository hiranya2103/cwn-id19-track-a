/**
 * GET /api/report.csv?date=YYYY-MM-DD (FR-10 · BR-G11 · BR-G12: ผู้ตรวจทานเท่านั้น)
 *   หัวคอลัมน์ date,unit,total,ok,warn,alert,invalid,error,ok_rate · 1 แถวต่อหน่วยงาน · ค่าตรงกับ report-row
 *   ไม่ส่ง date → วันนี้ (Asia/Bangkok) · date ผิดรูปแบบ → 400 { error }
 */
import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole } from '@/lib/auth';
import { jsonError, serverError } from '@/lib/api';
import { dailyReport, parseReportDate, reportCsv, todayBangkok } from '@/lib/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, 'reviewer');
  if (auth.res) return auth.res;
  const q = req.nextUrl.searchParams.get('date');
  const date = q === null || q.trim() === '' ? todayBangkok() : parseReportDate(q);
  if (!date) return jsonError(400, 'วันที่ไม่ถูกต้อง ใช้รูปแบบ YYYY-MM-DD');
  try {
    const csv = reportCsv(await dailyReport(date));
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="coolercheck-report-${date}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return serverError('GET /api/report.csv', e);
  }
}
