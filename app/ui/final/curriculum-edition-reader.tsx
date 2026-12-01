'use client';
import Link from 'next/link';
import './curriculum-edition-reader.css';
import { useState } from 'react';
import { editionUrl, type EditionLesson, type EditionSummary } from '@/lib/curriculum-editions';
import type { ReviewContent } from '@/lib/staff-curriculum-review';
import { useReviewRead } from './use-review-read';
import { ReviewBody } from './staff-curriculum-review';

export function CurriculumEditionReader({ enrollment }: { enrollment: string }) {
  const list = useReviewRead<{ editions: EditionSummary[] }>(editionUrl(enrollment));
  const [choice, choose] = useState('');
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
  const comparison = lessons.filter((l) => l.summary);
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
              {comparison.length > 0 && (
                <section>
                  <h2>달라진 수업 {comparison.length}개</h2>
                  {comparison.map((l) => (
                    <section className="edition-change" key={l.lesson_id}>
                      <h3>
                        {l.day_number}일차 · {l.title}
                      </h3>
                      <p>{l.summary}</p>
                      <p>
                        <b>그대로 쓰는 것</b> · {l.keep_work}
                      </p>
                      <p style={{ whiteSpace: 'pre-line' }}>
                        <b>적용 순서</b> · {l.apply_steps}
                      </p>
                      <button className="btn" onClick={() => select(l.lesson_id)}>
                        바뀐 수업 열기
                      </button>
                    </section>
                  ))}
                </section>
              )}
              <details open={edition.baseline}>
                <summary>전체 수업 {lessons.length}개</summary>
                <ul>
                  {lessons.map((l) => (
                    <li key={l.lesson_id}>
                      <button className="btn small" onClick={() => select(l.lesson_id)}>
                        {l.week_number}주차 · {l.day_number}일차 · {l.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          {lesson && (
            <section key={lesson.lesson_id}>
              <button className="btn small" onClick={() => select('')}>
                ← 변경 목록
              </button>
              <h2>
                {lesson.day_number}일차 · {lesson.title}
              </h2>
              {lesson.apply_steps && (
                <p className="notice" style={{ whiteSpace: 'pre-line' }}>
                  내 작업에 적용하기 · {lesson.apply_steps}
                </p>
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
            </section>
          )}
        </>
      )}
    </main>
  );
}
