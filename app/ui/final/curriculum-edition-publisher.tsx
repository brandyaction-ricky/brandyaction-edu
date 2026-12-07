'use client';
import { useRef, useState } from 'react';
import { cohortLessonVisible } from '@/lib/cohort-curriculum-visibility';
import { curriculumDay } from '@/lib/curriculum-days';
import { text, type Row } from '@/lib/platform';
import type { EditionNote, EditionSummary } from '@/lib/curriculum-editions';
import { useReviewRead } from './use-review-read';

const endpoint = '/api/admin/curriculum-editions';
type Published = EditionSummary & {
  source_cohort_id: string;
  edu_curriculum_edition_audiences: { cohort_id: string; available_from: string | null }[];
};
function ReferenceOpening({
  edition,
  cohorts,
  refresh,
}: {
  edition: Published;
  cohorts: Row[];
  refresh: () => void;
}) {
  const [cohort, setCohort] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const current = edition.edu_curriculum_edition_audiences.find((a) => a.cohort_id === cohort);
  function selectCohort(id: string) {
    setCohort(id);
    setMessage('');
    const opens = edition.edu_curriculum_edition_audiences.find(
      (a) => a.cohort_id === id,
    )?.available_from;
    setTime(opens ? new Date(Date.parse(opens) + 9 * 3600000).toISOString().slice(0, 16) : '');
  }
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      const result = await fetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          edition: edition.id,
          cohort,
          assigned: Boolean(current),
          expected: current?.available_from || null,
          opens: time ? new Date(time + '+09:00').toISOString() : null,
        }),
      });
      const body = await result.json();
      if (!result.ok) {
        if (result.status === 409) {
          selectCohort('');
          refresh();
        }
        throw new Error(body.error);
      }
      setMessage('공개 일정을 저장했습니다.');
      refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '공개 일정을 다시 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>기수 추가·공개 일정 변경</summary>
      <fieldset disabled={busy}>
        <label className="field">
          참고판을 열람할 기수
          <select value={cohort} onChange={(e) => selectCohort(e.target.value)}>
            <option value="">기수 선택</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {text(c, 'name')}
              </option>
            ))}
          </select>
        </label>
        {cohort && (
          <>
            <label className="field">
              공개 시간 (한국시간, 비우면 즉시 공개)
              <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <button type="button" className="btn" onClick={() => void save()}>
              {time ? '공개 예약 저장' : '이 기수에 즉시 공개'}
            </button>
          </>
        )}
      </fieldset>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
