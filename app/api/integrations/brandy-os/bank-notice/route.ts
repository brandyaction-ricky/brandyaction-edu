import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (status: number, body = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// Only the authenticated OS bot can consume a live preparation. Replayed or
// stale callbacks must never obtain the payload of an already-started send.
export async function POST(request: Request) {
  const secret = process.env.EDU_EVIDENCE_RELAY_SECRET;
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + (secret || ''));
  if (process.env.VERCEL_ENV !== 'production' || !secret || secret.length < 32 ||
      supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply(401);
  const claim = await request.json().catch(() => null);
  if (typeof claim?.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(claim.id) ||
      !Number.isSafeInteger(claim.attempt) || claim.attempt < 1) return reply(400);
  try {
    const { data, error } = await createAdminClient().rpc('edu_begin_bank_notice', {
      p_order_id: claim.id, p_attempt: claim.attempt,
    }).abortSignal(AbortSignal.timeout(2000));
    if (error) return reply(503);
    return data ? reply(200, data) : reply(409);
  } catch {
    return reply(503);
  }
}
