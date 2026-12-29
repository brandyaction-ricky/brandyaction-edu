import type { SupabaseClient } from '@supabase/supabase-js';

type Notice = { kind: 'invoice' | 'business'; number: string; amount: number };
type Result = 'sent' | 'unknown' | 'retry' | 'failed';

// Telegram does not take a caller-provided idempotency key. Only retry when
// sendMessage was never attempted or Telegram explicitly rejected the request.
export async function notifyBankEvidence(db: Pick<SupabaseClient, 'rpc'>, orderId: string | null = null) {
  const token = process.env.EDU_EVIDENCE_BOT_TOKEN;
  const recipient = process.env.EDU_EVIDENCE_CHAT_ID;
  if (process.env.VERCEL_ENV !== 'production' || !token || !recipient || !/^[1-9]\d{0,15}$/.test(recipient)) return;
  const signal = AbortSignal.timeout(10_000);
  async function call(name: string, args: Record<string, unknown>) {
    const { data, error } = await db.rpc(name, args).abortSignal(signal);
    if (error) throw new Error('notice database unavailable');
    return data;
  }
  async function telegram(method: 'getChat' | 'sendMessage', fields: Record<string, unknown>) {
    const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: recipient, ...fields }), cache: 'no-store', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    });
    const body = await response.json();
    return { status: response.status, body };
  }
  const privateChat = (chat?: { type?: string; id?: number }) =>
    chat?.type === 'private' && String(chat.id) === recipient;
  try {
    const claim = await call('edu_claim_bank_notice', { p_order_id: orderId });
    if (!claim) return;
    const args = { p_order_id: claim.id, p_attempt: claim.attempt };
    async function finish(result: Result, messageId: number | null = null, delay = 60) {
      const saved = await call('edu_finish_bank_notice', {
        ...args, p_result: result, p_message_id: messageId, p_delay: delay,
      });
      if (!saved || result !== 'sent') console.warn('Bank evidence notice requires attention', result);
    }
    let chat;
    try {
      chat = await telegram('getChat', {});
    } catch {
      return await finish('retry');
    }
    if (chat.status !== 200 || chat.body?.ok !== true) return await finish('retry', null, 300);
    if (!privateChat(chat.body.result)) return await finish('failed');

    const notice: Notice | null = await call('edu_begin_bank_notice', args);
    if (!notice) return;
    if (!['business', 'invoice'].includes(notice.kind) || !/^BAE-BANK-[A-Z0-9-]+$/i.test(notice.number)
        || !Number.isSafeInteger(notice.amount) || notice.amount <= 0) return await finish('failed');
    const label = notice.kind === 'invoice' ? '세금계산서' : '지출증빙용 현금영수증';
    const url = 'https://brandyaction-edu.com/admin/orders?order=' + encodeURIComponent(claim.id);
    let response;
    try {
      response = await telegram('sendMessage', {
        text: ['증빙 발급 대기 · ' + label, '주문번호 ' + notice.number,
          '실입금액 ' + notice.amount.toLocaleString('ko-KR') + '원'].join('\n'),
        protect_content: true,
        reply_markup: { inline_keyboard: [[{ text: '주문 열기', url }]] },
      });
    } catch {
      return await finish('unknown');
    }
    const { status, body } = response;
    if (status === 200 && body?.ok === true && privateChat(body.result?.chat)
        && Number.isSafeInteger(body.result.message_id) && body.result.message_id > 0) {
      return await finish('sent', body.result.message_id);
    }
    if (status === 429 && body?.ok === false && body.error_code === 429) {
      const seconds = body.parameters?.retry_after;
      return await finish('retry', null, Number.isSafeInteger(seconds) ? seconds : 60);
    }
    if (body?.ok === false && body.error_code === status && [400,401,403].includes(status))
      return await finish('failed');
    await finish('unknown');
  } catch {
    // Never include a bot URL, order, customer or provider response in the log.
    console.warn('Bank evidence notice could not be finalized');
  }
}