const emptyNote = (lesson: string): EditionNote => ({ lesson, summary: '', keep: '', steps: '' });
export function CurriculumEditionPublisher({
  course,
  data,
}: {
  course: string;
  data: Record<string, Row[]>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [source, setSource] = useState('');
  const [audience, setAudience] = useState<string[]>([]);
  const [times, setTimes] = useState<Record<string, string>>({});
  const [baseline, setBaseline] = useState(false);
  const [parent, setParent] = useState('');
  const [title, setTitle] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [selected, select] = useState('');
  const [notes, setNotes] = useState<EditionNote[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef<{ key: string; id: string } | null>(null);
  const listing = useReviewRead<{ editions: Published[] }>(
    expanded ? endpoint + '?course=' + course : '',
    true,
  );
  const cohorts = (data.cohorts || []).filter((c) => c.course_id === course && !c.archived_at);
  const visible = (data.curriculum_lessons || []).filter((l) => cohortLessonVisible(data, source, l));
  const picked = notes.find((n) => n.lesson === selected);
  const draft = useReviewRead<{ draft: { id: string; title: string; updated: string } | null }>(
    expanded && picked ? endpoint + '?' + new URLSearchParams({ course, lesson: selected }) : '',
  );
  function change(next: Partial<EditionNote>) {
    setNotes((previous) => previous.map((n) => (n.lesson === selected ? { ...n, ...next } : n)));
    setNotice('');
  }
  const complete = Boolean(
    source &&
    title.trim() &&
    Boolean(noticeTitle.trim()) === Boolean(noticeBody.trim()) &&
    visible.length &&
    (baseline ||
      (audience.length &&
        notes.length &&
        notes.every((n) => n.summary.trim() && n.keep.trim() && n.steps.trim()))),
  );
  async function publish() {
    if (!complete || busy) return;
    const payload = {
      parent: baseline ? null : parent || null,
      schedule: baseline
        ? {}
        : Object.fromEntries(
            audience
              .filter((id) => times[id])
              .map((id) => [id, new Date(times[id] + '+09:00').toISOString()]),
          ),
      source,
      title: title.trim(),
      noticeTitle: noticeTitle.trim(),
      noticeBody: noticeBody.trim(),
      audience: baseline ? [source] : audience,
      baseline,
      notes: baseline ? [] : notes,
    };
    const key = JSON.stringify(payload);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, id: request.current.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '발행하지 못했습니다.');
      setNotice(
        baseline
          ? '현재 공개본을 기본판으로 고정했습니다.'
          : Object.keys(payload.schedule).length
            ? '기수별 공개 일정을 저장했습니다.'
            : '선택한 기수에 참고판을 공개했습니다.',
      );
      setNotes([]);
      select('');
      setTitle('');
      setNoticeTitle('');
      setNoticeBody('');
      setAudience([]);
      setTimes({});
      request.current = null;
      listing.retry();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '발행 결과를 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>기수별 커리큘럼 판 관리</summary>
      {expanded && (
        <fieldset className="adm-box" disabled={busy}>
          <legend>커리큘럼 발행</legend>
          <label className="field">
            발행 방식
            <select
              value={baseline ? 'base' : 'reference'}
              onChange={(e) => {
                setBaseline(e.target.value === 'base');
                setNotice('');
              }}
            >
              <option value="reference">새 참고판 공개</option>
              <option value="base">현재 수업을 기수 기본판으로 고정</option>
            </select>
          </label>
          <label className="field">
            기준 기수
            <select
              value={source}
              onChange={(e) => {
                setParent('');
                setSource(e.target.value);
                select('');
                setNotes([]);
                setNotice('');
              }}
            >
              <option value="">선택하세요</option>
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {text(c, 'name')}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            수강생에게 보일 판 이름
            <input maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <fieldset>
            <legend>판 공지 (선택)</legend>
            <label className="field">
              공지 제목
              <input
                maxLength={160}
                value={noticeTitle}
                required={Boolean(noticeBody.trim())}
                onChange={(e) => setNoticeTitle(e.target.value)}
              />
            </label>
            <label className="field">
              공지 본문
              <textarea
                rows={6}
                maxLength={6000}
                value={noticeBody}
                required={Boolean(noticeTitle.trim())}
                onChange={(e) => setNoticeBody(e.target.value)}
              />
            </label>
            {Boolean(noticeTitle.trim()) !== Boolean(noticeBody.trim()) && (
              <p>공지 제목과 본문을 함께 입력해 주세요.</p>
            )}
          </fieldset>
          {source && (
            <p>
              {text(
                cohorts.find((c) => c.id === source),
                'name',
              )}
              의 공개 수업 {visible.length}개가 포함됩니다.
            </p>
          )}
          {baseline ? (
            <p>현재 수업과 진도를 계속 사용합니다. 고정한 본문을 바꾸려면 새 참고판으로 발행하세요.</p>
          ) : (
            <>
              <label className="field">
                이어 편집할 판
                <select value={parent} onChange={(e) => setParent(e.target.value)}>
                  <option value="">기준 기수의 현재 공개본</option>
                  {listing.data?.editions
                    .filter((v) => v.source_cohort_id === source && !v.baseline)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                </select>
              </label>
              <fieldset>
                <legend>참고 열람을 허용할 기수</legend>
                {cohorts.map((c) => (
                  <div key={c.id}>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={audience.includes(c.id)}
                        onChange={(e) =>
                          setAudience(
                            e.target.checked
                              ? [...audience, c.id]
                              : audience.filter((id) => id !== c.id),
                          )
                        }
                      />
                      {text(c, 'name')}
                    </label>
                    {audience.includes(c.id) && (
                      <label className="field">
                        {text(c, 'name')} 공개 시간 (한국시간, 비우면 즉시 공개)
                        <input
                          type="datetime-local"
                          value={times[c.id] || ''}
                          onChange={(e) => setTimes({ ...times, [c.id]: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                ))}
              </fieldset>
              <label className="field">
                변경 안내를 작성할 수업
                <select
                  value={selected}
                  onChange={(e) => {
                    const id = e.target.value;
                    select(id);
                    if (id && !notes.some((n) => n.lesson === id)) setNotes([...notes, emptyNote(id)]);
                  }}
                >
                  <option value="">수업 선택</option>
                  {visible.map((l) => (
                    <option key={l.id} value={l.id}>
                      {curriculumDay(data, l)}일차 · {text(l, 'title')}
                      {notes.some((n) => n.lesson === l.id) ? ' · 안내 작성 중' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {picked && (
                <>
                  <p>
                    기본은 게시된 본문입니다. 새 본문은 수업 편집기에서 초안으로 저장한 후 이곳에서
                    선택하세요.
                  </p>
                  {draft.error && (
                    <p role="alert">
                      {draft.error}{' '}
                      <button type="button" className="btn" onClick={draft.retry}>
                        다시 확인
                      </button>
                    </p>
                  )}
                  {draft.data?.draft && (
                    <label>
                      <input
                        type="checkbox"
                        checked={picked.authorRevision === draft.data.draft.id}
                        onChange={(e) =>
                          change({
                            authorRevision: e.target.checked ? draft.data!.draft!.id : undefined,
                          })
                        }
                      />{' '}
                      ‘{draft.data.draft.title}’ 저장본({draft.data.draft.updated.slice(0, 10)})을 이
                      참고판에 게시
                    </label>
                  )}
                  <label className="field">
                    무엇이 바뀌었나요?
                    <textarea
                      value={picked.summary}
                      maxLength={2000}
                      onChange={(e) => change({ summary: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    기존 작업 중 그대로 쓸 수 있는 것
                    <textarea
                      value={picked.keep}
                      maxLength={2000}
                      onChange={(e) => change({ keep: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    바뀐 부분을 적용하는 순서
                    <textarea
                      value={picked.steps}
                      maxLength={4000}
                      onChange={(e) => change({ steps: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      setNotes(notes.filter((n) => n !== picked));
                      select('');
                    }}
                  >
                    이 수업 변경 안내 제외
                  </button>
                </>
              )}
              {notes.length > 0 && (
                <p>변경 안내 {notes.length}개 · 다른 작업은 선택한 판의 내용을 이어받습니다.</p>
              )}
            </>
          )}
          {!baseline && audience.length > 0 && (
            <p className="notice">
              처음 참고판을 받는 기수는 현재 공개 수업을 기본판으로 함께 고정합니다. 대상 기수 기본판에
              없는 수업은 변경 안내를 작성한 경우 참고판에서 열립니다.
            </p>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!complete || busy}
            onClick={() => void publish()}
          >
            {busy ? '처리 중…' : baseline ? '기본판 고정' : '선택한 기수에 참고판 공개'}
          </button>
          {notice && <p role="status">{notice}</p>}
          {listing.error && (
            <p role="alert">
              {listing.error}{' '}
              <button type="button" onClick={listing.retry}>
                다시 확인
              </button>
            </p>
          )}
          {Boolean(listing.data?.editions.length) && (
            <details>
              <summary>발행한 판</summary>
              <ul>
                {listing.data!.editions.map((v) => (
                  <li key={v.id}>
                    {v.title} · {v.baseline ? '기본판' : '참고판'} ·{' '}
                    {v.edu_curriculum_edition_audiences
                      .map((a) =>
                        [
                          text(
                            cohorts.find((c) => c.id === a.cohort_id),
                            'name',
                          ),
                          a.available_from
                            ? new Date(a.available_from).toLocaleString('ko-KR', {
                                timeZone: 'Asia/Seoul',
                              }) + ' 공개'
                            : '즉시 공개',
                        ].join(' · '),
                      )
                      .join(', ')}
                    {!v.baseline && (
                      <ReferenceOpening edition={v} cohorts={cohorts} refresh={listing.retry} />
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </fieldset>
      )}
    </details>
  );
}
