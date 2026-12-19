'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bell, CheckCircle2, CirclePlay, Download, X } from 'lucide-react';
import { nextConsentVersion } from '@/lib/next-cohort';
import type { User } from '@/lib/platform';
import type { ProductResource } from '@/lib/product-metadata';
import { MOONSHOT_SUPPORT_URL } from '@/lib/purchase-onboarding';
import './next-cohort.css';

type Props = {
  course: string; title: string; user?: User | null; resources: ProductResource[];
  preview?: string; close: () => void;
};

export function NextCohortDialog({ course, title, user, resources, preview, close }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'editing'|'saving'|'done'>('editing');
  const [error, setError] = useState('');
  const saving = state === 'saving';
  const done = state === 'done';
  const files = resources.filter(f => f.scope === 'public');

  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (done) modal.current?.querySelector('h2')?.focus();
  }, [done]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    const data = new FormData(e.currentTarget);
    setError('');
    setState('saving');
    try {
      const response = await fetch('/api/next-cohort', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({course, fullName:data.get('fullName'), phone:data.get('phone'),
          privacy:data.has('privacy'), kakao:data.has('kakao'), version:nextConsentVersion}),
      });
      const result = await response.json();
      if (response.ok && result.received === true) { setState('done'); return; }
      setError(result.error || '신청을 확인하지 못했어요. 다시 시도해 주세요.');
    } catch {
      setError('연결을 확인하고 다시 시도해 주세요.');
    }
    setState('editing');
  }

  return <dialog ref={modal} className="next-cohort" aria-labelledby="next-title" onCancel={close}>
    <button type="button" className="nc-close" aria-label="닫기" onClick={close}><X size={20}/></button>
    <div className="nc-label">{done ? <CheckCircle2 size={17}/> : <Bell size={17}/>}{title}</div>
    <h2 id="next-title" tabIndex={-1}>{done ? '알림 신청이 완료됐어요' : '다음 기수 알림 받기'}</h2>
    <p>다음 모집이 시작되면 카카오톡으로 한 번 알려드려요.<br/>수강 확정이나 결제가 아닙니다.</p>
    {done ? <div className="nc-done">
      {(files.length > 0 || preview) && <h3>지금 먼저 살펴보세요</h3>}
      {preview && <a href={'#preview='+preview} onClick={close}><CirclePlay size={19}/>무료 수업 미리보기</a>}
      {files.map(file => <a key={file.id} href={'/api/platform/resource?course='+encodeURIComponent(course)+'&resource='+encodeURIComponent(file.id)} download>
        <Download size={19}/>{file.name} 다운로드</a>)}
      <button className="nc-submit" type="button" onClick={close}>확인</button>
    </div> : <form onSubmit={submit}>
      <label>이름<input name="fullName" autoComplete="name" placeholder="이름을 입력해 주세요" required maxLength={50} defaultValue={user?.full_name || ''}/></label>
      <label>휴대폰 번호<input name="phone" type="tel" autoComplete="tel-national" inputMode="tel" placeholder="010-0000-0000" required maxLength={15} defaultValue={user?.phone || ''}/></label>
      <div className="nc-consent">
        <label><input name="privacy" type="checkbox" required/>[필수] 개인정보 수집·이용 동의</label>
        <p>이름과 휴대폰 번호를 이 클래스의 다음 모집 안내에만 사용하며, 안내 완료 또는 동의 철회 시까지 보관해요. 동의하지 않으면 알림 신청이 어려워요. <a href={MOONSHOT_SUPPORT_URL} target="_blank" rel="noreferrer">철회 문의</a></p>
        <label><input name="kakao" type="checkbox" required/>[필수] 카카오톡 모집 안내(광고) 1회 수신 동의</label>
      </div>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="nc-submit" disabled={saving}>{saving ? '신청 중…' : '알림 신청하기'}</button>
    </form>}
  </dialog>;
}
