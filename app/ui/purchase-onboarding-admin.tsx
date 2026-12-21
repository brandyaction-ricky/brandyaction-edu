'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { repeatableGuide, COMPLETION_GUIDE_MESSAGE_MAX_LENGTH, completionGuideSettings, type CompletionGuideSettings } from '@/lib/purchase-onboarding';
import { useUnsavedWarning } from '@/features/admin-ui/components/use-unsaved-warning';
import { AdminReturnLink } from './admin-return-navigation';
import { IndustrySummary } from './moonshot-industry';
import { PurchaseBuyerDelivery } from './purchase-buyer-delivery';
import { PurchaseCompletionGuide } from './purchase-completion-guide';
import './purchase-onboarding.css';
import { AdminPageHeader } from '@/features/admin-ui/components/admin-system';

type Cohort = { id: string; name: string; courses: { title: string } | { title: string }[] | null };
const empty: CompletionGuideSettings = { label: '', url: '' };
const endpoint = '/api/admin/purchase-onboarding';
const courseTitle = (cohort?: Cohort) => Array.isArray(cohort?.courses) ? cohort.courses[0]?.title : cohort?.courses?.title;

const leaveWarning = '저장하지 않은 안내나 작성 중인 공지가 있습니다. 내용을 버리고 이동할까요?';

function readableError(cause: unknown, fallback: string) {
  return cause instanceof Error && !(cause instanceof SyntaxError) && !(cause instanceof TypeError)
    && /[가-힣]/.test(cause.message) && !cause.message.includes('<') ? cause.message : fallback;
}

function CompletionGuidePreview({ settings, industryCohort }: { settings: CompletionGuideSettings; industryCohort?: string }) {
  let guide: CompletionGuideSettings | undefined;
  let notice = '입력한 안내가 없으면 결제 완료 화면에 이 영역이 표시되지 않습니다.';
  try {
    guide = completionGuideSettings(settings);
  } catch (error) {
    notice = error instanceof Error ? error.message : '안내 설정을 확인해 주세요.';
  }
  return <details className="onboarding-guide-preview">
    <summary>고객 화면 미리보기</summary>
    <p className="meta">입력 중인 안내를 보여 드립니다. 로그인 아이디는 예시입니다.</p>
    {guide && (guide.url || guide.message)
      ? <PurchaseCompletionGuide guide={guide} industryCohort={industryCohort} loginId="student@example.com" loginMethod="이메일" preview />
      : <p className="meta">{notice}</p>}
  </details>;
}

