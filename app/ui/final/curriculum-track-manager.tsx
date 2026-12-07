'use client';
import { useRef, useState } from 'react';
import type { Row } from '@/lib/platform';
import { useReviewRead } from './use-review-read';

type Choice = { id: string; title: string };
const endpoint = '/api/admin/curriculum-tracks';

export function CurriculumTrackManager({
  course,
  mode,
  cohorts,
  track,
  onSelect,
  onSaved,
  disabled,
}: {
  course: string;
  mode: 'edit' | 'assign';
  cohorts: Row[];
  track: string;
  onSelect: (id: string) => void;
  onSaved: () => void;
  disabled: boolean;
}) {
  const listing = useReviewRead<{
    tracks: Choice[];
    editions: (Choice & { source_track_id: string | null })[];
  }>(endpoint + '?course=' + course);
  const [title, setTitle] = useState('');
  const [edition, setEdition] = useState('');
  const [cohort, setCohort] = useState('');
  const [copyOpen, setCopyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const retry = useRef({ key: '', id: '' });
  const target = cohorts.find((c) => c.id === cohort);
  const trackTitle = (id: unknown) =>
    id ? listing.data?.tracks.find((t) => t.id === id)?.title || '커리큘럼 이름 확인 중' : '기존 커리큘럼';
  async function save(action: 'copy' | 'assign') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    const key = JSON.stringify([course, track, title, edition]);
    if (retry.current.key !== key) retry.current = { key, id: crypto.randomUUID() };
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          course,
          title,
          id: retry.current.id,
          edition: edition || null,
          track: track || null,
          cohort,
          expected: target?.curriculum_track_id || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action === 'copy') {
        setTitle('');
        setEdition('');
        setCopyOpen(false);
        listing.retry();
        onSelect(retry.current.id);
        retry.current.key = '';
        setMessage('새 커리큘럼을 만들었습니다. 목차에서 수업을 선택해 편집하세요.');
      } else setMessage('선택한 기수에 수업을 연결했습니다.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="curriculum-task-form" disabled={disabled || busy} aria-label={mode === 'edit' ? '편집할 수업 선택' : '기수에 수업 연결'}>
      {disabled && <p className="curriculum-task-help">작성 중인 내용을 저장하면 커리큘럼을 바꾸거나 연결할 수 있습니다.</p>}
      {mode === 'assign' && <p className="curriculum-task-help">수강생이 ‘이어서 학습하기’를 누르면 열릴 수업을 정합니다. 수강권을 발급하기 전에 연결하세요.</p>}
      <div className="curriculum-choice-row">
      <label className="field">
        {mode === 'edit' ? '편집할 커리큘럼' : '연결할 커리큘럼'}
        <select value={track} onChange={e => { setEdition(''); setMessage(''); onSelect(e.target.value); }}>
          <option value="">기존 커리큘럼</option>
          {listing.data?.tracks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </label>
      {mode === 'edit' && <button className="btn" type="button" aria-expanded={copyOpen} onClick={() => { setCopyOpen(!copyOpen); setMessage(''); }}>복사해서 새로 만들기</button>}
      </div>
      {listing.error && <p role="alert">커리큘럼 목록을 불러오지 못했습니다. <button type="button" className="btn small" onClick={listing.retry}>다시 불러오기</button></p>}
      {mode === 'edit' && copyOpen && <div className="curriculum-task-fields">
        <label className="field">복사할 수업
          <select value={edition} onChange={e => setEdition(e.target.value)}>
            <option value="">현재 편집 중인 수업</option>
            {listing.data?.editions.filter(e => (e.source_track_id || '') === track).map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select>
        </label>
        <label className="field">새 커리큘럼 이름<input value={title} placeholder="예: 문샷 6기 수업" maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
        <p className="curriculum-task-help">원본 수업과 수강생 진도는 유지됩니다. 새로 만든 수업은 기수를 연결한 뒤 이용할 수 있습니다.</p>
        <button type="button" className="btn primary" disabled={!title.trim() || !listing.data} onClick={() => void save('copy')}>새 커리큘럼 만들기</button>
      </div>}
      {mode === 'assign' && <div className="curriculum-task-fields">
        <label className="field">수업을 들을 기수
          <select value={cohort} onChange={e => { setCohort(e.target.value); setMessage(''); }}>
            <option value="">기수를 선택하세요</option>
            {cohorts.map(c => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
          </select>
        </label>
        {target && <p>현재 연결된 수업 · {trackTitle(target.curriculum_track_id)}</p>}
        <button type="button" className="btn primary" disabled={!target || (target.curriculum_track_id || '') === track || !listing.data} onClick={() => void save('assign')}>선택한 기수에 연결</button>
      </div>}
      {message && <p role="status">{message}</p>}
    </fieldset>
  );
}
