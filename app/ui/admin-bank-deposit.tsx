'use client';
import { useRef, useState } from 'react';
import { bankTime, evidenceLabels, type BankDetails } from '@/lib/bank-deposit';
import { money, type Row } from '@/lib/platform';
import type { WorkflowSend } from './learning-workflows';
import { AdminButton } from '@/features/admin-ui';
import { ProofDetails, proofLabel, useDepositExpired } from './bank-deposit';

const actions = { confirm: '입금 확인', cancel: '신청 취소', issue: '발급 완료', refund: '환불 기록' };
type Operation = keyof typeof actions;

export function AdminBankDeposit({
  order,
  send,
  pending,
  admin,
  refunded,
}: {
  order: Row;
  send: WorkflowSend;
  pending: boolean;
  admin: boolean;
  refunded: number;
}) {
  const bank = order.bank as BankDetails;
  const amount = Number(order.total_amount);
  const remaining = amount - refunded;
  const [action, setAction] = useState<Operation | null>(null);
  const [error, setError] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [date, setDate] = useState('');
  const lock = useRef(false);
  const open = order.status === 'pending';
  const paid = ['paid', 'partially_refunded'].includes(String(order.status));
  const expired = useDepositExpired(order);
  const canIssue = paid && bank.kind !== 'none' && !bank.issued_at;
  async function apply() {
    if (!action || pending || lock.current) return;
    const refund = action === 'refund';
    if (
      refund &&
      (!/^\d+$/.test(refundAmount) || Number(refundAmount) <= 0 || Number(refundAmount) > remaining || !date)
    ) {
      setError('환불 가능 금액과 실제 이체일을 확인해 주세요.');
      return;
    }
    lock.current = true;
    setError('');
    try {
      await send(
        {
          action: 'bank-manage',
          orderId: order.id,
          operation: action,
          amount: refund ? Number(refundAmount) : amount,
          ...(refund ? { date, expected: refunded } : {}),
        },
        actions[action] + ' 처리가 완료됐습니다.',
      );
      setAction(null);
      setDate('');
      setRefundAmount('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
    }
  }
  function button(op: Operation) {
    return (
      <AdminButton
        variant={op === 'cancel' || op === 'refund' ? 'outline' : 'primary'}
        disabled={pending}
        onClick={() => {
          setError('');
          setAction(op);
        }}
      >
        {actions[op]}
      </AdminButton>
    );
  }
  return (
    <section className="ba-deposit ba-bank-admin" aria-label="무통장입금 관리">
      <h3>무통장입금</h3>
      <dl className="ba-deposit-lines">
        <div>
          <dt>입금자명</dt>
          <dd>{bank.depositor}</dd>
        </div>
        <div>
          <dt>{open ? '입금할 금액' : '주문 금액'}</dt>
          <dd>
            <strong>{money(amount)}</strong>
          </dd>
        </div>
        <div>
          <dt>{bank.confirmed_at ? '입금 확인일' : '입금 기한'}</dt>
          <dd>{bankTime(bank.confirmed_at || bank.due_at)}</dd>
        </div>
        <div>
          <dt>증빙서류</dt>
          <dd>{!open && !paid && !bank.issued_at ? evidenceLabels[bank.kind] : proofLabel(bank)}</dd>
        </div>
      </dl>
      {bank.kind !== 'none' && <ProofDetails bank={bank} />}
      {expired && open && <p role="status">입금 기한이 지났습니다. 자동 취소 후 다시 확인해 주세요.</p>}
      {!action ? (
        <div className="ba-bank-actions">
          {open && !expired && button('confirm')}
          {open && button('cancel')}
          {canIssue && button('issue')}
          {paid && admin && remaining > 0 && button('refund')}
        </div>
      ) : (
        <div className="ba-bank-verify">
          {action === 'confirm' && (
            <p>
              <strong>
                {bank.depositor} · {money(amount)}
              </strong>{' '}
              입금을 확인하셨나요? 처리하면 수강권이 바로 열립니다.
            </p>
          )}
          {action === 'cancel' && (
            <p>신청을 취소하고 쿠폰을 반환할까요? 통장에 입금된 금액이 없는지 먼저 확인해 주세요.</p>
          )}
          {action === 'issue' && <p>증빙서류를 발급하셨나요? 이미 발급한 내역의 처리일과 담당자만 기록합니다.</p>}
          {action === 'refund' && (
            <>
              <p>실제 계좌 이체를 마친 뒤 기록해 주세요. 이 화면에서 송금되지는 않습니다.</p>
              <label className="field">
                환불 금액 (최대 {money(remaining)})
                <input
                  type="number"
                  min="1"
                  max={remaining}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
              </label>
              <label className="field">
                실제 이체일
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {Number(refundAmount) === remaining && <strong>전액 환불로 수강 권한이 종료됩니다.</strong>}
            </>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="ba-bank-actions">
            <AdminButton variant="outline" disabled={pending} onClick={() => setAction(null)}>
              돌아가기
            </AdminButton>
            <AdminButton variant="primary" disabled={pending} onClick={() => void apply()}>
              {actions[action]} 확정
            </AdminButton>
          </div>
        </div>
      )}
    </section>
  );
}
