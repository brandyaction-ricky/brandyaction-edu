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
type Opening = { mode: '' | 'now' | 'scheduled'; at: string };
const unselected: Opening = { mode: '', at: '' };
function readyToOpen(opening: Opening = unselected) {
  return opening.mode === 'now' ||
    (opening.mode === 'scheduled' && Number.isFinite(Date.parse(opening.at + '+09:00')));
}
function OpeningFields({ name, value = unselected, onChange }: {
  name: string; value?: Opening; onChange: (value: Opening) => void;
}) {
  return <>
    <label className="field">{name} 공개 방식
      <select value={value.mode} onChange={event => {
        const mode = event.currentTarget.value;
        if (mode === '' || mode === 'now' || mode === 'scheduled') onChange({ ...value, mode });
      }}>
        <option value="">공개 방식을 선택하세요</option>
        <option value="now">바로 공개</option>
        <option value="scheduled">날짜 지정</option>
      </select>
    </label>
    {value.mode === 'scheduled' && <label className="field">{name} 공개 시간 (한국시간)
      <input type="datetime-local" required value={value.at}
        onInput={event => onChange({ ...value, at: event.currentTarget.value })}
        onBlur={event => { if (event.currentTarget.value !== value.at) onChange({ ...value, at: event.currentTarget.value }); }}
        onChange={event => onChange({ ...value, at: event.currentTarget.value })} />
    </label>}
  </>;
}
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
  const [opening, setOpening] = useState<Opening>(unselected);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const current = edition.edu_curriculum_edition_audiences.find((a) => a.cohort_id === cohort);
  function selectCohort(id: string) {
    setCohort(id);
    setMessage('');
    const audience = edition.edu_curriculum_edition_audiences.find(
      (a) => a.cohort_id === id,
    );
    const opens = audience?.available_from;
    setOpening(opens ? { mode:'scheduled', at:new Date(Date.parse(opens) + 9 * 3600000).toISOString().slice(0,16) } : {mode:audience ? 'now' : '', at:''});
  }
  async function save() {
    if (busy || !cohort || !readyToOpen(opening)) return;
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
          opens: opening.mode === 'scheduled' ? new Date(opening.at + '+09:00').toISOString() : null,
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
          공개할 기수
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
            <OpeningFields name={text(cohorts.find(c => c.id === cohort), 'name')} value={opening} onChange={setOpening} />
            <button type="button" className="btn" disabled={!readyToOpen(opening)} onClick={() => void save()}>
              {opening.mode === 'now' ? '이 기수에 즉시 공개' : '공개 예약 저장'}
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
  active = true,
}: {
  course: string;
  data: Record<string, Row[]>;
  active?: boolean;
}) {
  const [action, setAction] = useState<'share' | 'schedule' | 'archive'>('share');
  const [source, setSource] = useState('');
  const [audience, setAudience] = useState<string[]>([]);
  const [openings, setOpenings] = useState<Record<string, Opening>>({});
  const baseline = action === 'archive';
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
    active ? endpoint + '?course=' + course : '',
    true,
  );
  const cohorts = (data.cohorts || []).filter((c) => c.course_id === course && !c.archived_at);
  const visible = (data.curriculum_lessons || []).filter((l) => cohortLessonVisible(data, source, l));
  const picked = notes.find((n) => n.lesson === selected);
  const draft = useReviewRead<{ draft: { id: string; title: string; updated: string } | null }>(
    active && picked ? endpoint + '?' + new URLSearchParams({ course, lesson: selected }) : '',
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
      (audience.length && audience.every(id => readyToOpen(openings[id])) &&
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
              .filter(id => openings[id]?.mode === 'scheduled')
              .map((id) => [id, new Date(openings[id].at + '+09:00').toISOString()]),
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
          ? '현재 수업 내용을 보관했습니다.'
          : Object.keys(payload.schedule).length
            ? '기수별 공개 일정을 저장했습니다.'
            : '선택한 기수에 새 내용을 공유했습니다.',
      );
      setNotes([]);
      select('');
      setTitle('');
      setNoticeTitle('');
      setNoticeBody('');
      setAudience([]);
      setOpenings({});
      request.current = null;
      listing.retry();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '발행 결과를 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="curriculum-task-form" aria-label="변경 내용 공유">
      <label className="field">할 일
        <select disabled={busy} value={action} onChange={e => {
          const value = e.target.value;
          if (value === 'share' || value === 'schedule' || value === 'archive') setAction(value);
          setNotice('');
        }}>
          <option value="share">다른 기수에 새 수업 공유하기</option>
          <option value="schedule">이미 공유한 수업의 공개 일정 관리</option>
          <option value="archive">현재 수업 내용 보관하기</option>
        </select>
      </label>
      {action !== 'schedule' && <fieldset disabled={busy} className="curriculum-task-fields">
          <p className="curriculum-task-help">{baseline ? '선택한 기수의 현재 공개 수업을 보관합니다.' : '기존 기수는 원래 수업을 계속 진행하고, 공유한 내용은 따로 열어 봅니다.'}</p>
          <label className="field">
            {baseline ? '보관할 기수' : '공유할 수업이 있는 기수'}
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
          {source && <>
          <label className="field">
            학생에게 보일 제목
            <input maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <details>
            <summary>공지 추가 (선택)</summary>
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
          </details>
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
            <p>수강생은 기존 수업과 진도를 그대로 이용합니다.</p>
          ) : (
            <>
              {listing.data?.editions.some(v => v.source_cohort_id === source && !v.baseline) && <label className="field">
                내용을 가져올 수업
                <select value={parent} onChange={(e) => setParent(e.target.value)}>
                  <option value="">선택한 기수의 현재 수업</option>
                  {listing.data?.editions
                    .filter((v) => v.source_cohort_id === source && !v.baseline)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                </select>
              </label>}
              <fieldset>
                <legend>새 내용을 볼 기수</legend>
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
                      <OpeningFields name={text(c, 'name')} value={openings[c.id]}
                        onChange={opening => setOpenings(previous => ({ ...previous, [c.id]: opening }))} />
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
                      공유 내용에 포함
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
                <p>변경 안내 {notes.length}개 · 다른 작업은 선택한 수업 내용을 유지합니다.</p>
              )}
            </>
          )}
          {!baseline && audience.length > 0 && (
            <p className="notice">
              처음 공유받는 기수는 현재 수업도 다시 볼 수 있습니다. 그 기수에 없던 수업은 변경 안내를 작성하면 함께 열립니다.
            </p>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!complete || busy}
            onClick={() => void publish()}
          >
            {busy ? '처리 중…' : baseline ? '현재 수업 보관' : audience.some(id => openings[id]?.mode === 'scheduled') ? '공개 일정 저장' : '선택한 기수에 공유'}
          </button>
          </>}
        </fieldset>}
        {notice && <p role="status">{notice}</p>}
          {listing.error && (
            <p role="alert">
              공유한 수업 목록을 불러오지 못했습니다.{' '}
              <button type="button" onClick={listing.retry}>
                다시 확인
              </button>
            </p>
          )}
          {action === 'schedule' && listing.data?.editions.length === 0 && <p>아직 보관하거나 공유한 수업이 없습니다.</p>}
          {action === 'schedule' && Boolean(listing.data?.editions.length) && (
            <section aria-label="공유한 수업과 공개 일정">
              <ul>
                {listing.data!.editions.map((v) => (
                  <li key={v.id}>
                    {v.title} · {v.baseline ? '보관된 수업' : '공유한 수업'} ·{' '}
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
            </section>
          )}
    </section>
  );
}
