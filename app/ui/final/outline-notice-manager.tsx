'use client';
import { useState } from 'react';
import type { ManagedNotice } from '@/lib/curriculum-outline-notice';
import type { Row } from '@/lib/platform';
import { curriculumDayNumbers } from '@/lib/curriculum-days';
import { useReviewRead } from './use-review-read';
import './outline-notices.css';

type Option = { id: string; label: string };
const endpoint = '/api/admin/outline-notices';
export function OutlineNoticeManager({
  cohorts,
  lessons,
  weeks,
  data,
}: {
  cohorts: Row[];
  lessons: Row[];
  weeks: Row[];
  data: Record<string, Row[]>;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState('');
  const cohort = cohorts.some((c) => c.id === chosen) ? chosen : cohorts[0]?.id;
  const days = open ? curriculumDayNumbers(data) : new Map<string, number>();
  const locations = !open
    ? []
    : weeks.flatMap((w) =>
        lessons
          .filter((l) => l.week_id === w.id)
          .map((l) => ({
            id: l.id,
            label:
              w.week_number +
              '주차 · ' +
              (days.get(l.id) ?? l.day_number) +
              '일차 · ' +
              l.title,
          })),
      );
  return (
    <details
      className="curriculum-copy-disclosure"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>목차 공지·필독글 관리</summary>
      {open && (
        <div className="outline-notice-manager">
          <label className="field">
            공지할 기수
            <select
              value={cohort || ''}
              onChange={(e) => setChosen(e.target.value)}
            >
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {String(c.name)}
                </option>
              ))}
            </select>
          </label>
          {cohort && locations.length ? (
            <NoticeEditor key={cohort} cohort={cohort} locations={locations} />
          ) : (
            <p>기수와 수업을 등록하면 공지를 추가할 수 있습니다.</p>
          )}
        </div>
      )}
    </details>
  );
}
function NoticeEditor({
  cohort,
  locations,
}: {
  cohort: string;
  locations: Option[];
}) {
  const list = useReviewRead<{ notices: ManagedNotice[] }>(
    endpoint + '?cohort=' + encodeURIComponent(cohort),
  );
  const [draft, setDraft] = useState<ManagedNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, cohort }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '저장하지 못했습니다.');
      setDraft(null);
      setMessage('저장했습니다.');
      list.retry();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '연결을 확인해 주세요.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {list.error && (
        <p role="alert">
          {list.error}{' '}
          <button type="button" onClick={list.retry}>
            다시 불러오기
          </button>
        </p>
      )}
      {list.data && !draft && (
        <>
          {list.data.notices.map((n) => (
            <button
              type="button"
              key={n.id}
              className="btn"
              onClick={() => {
                setDraft(n);
                setMessage('');
              }}
            >
              {n.published ? '공개' : '비공개'} ·{' '}
              {n.kind === 'required' ? '필독' : '공지'} · {n.title}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMessage('');
              setDraft({
                id: crypto.randomUUID(),
                kind: 'notice',
                lesson_id: locations[0].id,
                placement: 'after',
                title: '',
                body: '',
                published: false,
                version: 0,
              });
            }}
          >
            공지·필독글 추가
          </button>
        </>
      )}
      {draft && (
        <fieldset className="outline-notice-manager" disabled={busy}>
          <legend>{draft.version ? '공지 수정' : '새 공지'}</legend>
          <label className="field">
            기준 수업
            <select
              value={draft.lesson_id}
              onChange={(e) =>
                setDraft({ ...draft, lesson_id: e.target.value })
              }
            >
              {!locations.some((l) => l.id === draft.lesson_id) && (
                <option value={draft.lesson_id}>보관된 수업</option>
              )}
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            표시 위치
            <select value={draft.placement ?? 'after'} onChange={(e) =>
              setDraft({ ...draft, placement: e.target.value === 'before' ? 'before' : 'after' })
            }>
              <option value="before">수업 바로 앞</option>
              <option value="after">수업 바로 뒤</option>
            </select>
          </label>
          <label className="field">
            종류
            <select
              value={draft.kind}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  kind: e.target.value === 'required' ? 'required' : 'notice',
                })
              }
            >
              <option value="notice">공지</option>
              <option value="required">필독</option>
            </select>
          </label>
          <label className="field">
            제목
            <input
              value={draft.title}
              maxLength={160}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label className="field">
            본문
            <textarea
              value={draft.body}
              maxLength={6000}
              rows={5}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.published}
              onChange={(e) =>
                setDraft({ ...draft, published: e.target.checked })
              }
            />{' '}
            이 수업을 열 수 있는 수강생에게 공개
          </label>
          <div>
            <button
              type="button"
              className="btn primary"
              disabled={!draft.title.trim() || !draft.body.trim()}
              onClick={save}
            >
              저장
            </button>{' '}
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft(null);
                setMessage('');
                list.retry();
              }}
            >
              취소
            </button>
          </div>
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}
