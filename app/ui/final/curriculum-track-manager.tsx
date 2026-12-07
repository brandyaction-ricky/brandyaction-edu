'use client';
import { useRef, useState } from 'react';
import type { Row } from '@/lib/platform';
import { useReviewRead } from './use-review-read';

type Choice = { id: string; title: string };
const endpoint = '/api/admin/curriculum-tracks';

export function CurriculumTrackManager({
  course,
  cohorts,
  track,
  onSelect,
  onSaved,
  disabled,
}: {
  course: string;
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const retry = useRef({ key: '', id: '' });
  const target = cohorts.find((c) => c.id === cohort);
  const trackTitle = (id: unknown) =>
    listing.data?.tracks.find((t) => t.id === id)?.title || '기존 커리큘럼';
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
        listing.retry();
        onSelect(retry.current.id);
        retry.current.key = '';
        setMessage('새 정규판을 만들었습니다. 아래 목차에서 수업을 편집하세요.');
      } else setMessage('기수의 정규판을 지정했습니다.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="adm-box" disabled={disabled || busy}>
      <legend>정규 커리큘럼</legend>
      <label className="field">
        편집할 정규판
        <select
          value={track}
          onChange={(e) => {
            setEdition('');
            setMessage('');
            onSelect(e.target.value);
          }}
        >
          <option value="">기존 커리큘럼</option>
          {listing.data?.tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </label>
      {listing.error && (
        <p role="alert">
          {listing.error}{' '}
          <button type="button" onClick={listing.retry}>
            다시 불러오기
          </button>
        </p>
      )}
      <details>
        <summary>새 정규판 만들기</summary>
        <label className="field">
          복사할 내용
          <select value={edition} onChange={(e) => setEdition(e.target.value)}>
            <option value="">선택한 정규판의 현재 수업</option>
            {listing.data?.editions
              .filter((e) => (e.source_track_id || '') === track)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          새 판 이름
          <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button
          type="button"
          className="btn"
          disabled={!title.trim() || !listing.data}
          onClick={() => void save('copy')}
        >
          복사해서 편집하기
        </button>
      </details>
      <details>
        <summary>기수에 정규판 지정</summary>
        <label className="field">
          적용할 기수
          <select
            value={cohort}
            onChange={(e) => {
              setCohort(e.target.value);
              setMessage('');
            }}
          >
            <option value="">기수 선택</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {String(c.name)} · {trackTitle(c.curriculum_track_id)}
              </option>
            ))}
          </select>
        </label>
        {target && (
          <p>
            {String(target.name)}에 ‘{trackTitle(track)}’의 공개 수업을 연결합니다. 수강권 발급 전에
            지정할 수 있습니다.
          </p>
        )}
        <button
          type="button"
          className="btn"
          disabled={!target || (target.curriculum_track_id || '') === track || !listing.data}
          onClick={() => void save('assign')}
        >
          이 기수에 정규판 적용
        </button>
      </details>
      {message && <p role="status">{message}</p>}
    </fieldset>
  );
}
