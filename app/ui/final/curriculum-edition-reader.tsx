'use client';
import Link from 'next/link';
import './curriculum-edition-reader.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { editionUrl, type EditionLesson, type EditionSummary } from '@/lib/curriculum-editions';
import type { ReviewContent } from '@/lib/staff-curriculum-review';
import { useReviewRead } from './use-review-read';
import { EditionLessonQuestion } from './edition-lesson-question';
import { ReviewBody } from './staff-curriculum-review';

function dayLabel(lesson: EditionLesson) {
  return lesson.week_number === 0 ? '0주차 OT' : lesson.day_number + '일차';
}

export function CurriculumEditionReader({ enrollment }: { enrollment: string }) {
  const list = useReviewRead<{ editions: EditionSummary[] }>(editionUrl(enrollment));
  const [choice, choose] = useState('');
  const [changesOnly, setChangesOnly] = useState(false);
  const [openGuide, setOpenGuide] = useState(false);
  const [selected, select] = useState('');
  const editions = list.data?.editions || [];
  const edition = editions.find((e) => e.id === choice) || editions.find((e) => !e.baseline) || editions[0];
  const outline = useReviewRead<{ lessons: EditionLesson[] }>(
    edition ? editionUrl(enrollment, edition.id) : '',
  );
  const lessons = outline.data?.lessons || [];
  const lesson = lessons.find((l) => l.lesson_id === selected);
  const body = useReviewRead<ReviewContent & { firstChangedBlock?: string }>(
    edition && lesson ? editionUrl(enrollment, edition.id, lesson.lesson_id) : '',
  );
  const failure = [list, outline, body].find((r) => r.error);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastOpened = useRef('');
  const index = lessons.findIndex((l) => l.lesson_id === selected);
  useLayoutEffect(() => {
    if (!selected || !heading.current) return;
    heading.current.focus({ preventScroll: true });
    heading.current.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [selected]);
  function openLesson(id: string, showChanges = false) {
    setOpenGuide(showChanges);
    lastOpened.current = id;
    select(id);
  }
  function navigation(position: string) {
    return (
      <nav className="edition-navigation" aria-label={position + ' 수업 이동'}>
        <button className="btn" disabled={index <= 0} onClick={() => openLesson(lessons[index - 1].lesson_id)}>← 이전 수업</button>
        <button className="btn" disabled={index + 1 >= lessons.length} onClick={() => openLesson(lessons[index + 1].lesson_id)}>다음 수업 →</button>
      </nav>
    );
  }
  return (
    <main className="edu-front edition-reader">
      <Link className="btn small" href="/my">
        ← 내 학습으로 돌아가기
      </Link>
      <h1>기수별 커리큘럼</h1>
      {failure && (
        <p role="alert">
          {failure.error}{' '}
          <button className="btn" onClick={failure.retry}>
            다시 확인
          </button>
        </p>
      )}
      {!list.data && !list.error && <p role="status">열람할 수 있는 판을 확인하고 있습니다.</p>}
      {list.data && !edition && <p>이 수강권에 공개된 판이 없습니다.</p>}
      {edition && (
        <>
          <label className="field">
            열람할 판
            <select
              value={edition.id}
              onChange={(e) => {
                lastOpened.current = '';
                setChangesOnly(false);
                choose(e.target.value);
                select('');
              }}
            >
              {editions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} · {v.baseline ? '내 기수 기본판' : '참고 열람'}
                </option>
              ))}
            </select>
          </label>
          <p className="meta">참고 열람 중에는 내 수업의 답변·진도·이어보기 위치가 유지됩니다.</p>
          {!outline.data && !outline.error && <p role="status">수업 목록을 불러오고 있습니다.</p>}
          {!lesson && outline.data && (
            <>
              {edition.notice_title && (
                <section className="edition-notice">
                  <h2>{edition.notice_title}</h2>
                  <p>{edition.notice_body}</p>
                </section>
              )}
              <h2>수업 목록</h2>
              {lessons.some(l => l.summary || l.keep_work || l.apply_steps) && (
                <button className="btn small" aria-pressed={changesOnly} onClick={() => setChangesOnly(!changesOnly)}>
                  {changesOnly ? '전체 수업 보기' : '달라진 내용 보기'}
                </button>
              )}
              {lessons.length === 0 && <p>현재 열람할 수 있는 수업이 없습니다.</p>}
              <ol className="edition-outline">
                {lessons.filter(l => !changesOnly || l.summary || l.keep_work || l.apply_steps).map((l) => (
                  <li key={l.lesson_id}>
                    <span>{dayLabel(l)} · {l.title}</span>
                    <button className="btn small" aria-label={dayLabel(l) + ' · ' + l.title + (changesOnly ? ' 바뀐 내용 열기' : ' 열기')}
                      ref={(node) => { if (node && l.lesson_id === lastOpened.current) node.focus(); }}
                      onClick={() => openLesson(l.lesson_id, changesOnly)}>{changesOnly ? '바뀐 내용 열기' : '열기'}</button>
                  </li>
                ))}
              </ol>
            </>
          )}
          {lesson && (
            <section key={lesson.lesson_id}>
              <button className="btn small" onClick={() => select('')}>
                ← 수업 목록
              </button>
              <h2 ref={heading} tabIndex={-1} className="edition-lesson-title">
                {dayLabel(lesson)} · {lesson.title}
              </h2>
              {navigation('상단')}
              {(lesson.summary || lesson.keep_work || lesson.apply_steps) && (
                <details className="edition-guide" open={openGuide} onToggle={(event) => setOpenGuide(event.currentTarget.open)}>
                  <summary>무엇이 바뀌었고, 전에 하던 작업은 어떻게 이어가나요?</summary>
                  {lesson.summary && <><h3>바뀐 내용</h3><p>{lesson.summary}</p></>}
                  {lesson.keep_work && <><h3>그대로 써도 되는 것</h3><p>{lesson.keep_work}</p></>}
                  {lesson.apply_steps && <><h3>이어서 할 일</h3><p>{lesson.apply_steps}</p></>}
                </details>
              )}
              {body.data?.firstChangedBlock && (
                <a className="btn" href={'#lesson-block-' + body.data.firstChangedBlock}>
                  첫 변경 지점으로 이동
                </a>
              )}
              {body.data ? (
                <ReviewBody
                  content={body.data}
                  cohort=""
                  lesson={lesson.lesson_id}
                  student={false}
                  partner={false}
                  edition={{ id: edition.id, enrollment }}
                />
              ) : (
                !body.error && <p role="status">수업을 불러오고 있습니다.</p>
              )}
              {navigation('하단')}
              {body.data && <EditionLessonQuestion enrollmentId={enrollment} editionId={edition.id}
                lessonId={lesson.lesson_id} label={edition.title + ' · ' + dayLabel(lesson) + ' · ' + lesson.title} />}
            </section>
          )}
        </>
      )}
    </main>
  );
}
