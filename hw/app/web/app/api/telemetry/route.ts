/**
 * GET /api/telemetry (FR-11 · BR-G12: ผู้ดูแลระบบเท่านั้น · อื่น → 403)
 *   200 { pending, queued, processing, urgent_pending, upstreams: UpstreamRow[], dispatcher, ai_mode, now }
 *   pending → telemetry-pending (P ของ G6) · upstreams[i] → upstream-row (data-upstream data-state data-count)
 */
import type { NextRequest } from 'next/server';
import { requireApiRole } from '@/lib/auth';
import { jsonOk, serverError } from '@/lib/api';
import { telemetry } from '@/lib/telemetry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireApiRole(req, 'admin');
  if (auth.res) return auth.res;
  try {
    return jsonOk(await telemetry());
  } catch (e) {
    return serverError('GET /api/telemetry', e);
  }
}
