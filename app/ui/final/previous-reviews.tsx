'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Star } from 'lucide-react';
import { FREE_SOURCE, PAID_SOURCE, type PreviousReview } from '@/lib/previous-reviews';
import './previous-reviews.css';

const endpoint = '/api/previous-reviews';

export function usePreviousReviews(courseId: string) {
  const [state, setState] = useState<{ key: string; rows?: PreviousReview[]; failed?: boolean }>();
  const [version, setVersion] = useState(0);
  const key = courseId + ':' + version;
  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint + '?course=' + encodeURIComponent(courseId), { signal: abort.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw Error();
        const rows = await response.json();
        if (!Array.isArray(rows)) throw Error();
        if (!abort.signal.aborted) setState({ key, rows });
      }).catch(() => { if (!abort.signal.aborted) setState({ key, failed: true }); });
    return () => abort.abort();
  }, [courseId, key]);
  return { rows: state?.key === key ? state.rows || [] : [], failed: state?.key === key && state.failed,
    retry: () => setVersion(value => value + 1) };
}

function ReviewText({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = body.length > 180 || body.split('\n').length > 4;
  return <>
    <p className={long && !expanded ? 'pr-fold' : ''}>{body}</p>
    {long && <button type="button" className="pr-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? <>접기 <ChevronUp/></> : <>전체 읽기 <ChevronDown/></>}
    </button>}
  </>;
}

function ReviewList({ rows, controls }: { rows: PreviousReview[]; controls?: (row: PreviousReview) => React.ReactNode }) {
  const [limit, setLimit] = useState(5);
  const visible = rows.filter(row => !row.hidden);
  const average = visible.reduce((n, row) => n + row.rating, 0) / visible.length;
  const free = rows[0]?.source === FREE_SOURCE;
  const title = free ? '이전 무료 강의 후기' : '이전 과정 수강 후기';
  return <section className="previous-reviews" aria-label={title}>
    <div className="pr-heading">
      <h3>{title}</h3>
      <span><Star aria-hidden="true"/><b>{visible.length ? average.toFixed(free ? 2 : 1) : '–'}</b> · {visible.length}건</span>
    </div>
    {!controls && visible.length > 0 && <div className="cp-stars" aria-label="이전 후기 별점 분포">
      {[5,4,3,2,1].map(score => {
        const count = visible.filter(row => Math.round(Number(row.rating)) === score).length;
        return <div key={score}><span>{score}점</span><meter aria-label={score+'점'} min="0" max={visible.length} value={count}/><span>{count}건</span></div>;
      })}
    </div>}
    <p className="pr-origin">{free ? '라이브클래스에서 작성된 이전 무료 강의 후기를 옮겼습니다.' : '라이브클래스에서 작성된 이전 과정의 후기를 옮겼습니다.'}</p>
    {controls && <p className="pr-origin">전체 {rows.length}건 · 숨김 {rows.length - visible.length}건 · 대표 {rows.filter(r => r.featured_slot).length}/3건</p>}
    {rows.slice(0, limit).map(row => <article key={row.source_id}>
      <div className="pr-byline">
        <b>{row.author}</b>
        {row.featured_slot && <strong>대표 후기</strong>}
        {row.hidden && <strong>숨김</strong>}
        <span>{row.source_title} 수강생</span>
        {row.written_at && <time dateTime={row.written_at}>{new Date(row.written_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}</time>}
      </div>
      <div className="pr-stars" aria-label={row.rating + '점'}>{[1,2,3,4,5].map(n => <Star key={n} aria-hidden="true" className={n <= row.rating ? 'filled' : ''}/>)}</div>
      <ReviewText body={row.body}/>
      {controls?.(row)}
    </article>)}
    {rows.length > limit && <button type="button" className="btn pr-more" onClick={() => setLimit(limit + 10)}>
      이전 후기 더 보기 ({limit}/{rows.length}) <ChevronDown/>
    </button>}
  </section>;
}

export function PreviousReviews({ state }: { state: ReturnType<typeof usePreviousReviews> }) {
  if (state.failed) return <button className="btn" type="button" onClick={state.retry}>이전 후기 다시 불러오기</button>;
  return state.rows.length ? <ReviewList rows={state.rows}/> : null;
}

export function FeaturedPreviousReviews({ rows, limit=3 }: { rows: PreviousReview[]; limit?: number }) {
  const featured = rows.filter(r => r.featured_slot).sort((a,b) => Number(a.featured_slot)-Number(b.featured_slot)).slice(0,limit);
  return featured.length ? <aside className="previous-reviews pr-featured" aria-label="이전 과정 대표 후기">
    <h3>이전 과정 베스트 후기</h3>
    {featured.map(r => <a href="#product-reviews" key={r.source_id}>
      <p className="pr-fold">{r.body}</p><span>{r.author} · {r.source_title} 수강생</span>
    </a>)}
  </aside> : null;
}

export function PreviousReviewAdmin() {
  const [source, setSource] = useState(PAID_SOURCE);
  const [rows, setRows] = useState<PreviousReview[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function refresh(change?: { row: PreviousReview; hidden: boolean; slot: number | null }, target = source) {
    setBusy(true);
    setError('');
    try {
      if (change) {
        const { row, hidden, slot } = change;
        const saved = await fetch(endpoint, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: row.source, id: row.source_id, hidden, slot, wasHidden: row.hidden, wasSlot: row.featured_slot }) });
        if (!saved.ok) throw Error((await saved.json()).error);
      }
      const response = await fetch(endpoint + '?manage=1&source=' + encodeURIComponent(target), { cache: 'no-store' });
      if (!response.ok) throw Error('목록을 불러오지 못했습니다.');
      setRows(await response.json());
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  const available = [1,2,3].find(n => !rows.some(row => row.featured_slot === n));
  return <details className="pr-admin" onToggle={event => { if (event.currentTarget.open && !busy) void refresh(); }}>
    <summary>이전 과정 후기 관리</summary>
    <div className="pr-filter">
      {[[PAID_SOURCE, '문샷 챌린지'], [FREE_SOURCE, '전체 무료 강의']].map(([id, label]) =>
        <button type="button" key={id} aria-pressed={id === source} disabled={busy}
          onClick={() => { setSource(id); setRows([]); void refresh(undefined, id); }}>{label}</button>)}
    </div>
    {error && <div role="alert">{error} <button type="button" className="btn" onClick={() => void refresh()}>새로고침</button></div>}
    {busy && <span role="status">불러오는 중…</span>}
    {!busy && !error && !rows.length && <p>이전한 후기가 없습니다.</p>}
    {!!rows.length && <ReviewList key={source} rows={rows} controls={row => <div className="pr-tools">
      <button type="button" className="btn small" disabled={busy} onClick={() => void refresh({ row, hidden: !row.hidden, slot: null })}>{row.hidden ? '다시 공개' : '숨기기'}</button>
      {!row.hidden && <button type="button" className="btn small" disabled={busy || (!row.featured_slot && !available)}
        onClick={() => void refresh({ row, hidden: false, slot: row.featured_slot ? null : available! })}>{row.featured_slot ? '대표 해제' : '대표 지정'}</button>}
    </div>}/>}
  </details>;
}
