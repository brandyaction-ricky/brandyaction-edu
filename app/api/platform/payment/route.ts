import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { tossMode } from '@/lib/toss-environment';
export async function POST(request: Request) {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin)
        return Response.json({ error: '허용되지 않은 요청입니다.' }, { status: 403 });
    try {
        const user = await getAuthenticatedUser();
        if (!user)
            return Response.json({ error: '로그인이 필요합니다.' }, { status: 401 });
        const body = await request.json();
        if (
            typeof body.paymentKey !== 'string' ||
            typeof body.orderId !== 'string' ||
            !body.paymentKey.trim() ||
            !body.orderId.trim() ||
            body.paymentKey.length > 200 ||
            body.orderId.length > 100 ||
            !Number.isSafeInteger(body.amount) ||
            body.amount <= 0
        )
            return Response.json({ error: '결제 정보를 확인해 주세요.' }, { status: 400 });
        const paymentKey = body.paymentKey.trim();
        const orderId = body.orderId.trim();
        if (orderId.startsWith('BAE-BANK-')) return Response.json({error:'무통장입금은 관리자 확인 후 완료됩니다.'},{status:409});
        const db = createAdminClient();
        const { data: order, error: orderError } = await db.from('orders').select('id,status,total_amount').eq('order_number', orderId).eq('user_id', user.id).maybeSingle();
        if (orderError) throw orderError;
        if (!order || order.total_amount !== body.amount)
            return Response.json({ error: '주문 금액이 일치하지 않습니다.' }, { status: 409 });
        if (order.status === 'paid')
            return Response.json({ ok: true });
        if (!['pending', 'payment_failed'].includes(order.status))
            return Response.json({ error: '결제할 수 없는 주문입니다.' }, { status: 409 });
        // The provider requires the secret paired with the client key that
        // initiated this payment. Old callbacks continue to use the old key.
        const widget = body.integration === 'widget';
        const secret = widget ? process.env.TOSS_WIDGET_SECRET_KEY : (process.env.TOSS_SECRET_KEY || process.env.PG_SECRET_KEY);
        if (widget) {
            const mode = tossMode(process.env.NEXT_PUBLIC_TOSS_WIDGET_CLIENT_KEY, secret);
            const legacyMode = tossMode(process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY, process.env.TOSS_SECRET_KEY || process.env.PG_SECRET_KEY);
            if ((mode !== 'test' && mode !== 'live') || mode !== legacyMode || (process.env.VERCEL_ENV === 'production' && mode !== 'live'))
                return Response.json({ error: '결제 설정을 확인하고 있습니다.' }, { status: 503 });
        }
        if (!secret)
            return Response.json({ error: '결제 설정을 확인하고 있습니다.' }, { status: 503 });
        const headers = { 'Authorization': 'Basic ' + Buffer.from(secret + ':').toString('base64'), 'Content-Type': 'application/json', 'Idempotency-Key': 'edu-confirm-' + order.id };
        let response = await fetch('https://api.tosspayments.com/v1/payments/confirm', { method: 'POST', headers, body: JSON.stringify({ paymentKey, orderId, amount: order.total_amount }), signal: AbortSignal.timeout(15000) });
        let payment = await response.json();
        let checkingProcessedPayment = false;
        if (!response.ok && payment.code === 'ALREADY_PROCESSED_PAYMENT') {
            checkingProcessedPayment = true;
            response = await fetch('https://api.tosspayments.com/v1/payments/' + encodeURIComponent(paymentKey), { headers, signal: AbortSignal.timeout(15000) });
            payment = await response.json();
        }
        if (!response.ok) {
            // HTTP 400 can also mean PROVIDER_ERROR or ALREADY_PROCESSING_REQUEST.
            // Release a coupon only for a known terminal approval rejection, never
            // for an ambiguous failure while looking up an already processed payment.
            const terminalRejections = new Set([
                'REJECT_ACCOUNT_PAYMENT', 'REJECT_CARD_PAYMENT', 'REJECT_CARD_COMPANY',
                'INVALID_REJECT_CARD', 'INVALID_STOPPED_CARD', 'INVALID_CARD_LOST_OR_STOLEN',
            ]);
            if (!checkingProcessedPayment && response.status >= 400 && response.status < 500 && terminalRejections.has(payment.code)) {
                const failed = await db.from('orders').update({ status: 'payment_failed' }).eq('id', order.id).eq('user_id', user.id).eq('status', 'pending');
                if (failed.error) console.error('payment failure state update failed', failed.error.code);
            }
            return Response.json({ error: '결제를 승인하지 못했습니다. 주문 내역을 확인해 주세요.' }, { status: 409 });
        }
        if (payment.paymentKey !== paymentKey || payment.orderId !== orderId || payment.totalAmount !== order.total_amount || payment.currency !== 'KRW')
            return Response.json({ error: '결제 완료 상태를 확인할 수 없습니다.' }, { status: 409 });
        if (payment.status === 'WAITING_FOR_DEPOSIT') {
            const virtualAccount = payment.virtualAccount && typeof payment.virtualAccount === 'object' ? payment.virtualAccount : {};
            const { error } = await db.rpc('record_toss_waiting_payment', {
                p_order_number: payment.orderId,
                p_payment_key: payment.paymentKey,
                p_method: payment.method || null,
                p_amount: payment.totalAmount,
                p_receipt_url: payment.receipt?.url || null,
                p_payload: payment,
                p_expires_at: typeof virtualAccount.dueDate === 'string' ? virtualAccount.dueDate : null,
            });
            if (error) {
                console.error('waiting payment recording failed', error.code);
                return Response.json({ error: '가상계좌 발급 정보를 저장하지 못했습니다. 주문 내역에서 다시 확인해 주세요.' }, { status: 503 });
            }
            return Response.json({
                ok: true,
                status: 'waiting_for_deposit',
                virtualAccount: {
                    accountNumber: typeof virtualAccount.accountNumber === 'string' ? virtualAccount.accountNumber : null,
                    bankCode: typeof virtualAccount.bankCode === 'string' ? virtualAccount.bankCode : null,
                    customerName: typeof virtualAccount.customerName === 'string' ? virtualAccount.customerName : null,
                    dueDate: typeof virtualAccount.dueDate === 'string' ? virtualAccount.dueDate : null,
                },
            });
        }
        if (payment.status !== 'DONE')
            return Response.json({ error: '결제 완료 상태를 확인할 수 없습니다.' }, { status: 409 });
        const { error } = await db.rpc('finalize_toss_payment', { p_order_number: payment.orderId, p_payment_key: payment.paymentKey, p_method: payment.method, p_approved_amount: payment.totalAmount, p_receipt_url: payment.receipt?.url || null, p_payload: payment, p_approved_at: payment.approvedAt });
        if (error) {
            console.error('payment finalization failed', error.code);
            return Response.json({ error: '결제 승인 후 수강권 확인 중입니다. 새로고침해 다시 확인해 주세요.' }, { status: 503 });
        }
        return Response.json({ ok: true });
    }
    catch {
        return Response.json({ error: '결제 결과 확인을 완료하지 못했습니다. 주문 내역을 확인해 주세요.' }, { status: 503 });
    }
}