export function PurchaseOnboardingAdmin({ productId, initialCohort }: { productId?: string; initialCohort?: string }) {
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [chosenCohort, setChosenCohort] = useState<string>();
  const requestedCohort = chosenCohort ?? initialCohort;
  const cohort = cohorts.some(item => item.id === requestedCohort) ? requestedCohort! : '';
  const scrolledToDelivery = useRef(false);
  const [settings, setSettings] = useState<CompletionGuideSettings>(empty);
  const [original, setOriginal] = useState<CompletionGuideSettings>(empty);
  const [deliveryDraft, setDeliveryDraft] = useState(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [reloadGuide, setReloadGuide] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [loadedCohort, setLoadedCohort] = useState('');
  const loaded = !!cohort && cohort === loadedCohort;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const industryCohort = courseTitle(cohorts.find(item => item.id === cohort))?.includes('문샷') ? cohort : undefined;
  const guideDraft = loaded && (settings.label !== original.label || settings.url !== original.url
    || (settings.message ?? '') !== (original.message ?? ''));
  useUnsavedWarning(guideDraft || deliveryDraft || pending || deliveryBusy, leaveWarning);
  useEffect(() => {
    const controller = new AbortController();
    const query = productId ? '?' + new URLSearchParams({ product: productId }) : '';
    void fetch(endpoint + query, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '기수를 불러오지 못했습니다.');
      if (!controller.signal.aborted) setCohorts(result.cohorts || []);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(readableError(cause, '기수 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'));
    }).finally(() => { if (!controller.signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [productId, reload]);

  useEffect(() => {
    if (!cohort) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ cohort });
    if (productId) params.set('product', productId);
    void fetch(endpoint + '?' + params, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '설정을 불러오지 못했습니다.');
      if (!controller.signal.aborted) {
        const settings = result.settings || empty;
        const draft = industryCohort && settings.message ? { ...settings, message: repeatableGuide(settings.message) } : settings;
        setSettings(draft);
        setOriginal(draft);
        setLoadedCohort(cohort);
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setError(readableError(cause, '이 기수의 안내를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'));
    });
    return () => controller.abort();
  }, [cohort, productId, reloadGuide, industryCohort]);

  useEffect(() => {
    if (cohort && !scrolledToDelivery.current && window.location.hash === '#buyer-delivery') {
      scrolledToDelivery.current = true;
      document.getElementById('buyer-delivery')?.scrollIntoView();
    }
  }, [cohort]);

  function chooseCohort(id: string) {
    if (pending || deliveryBusy || id === cohort) return;
    if ((guideDraft || deliveryDraft) && !window.confirm(leaveWarning)) return;
    setDeliveryDraft(false);
    setChosenCohort(id);
    setLoadedCohort('');
    setMessage('');
    setError('');
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('cohort', id);
    else url.searchParams.delete('cohort');
    window.history.replaceState(null, '', url);
  }
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cohort || !loaded || pending) return;
    setPending(true); setMessage(''); setError('');
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product: productId, cohort, settings }) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '저장하지 못했습니다.');
      if (!result.settings) throw Error('저장 결과를 확인하지 못했습니다. 입력한 내용은 남아 있습니다.');
      setSettings(result.settings);
      setOriginal(result.settings);
      setMessage(result.settings.url || result.settings.message ? '결제 완료 화면에 안내를 표시합니다.' : '결제 완료 화면에 안내를 표시하지 않도록 저장했습니다.');
    } catch (cause) { setError(readableError(cause, '저장 결과를 확인하지 못했습니다. 입력한 내용을 확인한 뒤 다시 시도해 주세요.')); }
    finally { setPending(false); }
  };
  return <main className="edu-front edu-admin adm admin-standalone purchase-onboarding purchase-onboarding-admin"><div className="wrap narrow">
    <AdminReturnLink fallback={productId ? '/admin/product-editor?id=' + encodeURIComponent(productId) : '/admin/products'} fallbackLabel={productId ? '상품 수정' : '상품 관리'} />
    <AdminPageHeader title="결제 후 안내 설정" description={productId ? courseTitle(cohorts[0]) : undefined} />
    {cohort && <nav className="onboarding-actions" aria-label="결제 후 안내 관리"><a className="btn" href="#completion-settings">완료 화면 설정</a><a className="btn" href="#buyer-delivery">구매자 공지·발송 내역</a></nav>}
    <section id="completion-settings" className="onboarding-panel">
      <h2>1. 결제 완료 화면</h2>
      <label>안내할 기수<select value={cohort} disabled={pending || deliveryBusy || listLoading} onChange={event => chooseCohort(event.target.value)}>
        <option value="">{listLoading ? '기수를 불러오는 중' : '기수를 선택하세요'}</option>
        {cohorts.map(item => <option key={item.id} value={item.id}>{productId ? item.name : `${courseTitle(item) || '상품'} · ${item.name}`}</option>)}
      </select></label>
      {!listLoading && !error && !cohorts.length && <p className="meta">안내를 설정할 유료 클래스 기수가 없습니다.</p>}
      {cohort && !loaded && !error && <p role="status">선택한 기수의 안내를 불러오고 있습니다.</p>}
      {cohort && loaded && <form className="onboarding-admin-fields" onSubmit={save}>
        <label>안내 링크 제목<input value={settings.label} disabled={pending} maxLength={80} placeholder="예: 문샷 캠퍼스 입장 안내" onChange={event => setSettings(current => ({ ...current, label: event.target.value }))} /></label>
        <label>안내 메시지 (선택)
          <textarea
            value={settings.message ?? ''}
            disabled={pending}
            rows={4}
            maxLength={COMPLETION_GUIDE_MESSAGE_MAX_LENGTH}
            placeholder="예: 첫 수업 전에 공지방에 입장해 준비물을 확인해 주세요."
            onChange={event => setSettings(current => ({ ...current, message: event.target.value }))}
          />
        </label>
        <label>안내 링크 주소<input type="url" value={settings.url} disabled={pending} maxLength={1800} placeholder="https://…" onChange={event => setSettings(current => ({ ...current, url: event.target.value }))} /></label>
        <p className="meta">결제가 완료되면 선택한 기수의 구매자에게 안내가 바로 표시됩니다. 링크를 등록하면 복사와 입장 버튼이 생깁니다. 메시지만 표시하려면 제목과 링크 주소를 비워 두세요.</p>
        <CompletionGuidePreview settings={settings} industryCohort={industryCohort} />
        {guideDraft && <p className="meta">아직 저장하지 않은 변경이 있습니다.</p>}
        <p className="meta">저장 대상: {cohorts.find(item => item.id === cohort)?.name || "선택한 기수"} · 결제 완료 화면 안내</p><button className="btn primary" type="submit" disabled={pending}>설정 저장</button>
      </form>}
      {message && <p role="status" className="notice">{message}</p>}{error && <div role="alert" className="notice">
        {error}
        {!loaded && <button className="btn" type="button" onClick={() => {
          setError('');
          if (cohort) setReloadGuide(value => value + 1);
          else { setListLoading(true); setReload(value => value + 1); }
        }}>다시 불러오기</button>}
      </div>}
    </section>
    {industryCohort && loaded && <IndustrySummary key={'industry:' + industryCohort} cohort={industryCohort} />}
    {cohort && <PurchaseBuyerDelivery key={cohort} cohort={cohort} productId={productId}
      onDraftChange={setDeliveryDraft} onBusyChange={setDeliveryBusy} />}
  </div></main>;
}
