'use client';

import { useEffect, useState } from 'react';
import { industryOptions, readIndustry, type Industry, type CompletionGuideSettings } from '@/lib/purchase-onboarding';

const endpoint = '/api/moonshot-industry?cohort=';

export function useIndustry(cohort?: string, preview?: boolean, member?: string) {
  const [legacyOrder, setLegacyOrder] = useState<string>();
  const [saved, setSaved] = useState<Industry | null>(null);
  const [guide, setGuide] = useState<CompletionGuideSettings | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'failed'>(preview ? 'ready' : 'loading');
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!cohort || preview) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let active = true;
    async function load() {
      try {
        const response = await fetch(endpoint + cohort, { cache: 'no-store', signal: controller.signal });
        if (!active) return;
        if ([401, 403].includes(response.status)) return setStatus('unavailable');
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!active) return;
        const answer = readIndustry(data.industry);
        setSaved(answer);
        setGuide(data.guide);
        setLegacyOrder(data.legacyOrder);
        setStatus('ready');
        if (member && !answer) {
          try {
            const key = 'moonshot-start-seen:' + member;
            if (!localStorage.getItem(key)) { setOpen(true); localStorage.setItem(key, '1'); }
          } catch { setOpen(true); }
        }
      } catch { if (active) setStatus('failed'); }
      finally { clearTimeout(timer); }
    }
    void load();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [cohort, preview, revision, member]);
  useEffect(() => {
    if (!member) return;
    function sync(event: Event) {
      const change = (event as CustomEvent).detail;
      if (change !== cohort) setRevision(r => r + 1);
    }
    window.addEventListener('moonshot-industry-saved', sync);
    return () => window.removeEventListener('moonshot-industry-saved', sync);
  }, [member, cohort]);
  function saveAnswer(industry: Industry) {
    setSaved(industry);
    if (member) window.dispatchEvent(new CustomEvent('moonshot-industry-saved', { detail: cohort }));
  }
  const [failed, setFailed] = useState(false);
  const show = cohort && status !== 'unavailable';
  const locked = show && !preview && !saved && !failed && status !== 'failed';
  const step = cohort && show && <li>
    <span className="purchase-guide-number" aria-hidden="true">1</span>
    <div className="purchase-guide-step">
      <h4>내 업종</h4>
      {status === 'loading' ? <p role="status">저장된 업종을 확인하고 있어요.</p>
        : status === 'failed' ? <div role="alert">업종을 불러오지 못했어요. {!member && '입장은 계속할 수 있어요.'}
          <button className="btn" type="button" onClick={() => { setStatus('loading'); setRevision(r => r + 1); }}>다시 확인</button></div>
        : <IndustryFields key={JSON.stringify(saved)} cohort={cohort} preview={preview} saved={saved} onSaved={saveAnswer} failed={failed} onFailure={setFailed} />}
    </div>
  </li>;
  return { step, locked, guide, open, setOpen, status, legacyOrder };
}

function IndustryFields({ cohort, preview, saved, onSaved, failed, onFailure }: {
  cohort: string; preview?: boolean; saved: Industry | null; onSaved: (value: Industry) => void;
  failed: boolean; onFailure: (value: boolean) => void;
}) {
  const [category, setCategory] = useState(saved?.category || '');
  const [detail, setDetail] = useState(saved?.detail || '');
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const value = readIndustry({ category, detail });
  async function save() {
    if (!value || preview || pending) return;
    setPending(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(endpoint + cohort, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: controller.signal, body: JSON.stringify(value) });
      if (!response.ok) throw Error();
      const answer = readIndustry((await response.json()).industry);
      if (!answer) throw Error();
      onSaved(answer);
      setEditing(false);
      onFailure(false);
    } catch { onFailure(true); }
    finally { clearTimeout(timer); setPending(false); }
  }
  if (saved && !editing) return <div className="industry-saved">
    <span role="status">{saved.category} · {saved.detail}</span>
    <button className="btn" type="button" onClick={() => setEditing(true)}>업종 수정</button>
  </div>;
  return <div className="industry-fields">
    <p className="purchase-guide-hint">수업 준비를 위해 운영진이 확인해요. 상호나 연락처는 적지 마세요.</p>
    <label>업종 선택<select value={category} disabled={pending || preview} onChange={event => setCategory(event.target.value)}>
      <option value="">업종을 선택해 주세요</option>
      {industryOptions.map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>세부 업종<input placeholder="예) 헬스장" maxLength={40} value={detail} disabled={pending || preview}
      onChange={event => setDetail(event.target.value)} /></label>
    <button className="btn primary" type="button" disabled={pending || preview || !value} onClick={save}>
      {pending ? '저장 중…' : failed ? '다시 저장' : '업종 저장'}
    </button>
    {failed && <p role="alert">업종을 저장하지 못했어요. 소통방에는 바로 입장할 수 있어요.</p>}
  </div>;
}

type Summary = { counts: [string, number][]; missing: string[] };
export function IndustrySummary({ cohort }: { cohort: string }) {
  const [summary, setSummary] = useState<Summary | null | 'error'>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void fetch('/api/admin/moonshot-industry?cohort=' + cohort, { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(data => { if (active) setSummary(data); })
      .catch(() => { if (active) setSummary('error'); });
    return () => { active = false; };
  }, [cohort, revision]);
  const count = summary && summary !== 'error' ? summary.counts.reduce((sum, [, n]) => sum + n, 0) : 0;
  return <section className="onboarding-panel industry-summary" aria-label="기수별 업종 현황">
    <div className="industry-saved"><h2>수강생 업종</h2>
      <button type="button" className="btn" disabled={!summary} onClick={() => { setSummary(null); setRevision(r => r + 1); }}>업종 새로고침</button>
    </div>
    {!summary ? <p role="status">업종을 확인하고 있습니다.</p> : summary === 'error'
      ? <p role="alert">업종 현황을 불러오지 못했습니다. 다시 시도해 주세요.</p>
      : <>
        <p>전체 {count + summary.missing.length}명 · 입력 {count}명 · 미입력 {summary.missing.length}명</p>
        <ul>{summary.counts.map(([name, n]) => <li key={name}>{name} <b>{n}명</b></li>)}</ul>
        {!!summary.missing.length && <details><summary>미입력 수강생 {summary.missing.length}명 보기</summary>
          <p>{summary.missing.join(' · ')}</p></details>}
      </>}
  </section>;
}
