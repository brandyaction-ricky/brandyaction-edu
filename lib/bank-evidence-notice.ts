import type { SupabaseClient } from '@supabase/supabase-js';

// EDU owns the delivery slot. Only OS has the bot credential and recipient.
// Never retry a send with an ambiguous outcome. If OS did not consume the
// preparation, its short lease expires and cron can safely pick it up again.
export async function notifyBankEvidence(db: Pick<SupabaseClient, 'rpc'>, orderId: string | null = null) {
  const secret = process.env.EDU_EVIDENCE_RELAY_SECRET;
  if (process.env.VERCEL_ENV !== 'production' || !secret || secret.length < 32) return;
  try {
    const { data: claim, error } = await db.rpc('edu_claim_bank_notice', { p_order_id: orderId })
      .abortSignal(AbortSignal.timeout(2000));
    if (error) throw error;
    if (!claim) return;
    let result = 'unknown';
    let messageId: number | null = null;
    let delay = 60;
    try {
      const response = await fetch('https://brandyaction-os.vercel.app/api/v1/telegram/edu-bank-notice', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
        body: JSON.stringify({ id: claim.id, attempt: claim.attempt }), cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(9000),
      });
      if (response.ok) {
        const body = await response.json();
        if (body?.result === 'stale') return;
        if (body?.result === 'sent' && Number.isSafeInteger(body.messageId) && body.messageId > 0) {
          result = 'sent';
          messageId = body.messageId;
        } else if (['waiting', 'failed', 'retry'].includes(body?.result)) {
          result = body.result;
          if (result === 'retry' && Number.isSafeInteger(body.delay) && body.delay > 60) delay = body.delay;
        }
      }
    } catch {
      // The atomic begin distinguishes a lost receipt from a pre-send failure.
    }
    const saved = await db.rpc('edu_finish_bank_notice', {
      p_order_id: claim.id, p_attempt: claim.attempt, p_result: result, p_message_id: messageId, p_delay: delay,
    }).abortSignal(AbortSignal.timeout(2000));
    if (saved.error || !saved.data || result !== 'sent') console.warn('Bank evidence notice requires attention', result);
  } catch {
    console.warn('Bank evidence notice could not be finalized');
  }
}
