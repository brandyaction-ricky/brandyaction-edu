'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { ArrowRight, Copy } from 'lucide-react';
import { useIndustry } from './moonshot-industry';
import { repeatableGuide, type CompletionGuideSettings } from '@/lib/purchase-onboarding';
import './purchase-completion-guide.css';

export function PurchaseCompletionGuide({ guide: initial, loginId, loginMethod, preview = false, industryCohort, member, cohortName }: {
  guide: CompletionGuideSettings;
  industryCohort?: string;
  member?: string;
  cohortName?: string;
  loginId?: string;
  loginMethod?: string;
  preview?: boolean;
}) {
  const titleId = useId();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  const { step, locked, guide: current, legacyOrder, open, setOpen, status } = useIndustry(industryCohort, preview, member);
  if (member && (status === 'unavailable' || status === 'loading')) return null;
  const guide = member && current ? current : initial;
  const offset = step ? 1 : 0;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(guide.url);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }

  const account = <div className="purchase-guide-account">
    {loginId
      ? <dl><dt>결제한 계정의 로그인 아이디</dt><dd dir="ltr">{loginId}{loginMethod && <span> ({loginMethod})</span>}</dd></dl>
      : <p>가입할 때 사용한 로그인 방법{loginMethod && ` (${loginMethod})`}으로 같은 계정에 접속해 주세요.</p>}
    <p className="purchase-guide-hint">이 계정으로 캠퍼스에 입장하고 커리큘럼을 학습할 수 있어요.</p>
  </div>;

  const content = <section className="purchase-completion-guide" aria-labelledby={titleId}>
    <h3 id={titleId}>{guide.label || '수강 안내'}</h3>
    {guide.message && <p className="purchase-guide-message">{industryCohort ? repeatableGuide(guide.message) : guide.message}</p>}
    {guide.url || step ? <ol className="purchase-guide-steps" role="list">
      {step}
      {guide.url && <><li>
        <span className="purchase-guide-number" aria-hidden="true">{1 + offset}</span>
        <div className="purchase-guide-step">
          <h4>입장 링크 보관</h4>
          {locked ? <p className="purchase-guide-hint">업종을 저장하면 소통방 링크가 열려요.</p> : <>
          <p className="purchase-guide-hint">링크를 복사해 메모장에 보관해 주세요.</p>
          <div className="purchase-guide-link">
            <p className="purchase-guide-url" dir="ltr">{guide.url}</p>
            <button className="btn" type="button" disabled={preview} onClick={copyLink}><Copy aria-hidden="true" /> 링크 복사</button>
          </div>
          {!preview && <div role="status">
            {copyState === 'copied' && '링크를 복사했어요.'}
            {copyState === 'manual' && '표시된 링크를 직접 복사해 주세요.'}
          </div>}</>}
        </div>
      </li>
      <li>
        <span className="purchase-guide-number" aria-hidden="true">{2 + offset}</span>
        <div className="purchase-guide-step">
          <h4>{member ? '수강 계정 확인' : '결제 계정 확인'}</h4>
          {account}
        </div>
      </li>
      <li className="purchase-guide-last-step">
        <span className="purchase-guide-number" aria-hidden="true">{3 + offset}</span>
        <a className="btn primary purchase-guide-enter" href={preview || locked ? undefined : guide.url} aria-disabled={preview || locked || undefined} referrerPolicy="no-referrer">링크 눌러 입장하기 <ArrowRight aria-hidden="true" /></a>
      </li></>}
    </ol> : null}
    {!guide.url && member && legacyOrder ? (locked
      ? <button className="btn primary purchase-guide-enter" disabled>소통방 안내 열기</button>
      : <Link className="btn primary purchase-guide-enter" href={'/purchase-onboarding?order=' + encodeURIComponent(legacyOrder)}>소통방 안내 열기 <ArrowRight aria-hidden="true" /></Link>)
      : !guide.url && <>
      {!member && account}
      {preview
        ? <span className="btn primary purchase-guide-enter" aria-disabled="true">내 클래스 보기 <ArrowRight aria-hidden="true" /></span>
        : <Link className="btn primary purchase-guide-enter" href="/my/classes">내 클래스 보기 <ArrowRight aria-hidden="true" /></Link>}
    </>}
  </section>;
  if (!member) return content;
  return <details className="industry-start" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>시작 안내 · {cohortName}</summary>
    {content}
  </details>;
}
