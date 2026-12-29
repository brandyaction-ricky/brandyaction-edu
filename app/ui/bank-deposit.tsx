'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Copy, Landmark } from 'lucide-react';
import {
  bankTime,
  evidenceLabels,
  fields,
  fieldLabels,
  validateBank,
  type BankDetails,
  type Field,
  type Kind,
} from '@/lib/bank-deposit';
import { money, type Row } from '@/lib/platform';
import './bank-deposit.css';

const account = '954201-00-094916';
export function BankAccount({ amount, due }: { amount: number; due?: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(account);
      setMessage('계좌번호를 복사했습니다.');
    } catch {
      setMessage('계좌번호를 길게 누르거나 선택해 복사해 주세요.');
    }
  }
  return (
    <div className="ba-deposit-account">
      <dl className="ba-deposit-lines">
        <div>
          <dt>입금 계좌</dt>
          <dd>
            KB국민은행 <strong>{account}</strong>
          </dd>
        </div>
        <div>
          <dt>예금주</dt>
          <dd>주식회사 브랜디액션</dd>
        </div>
        <div>
          <dt>입금 금액</dt>
          <dd>
            <strong>{money(amount)}</strong>
          </dd>
        </div>
        <div>
          <dt>입금 기한</dt>
          <dd>{due ? bankTime(due) + '까지 (한국 시간)' : '신청 후 3일 이내'}</dd>
        </div>
      </dl>
      <button type="button" className="btn btn-outline full" onClick={copy}>
        <Copy size={16} aria-hidden="true" /> 계좌번호 복사
      </button>
      {message && (
        <p role="status" className="meta">
          {message}
        </p>
      )}
    </div>
  );
}
export function readDeposit(f: FormData) {
  const kind = f.get('receipt') === 'cash' ? f.get('purpose') : f.get('receipt');
  return validateBank({
    kind,
    depositor: f.get('depositor'),
    evidence: Object.fromEntries(
      [...f.entries()].filter(([key]) => key.startsWith('proof-')).map(([key, v]) => [key.slice(6), v]),
    ),
  });
}
export function DepositForm({
  amount,
  defaults,
  errors,
  clear,
}: {
  amount: number;
  defaults: Partial<Record<Field, string>>;
  errors: Partial<Record<Field, string>>;
  clear: (key?: Field) => void;
}) {
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({});
  const [receipt, setReceipt] = useState('none');
  const [purpose, setPurpose] = useState('personal');
  const kind = (receipt === 'cash' ? purpose : receipt) as Kind;
  const hints: Partial<Record<Field, string>> = {
    registration: '000-00-00000',
    phone: '010-0000-0000',
    email: 'name@example.com',
    contactPhone: '010-0000-0000',
  };
  function field(key: Field) {
    const name = key === 'depositor' ? key : 'proof-' + key;
    return (
      <div key={key} className={'ba-deposit-input ba-deposit-' + key}>
        <label htmlFor={name}>{fieldLabels[key]}</label>
        <input
          id={name}
          name={name}
          value={draft[key] ?? defaults[key] ?? ''}
          placeholder={hints[key] || fieldLabels[key]}
          inputMode={key === 'email' ? 'email' : hints[key] ? 'tel' : 'text'}
          maxLength={key === 'email' ? 254 : key === 'depositor' ? 60 : 80}
          aria-required="true"
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? name + '-error' : undefined}
          onChange={(event) => {
            setDraft({ ...draft, [key]: event.target.value });
            clear(key);
          }}
        />
        {errors[key] && (
          <p id={name + '-error'} className="form-error" role="alert">
            {errors[key]}
          </p>
        )}
      </div>
    );
  }
  function radios(
    name: string,
    title: string,
    choices: string[][],
    selected: string,
    choose: (v: string) => void,
  ) {
    return (
      <fieldset className="ba-deposit-choice">
        <legend>{title}</legend>
        <div>
          {choices.map(([value, label]) => (
            <label key={value}>
              <input
                name={name}
                type="radio"
                value={value}
                checked={selected === value}
                onChange={() => {
                  choose(value);
                  clear();
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <>
      <section className="panel ba-deposit">
        <div className="panel-head">
          <h2>
            <Landmark size={19} aria-hidden="true" />
            무통장입금 정보
          </h2>
        </div>
        <div className="panel-body">
          <BankAccount amount={amount} />
          <p className="meta">
            신청을 마친 뒤 입금해 주세요. 기한이 지나면 신청이 취소되고 사용한 쿠폰은 반환됩니다.
          </p>
          {field('depositor')}
          {radios(
            'receipt',
            '증빙서류',
            [
              ['none', '신청 안 함'],
              ['cash', '현금영수증'],
              ['invoice', '세금계산서'],
            ],
            receipt,
            setReceipt,
          )}
          {receipt === 'cash' &&
            radios(
              'purpose',
              '용도',
              [
                ['personal', '개인 소득공제'],
                ['business', '사업자 지출증빙'],
              ],
              purpose,
              setPurpose,
            )}
          {!!fields[kind].length && <div className="ba-deposit-fields">{fields[kind].map(field)}</div>}
        </div>
      </section>
      <section className="panel ba-deposit">
        <div className="panel-head">
          <h2>이용 안내</h2>
        </div>
        <details>
          <summary>세금계산서 이용 안내</summary>
          <p>사업자등록증에 적힌 정보를 입력해 주세요. 입금 확인 후 담당자가 신청하신 이메일로 발급합니다.</p>
        </details>
        <details>
          <summary>현금영수증 이용 안내</summary>
          <p>
            개인 소득공제는 휴대폰 번호를, 사업자 지출증빙은 사업자등록번호를 입력해 주세요. 발급 상태는
            마이페이지의 신청·주문 내역에서 확인할 수 있습니다.
          </p>
        </details>
      </section>
    </>
  );
}
export function proofLabel(d: BankDetails) {
  return (
    evidenceLabels[d.kind] +
    (d.kind === 'none' ? '' : d.issued_at ? ' · 발급 완료' : d.confirmed_at ? ' · 발급 대기' : ' 신청')
  );
}
function displayField(key: Field, value: string) {
  if (key === 'registration') return value.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3');
  if (key === 'phone' || key === 'contactPhone') return value.replace(/^(02|0\d{2})(\d{3,4})(\d{4})$/, '$1-$2-$3');
  return value;
}
export function ProofDetails({ bank }: { bank: BankDetails }) {
  return (
    <details className="ba-deposit-proof">
      <summary>신청 정보 보기</summary>
      <dl className="ba-deposit-lines">
        {fields[bank.kind].map((key) => (
          <div key={key}>
            <dt>{fieldLabels[key]}</dt>
            <dd>{displayField(key, bank.evidence[key] || '')}</dd>
          </div>
        ))}
        {bank.issued_at && (
          <div>
            <dt>발급 처리일</dt>
            <dd>{bankTime(bank.issued_at)}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}
// Hide deposit instructions even when the learner leaves this page open overnight.
export function useDepositExpired(order: Row) {
  const deadline = Date.parse((order.bank as BankDetails).due_at);
  const [now, setNow] = useState(Date.now);
  const pending = order.status === 'pending';
  useEffect(() => {
    if (!pending || deadline <= now) return;
    const refresh = () => setNow(Date.now());
    const timer = window.setTimeout(refresh, Math.max(0,deadline-Date.now()));
    document.addEventListener('visibilitychange',refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[pending,deadline,now]);
  return pending && deadline<=now;
}
export function BankSummary({ order }: { order: Row }) {
  const bank = order.bank as BankDetails;
  const expired = useDepositExpired(order);
  return (
    <div className="ba-deposit ba-deposit-summary">
      {order.status === 'pending' && !expired && (
        <BankAccount amount={Number(order.total_amount)} due={bank.due_at} />
      )}
      {expired && <p>입금 기한이 지났습니다. 입금하지 마세요.</p>}
      <dl className="ba-deposit-lines">
        <div>
          <dt>결제 방법</dt>
          <dd>무통장입금</dd>
        </div>
        <div>
          <dt>입금자명</dt>
          <dd>{bank.depositor}</dd>
        </div>
        <div>
          <dt>증빙서류</dt>
          <dd>
            {order.status === 'cancelled' || order.status === 'refunded'
              ? evidenceLabels[bank.kind]
              : proofLabel(bank)}
          </dd>
        </div>
      </dl>
      {bank.kind !== 'none' && <ProofDetails bank={bank} />}
    </div>
  );
}
export function WaitingDeposit({ order, title }: { order: Row; title: string }) {
  const expired = useDepositExpired(order);
  const active = order.status === 'pending' && !expired;
  return (
    <main className="wrap ba-deposit-page">
      <section className="panel">
        <div className="panel-head">
          <h2>
            {active
              ? '입금을 기다리고 있습니다.'
              : order.status === 'cancelled'
                ? '신청이 취소되었습니다.'
                : order.status === 'pending'
                  ? '입금 기한이 지났습니다.'
                  : '환불 내역'}
          </h2>
        </div>
        <div className="panel-body">
          <strong>{title}</strong>
          {active && <p className="meta">담당자가 입금을 확인하면 수강을 시작할 수 있어요.</p>}
          <BankSummary order={order} />
          <Link className="btn btn-outline full" href="/my/orders">
            마이페이지에서 다시 보기
          </Link>
          {order.status === 'partially_refunded' && (
            <Link className="btn primary full" href="/my/classes">
              내 클래스 보기
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
