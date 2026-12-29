import { notifyBankEvidence } from '@/lib/bank-evidence-notice';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
export const maxDuration = 30;
export async function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: 'GET' } });
}
export async function GET(request: Request) {
  const key = process.env.CRON_SECRET,
    supplied = Buffer.from(request.headers.get('authorization') || ''),
    expected = Buffer.from('Bearer ' + (key || ''));
  if (!key || supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
    return new Response(null, { status: 401 });
  try {
    const db = createAdminClient();
    const r = await db.rpc('edu_expire_bank_deposits').abortSignal(AbortSignal.timeout(15000));
    if (r.error) throw r.error;
    await notifyBankEvidence(db);
    return Response.json({ expired: r.data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
