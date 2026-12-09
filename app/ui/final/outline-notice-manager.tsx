'use client';
import { NoticeBodyField } from './notice-body-field';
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
  lessonId,
}: {
  cohorts: Row[];
  lessons: Row[];
  weeks: Row[];
  data: Record<string, Row[]>;
  lessonId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState('');
  const cohort = cohorts.some((c) => c.id === chosen) ? chosen : cohorts.length === 1 ? cohorts[0].id : '';
  const [editing, setEditing] = useState(false);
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
      className={lessonId ? "lesson-order-notices field wide" : "curriculum-copy-disclosure"}
      onToggle={(e) => { if (e.currentTarget.open) setOpen(true); }}
    >
      <summary>{lessonId ? '이 수업 앞뒤에 공지·필독글 배치' : '목차 공지·필독글 관리'}</summary>
      {open && (
        <div className="outline-notice-manager">
          <p className="meta">공지·필독글은 일차와 진도에 포함되지 않습니다. 선택한 기수에서 기준 수업을 열 수 있는 수강생의 목차에 표시됩니다.</p>
          <label className="field">
            공지할 기수
            <select
              disabled={editing || !cohorts.length}
              value={cohort || ''}
              onChange={(e) => setChosen(e.target.value)}
            >
              {!cohort && <option value="">기수를 선택하세요</option>}
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {String(c.name)}
                </option>
              ))}
            </select>
          </label>
          {!cohorts.length && <p>이 커리큘럼에 연결된 기수가 없습니다.</p>}
          {cohort && locations.length > 0 && (
            <NoticeEditor course={String(cohorts.find(c=>c.id===cohort)?.course_id || '')} key={cohort} cohort={cohort} locations={locations} lessonId={lessonId} onEditing={setEditing} />
          )}
          {cohort && !locations.length && <p>수업을 등록하면 공지를 추가할 수 있습니다.</p>}
        </div>
      )}
    </details>
  );
}
function NoticeEditor({
  course, cohort,
  locations,
  lessonId,
  onEditing,
}: {
  course: string;
  cohort: string;
  locations: Option[];
  lessonId?: string;
  onEditing: (editing: boolean) => void;
}) {
  const list = useReviewRead<{ notices: ManagedNotice[] }>(
    endpoint + '?cohort=' + encodeURIComponent(cohort),
  );
  const [draft, setDraft] = useState<ManagedNotice | null>(null);
  const [uploading,setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    if (!draft || busy || uploading) return;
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
      onEditing(false);
      setMessage(lessonId && draft.lesson_id !== lessonId
        ? '선택한 기준 수업으로 공지를 옮겼습니다.'
        : '공지 설정을 저장했습니다.');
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
          {list.data.notices.filter(n => !lessonId || n.lesson_id === lessonId).map((n) => (
            <button
              type="button"
              key={n.id}
              className="btn"
              onClick={() => {
                onEditing(true);
                setDraft(n);
                setMessage('');
              }}
            >
              {lessonId && (n.placement === 'before' ? '수업 앞 · ' : '수업 뒤 · ')}{n.published ? '공개' : '비공개'} ·{' '}
              {n.kind === 'required' ? '필독' : '공지'} · {n.title}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMessage('');
              onEditing(true);
              setDraft({
                id: crypto.randomUUID(),
                kind: lessonId ? 'required' : 'notice',
                lesson_id: lessonId || locations[0].id,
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
          {lessonId && !draft.version ? <p>기준 수업 · {locations.find(l => l.id === lessonId)?.label}</p> : <label className="field">
            기준 수업
            <select
              value={draft.lesson_id || ''}
              onChange={(e) =>
                setDraft({ ...draft, week_id:null, lesson_id: e.target.value })
              }
            >
              {!locations.some((l) => l.id === draft.lesson_id) && (
                <option value={draft.lesson_id || ''}>{draft.week_id ? '주차 맨 위' : '보관된 수업'}</option>
              )}
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>}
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
              onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
              maxLength={160}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <NoticeBodyField uploading={uploading} course={course} disabled={busy} pending={setUploading} value={draft.body} change={body=>setDraft({...draft,body})}/>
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
              disabled={uploading || !draft.title.trim() || !draft.body.trim()}
              onClick={save}
            >
              저장
            </button>{' '}
            <button
              type="button"
              className="btn"
              disabled={uploading}
              onClick={() => {
                setDraft(null);
                onEditing(false);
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
