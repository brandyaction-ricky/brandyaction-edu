"use client";
import './classroom-surface.css';
import { Fragment } from 'react';
import { NoticeArticle, useNoticeSelection, OutlineNotices, useOutlineNotices } from './outline-notices';
import { legacyLessonUnlocked } from '@/lib/lesson-completion';
import { curriculumDay } from '@/lib/curriculum-days';
import { AlumniContents, AlumniReadingPosition } from './alumni-reading';
import { LearningProgress } from './learning-progress';
import { DiagnosisEntry } from './diagnosis-entry';
import {
  date,
  labels,
  number as num,
  safeUrl,
  text as t,
} from "@/lib/platform";
import { hasLearningAccess } from "@/lib/platform-rules";
import { isGraduate } from '@/lib/alumni-access';
import { cohortWeekVisible } from '@/lib/cohort-curriculum-visibility';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Play,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  LiveSchedule,
  MissionForm,
  type Data,
  type WorkflowSend,
} from "../learning-workflows";
import { enrollmentLessons, missionEntries } from "./enrollment-lessons";
import { LessonQuestions } from "./lesson-questions";
import { LessonText } from "./lesson-text";
import { LessonBlockSession } from './lesson-block-session';
import { useLessonProgression, type LessonGate } from './use-lesson-progression';
import { Badge, Empty, Heading, ResourceRow, Video } from "./primitives";
import { LessonTag } from './lesson-tag';
import { CourseReviewButton } from './product-reviews';

export function Classroom({
  path,
  data,
  pending,
  send,
  loading,
  missionId,
  progression: sharedProgression,
  room,
  blockLearningEnabled = process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true',
}: {
  path: string[];
  data: Data;
  pending: boolean;
  send: WorkflowSend;
  loading: boolean;
  missionId: string | null;
  blockLearningEnabled?: boolean;
  progression?: ReturnType<typeof useLessonProgression>;
  room?: { day: number; question: ReactNode; navigate: (lesson: string, mission?: string) => void; completed: () => void };
}) {
  const [navOpen, setNavOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const enrollmentPathId = path[1], lessonPathId = path[2];
  const ownProgression = useLessonProgression(path[1], blockLearningEnabled && !sharedProgression);
  const progression = sharedProgression ?? ownProgression;
  const navigationKey = progression.lessons?.map(item => `${item.lessonId}:${item.track}:${item.ongoing}`).join("|");
  // Center the selected item inside the list independently of the lesson links' scroll target.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const nav = navRef.current;
      const active = nav?.querySelector<HTMLElement>('.lesson-nav.active');
      if (!nav || !active || !nav.clientHeight) return;
      const list = nav.getBoundingClientRect(), item = active.getBoundingClientRect();
      if (item.top < list.top || item.bottom > list.bottom) {
        nav.scrollTop += item.top - list.top - Math.max(0, (nav.clientHeight - item.height) / 2);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [enrollmentPathId, lessonPathId, navOpen, loading, data, navigationKey]);
  // The route's #top can be processed while only the loading shell is mounted.
  const startLesson = useCallback((header: HTMLElement | null) => {
    if (header && !room && window.location.hash === '#top' && header.dataset.lesson === lessonPathId) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [lessonPathId, room]);
  const [practicedHere, setPracticedHere] = useState<string[]>([]);
  const [completedHere, setCompletedHere] = useState<string[]>([]);
  const enrollment = (data.enrollments || []).find(
    (e) => e.id === path[1] && hasLearningAccess(e),
  );
  const noticeSelection = useNoticeSelection();
  const notices = useOutlineNotices(enrollment?.id);
  const lessonNotices = (id: string, placement: 'before' | 'after', unlocked = true) => <OutlineNotices selection={noticeSelection} onOpen={() => setNavOpen(false)} placement={placement} notices={notices.data?.notices.filter(n => n.lesson_id===id && (unlocked || n.independent))}/>;
  const noticeError = notices.error && <button type="button" className="btn" onClick={notices.retry}>목차 공지 다시 불러오기</button>;
  if (!enrollment)
    return (
      <div className="wrap">
        <Empty
          title={
            loading
              ? "학습을 불러오고 있습니다."
              : "수강 권한을 확인할 수 없습니다."
          }
        />
        {!room && <Link className="btn mt24" href="/my/classes">
          내 클래스 보기
        </Link>}
      </div>
    );
  const course = (data.courses || []).find(
      (c) => c.id === enrollment.course_id,
    ),
    cohort = (data.cohorts || []).find((c) => c.id === enrollment.cohort_id);
  const graduate = isGraduate(enrollment, course, cohort);
  const weeks = (data.curriculum_weeks || [])
    .filter((w) => w.course_id === course?.id && cohortWeekVisible(data,String(enrollment.cohort_id),w))
    .sort((a, b) => num(a, "week_number") - num(b, "week_number"));
  const allLessons = enrollmentLessons(data, enrollment);
  const selectedId = allLessons.find(item => item.id === path[2])?.id || allLessons[0]?.id;
  const selectedGate = progression.lessons?.find(item => item.lessonId === selectedId);
  const lessonDay = (id: string, fallback: number) => progression.lessons?.find(item => item.lessonId === id)?.dayNumber ?? (allLessons.some(item => item.id === id) ? curriculumDay(data, allLessons.find(item => item.id === id)) : fallback);
  const group = (gate?: LessonGate) => gate?.ongoing ? 'ongoing' : gate?.track;
  const hasTracks = progression.lessons?.some(item => group(item) != null);
  const lessonLabel = (id: string, fallback: number) => progression.lessons?.find(item => item.lessonId === id)?.ongoing ? '지속 챌린지' : `DAY ${room && id === lessonPathId ? room.day : lessonDay(id, fallback)}`;
  const lessons = allLessons.filter(item => !hasTracks || !selectedGate || progression.lessons?.some(gate => gate.lessonId === item.id && group(gate) === group(selectedGate)))
      .sort((a, b) => selectedGate?.track ? (progression.lessons?.find(item => item.lessonId === a.id)?.dayNumber || 0) - (progression.lessons?.find(item => item.lessonId === b.id)?.dayNumber || 0) : 0),
    lesson = lessons.find((l) => l.id === path[2]) || lessons[0],
    content = (data.lesson_contents || []).find(
      (c) => c.lesson_id === lesson?.id,
    );
  const complete = (data.lesson_progress || []).filter(
      (p) => p.enrollment_id === enrollment.id && p.completed_at,
    );
  const completedIds = new Set([
    ...complete.map(p => String(p.lesson_id)),
    ...completedHere.filter(key => key.startsWith(`${enrollment.id}:`)).map(key => key.slice(enrollment.id.length + 1)),
  ]);
  const recorded = new Set(completedIds);
  const progressUnavailable = graduate && data.alumni_progress_unavailable?.some(row => row.id === enrollment.id);
  if (graduate) {
    for (const row of data.alumni_practice_lessons || []) {
      if (row.enrollment_id === enrollment.id) recorded.add(row.id);
    }
    for (const item of allLessons) {
      if (practicedHere.includes(`${enrollment.id}:${item.id}`)) recorded.add(item.id);
    }
  }
  if (graduate && !room && !allLessons.some(item => item.id === lessonPathId)) {
    return loading ? <p role="status">목차를 불러오고 있습니다.</p> : <AlumniContents recorded={recorded} notices={notices.data?.notices} retryNotice={noticeError} data={data} enrollment={enrollment} lessons={allLessons}/>;
  }
  const done = completedIds.has(String(lesson?.id)),
    current = lessons.findIndex((l) => l.id === lesson?.id);
  const preservedIds = new Set((data.preserved_lesson_access || []).map(row => String(row.lesson_id)));
  const canOpen = (id: string) => graduate || (blockLearningEnabled ? progression.lessons?.some(item => item.lessonId === id && item.isUnlocked) === true : legacyLessonUnlocked(allLessons, completedIds, id, preservedIds));
  const selectedNotice = notices.data?.notices.find(n => n.id === noticeSelection.selectedId &&
    (n.independent || !n.lesson_id || canOpen(n.lesson_id)));
  const entries = missionEntries(data, [enrollment]).filter(
      (x) => x.lesson?.id === lesson?.id,
    ),
    entry = entries.find((x) => x.mission.id === missionId) || (room && missionId ? undefined : entries[0]);
  const lessonHref =
    "/learn/" + enrollment.id + (lesson ? "/" + lesson.id : "");
  const lessonStartHref = (id: string) => `/learn/${enrollment.id}/${id}#top`;
  const legacyCompletion = lesson && !graduate && !selectedGate?.ongoing ? (
    <button
      className="btn dark"
      disabled={pending || done}
      onClick={() =>
        void send(
          {
            action: "progress",
            enrollmentId: enrollment.id,
            lessonId: lesson.id,
          },
          "학습을 완료했습니다.",
        ).catch(() => {})
      }
    >
      {done ? (
        <>
          <Check />
          학습 완료
        </>
      ) : (
        "학습 완료하기"
      )}
    </button>
  ) : null;
  if (room && (!lesson || lesson.id !== lessonPathId || !canOpen(lesson.id))) return <p role="status">{progression.error || selectedGate?.reason || (blockLearningEnabled && !progression.lessons ? "수업 개방 상태를 확인하고 있어요." : "이 수업은 아직 열 수 없습니다.")}{progression.error && <button className="btn" onClick={progression.reload}>다시 확인</button>}</p>;
  if (path[3] === "mission")
    return (
      <div className={room ? undefined : "account-bg"}>
        <div className={room ? undefined : "wrap pb64"}>
          <Heading
            title="미션 제출 · 피드백"
            description={[
              t(course, "title"),
              t(cohort, "name"),
              lessonLabel(String(lesson?.id), num(lesson, "day_number")),
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          {!room && <div className="breadcrumbs">
            <Link href="/my">마이페이지</Link>
            <span>/</span>
            <Link href="/my/missions">내 미션</Link>
            <span>/ 미션 상세</span>
          </div>}
          {room?.question}
          {entry ? (
            <div className="mission-guide">
              <div className="stack">
                {!graduate ? <MissionForm
                  key={entry.mission.id + ":" + t(entry.submission, "id")}
                  mission={entry.mission}
                  enrollment={enrollment}
                  submission={entry.submission}
                  draft={(data.edu_mission_drafts || []).find(
                    (d) =>
                      d.mission_id === entry.mission.id &&
                      d.enrollment_id === enrollment.id,
                  )}
                  pending={pending}
                  send={send}
                /> : <section className="panel pad mt32"><h2>{t(entry.mission, 'title')}</h2><p className="reading-copy mt16">{t(entry.mission, 'instructions')}</p><p className="meta mt16">졸업생 열람 모드 · 새 미션 제출은 종료되었습니다.</p>{entry.submission && <div className="mt24"><h3>마지막 제출 내용</h3>{Boolean((entry.submission.response as Record<string, unknown> | null)?.text) && <p className="reading-copy">{String((entry.submission.response as Record<string, unknown>).text)}</p>}{safeUrl((entry.submission.response as Record<string, unknown> | null)?.url) && <a className="link" href={safeUrl((entry.submission.response as Record<string, unknown>).url)} target="_blank" rel="noreferrer">제출한 결과물 링크</a>}{Boolean(entry.submission.reviewer_feedback) && <div className="notice mt16"><b>운영자 피드백</b><p>{t(entry.submission, 'reviewer_feedback')}</p></div>}</div>}</section>}
                {process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED === 'true' && lesson && <LessonQuestions enrollmentId={String(enrollment.id)} lessonId={String(lesson.id)} lessonTitle={t(lesson, "title")}/>}
                {room ? <button type="button" className="btn" onClick={() => room.navigate(lesson.id)}>수업 본문으로</button> : <Link className="link" href={lessonHref}>
                  <ArrowLeft />
                  학습실로
                </Link>}
              </div>
              <aside className="mission-meta">
                <h3>미션 안내</h3>
                <dl className="info-lines">
                  <div>
                    <dt>제출 형식</dt>
                    <dd>
                      {labels[t(entry.mission, "submission_type")] || "텍스트"}
                    </dd>
                  </div>
                  <div>
                    <dt>완료 기준</dt>
                    <dd>관리자 승인</dd>
                  </div>
                  <div>
                    <dt>현재 상태</dt>
                    <dd>
                      {entry.status === "draft"
                        ? "제출 전"
                        : labels[entry.status]}
                    </dd>
                  </div>
                </dl>
                <hr className="rule" />
                <h3>제출 기록</h3>
                <div className="mission-history">
                  {(data.mission_submissions || [])
                    .filter(
                      (s) =>
                        s.mission_id === entry.mission.id &&
                        s.enrollment_id === enrollment.id,
                    )
                    .sort(
                      (a, b) =>
                        num(b, "attempt_number") - num(a, "attempt_number"),
                    )
                    .map((s) => (
                      <div key={s.id}>
                        <b>
                          {num(s, "attempt_number")}차 제출 ·{" "}
                          {labels[t(s, "status")]}
                        </b>
                        <p>{date(s.submitted_at)}</p>
                        {Boolean(s.reviewer_feedback) && (
                          <p>{t(s, "reviewer_feedback")}</p>
                        )}
                      </div>
                    ))}
                  {!entry.submission && (
                    <p>
                      {graduate ? '제출 기록이 없습니다.' : '아직 제출 전입니다. 작성 중인 내용은 임시저장할 수 있습니다.'}
                    </p>
                  )}
                </div>
              </aside>
            </div>
          ) : (
            <Empty title="연결된 미션이 없습니다." />
          )}
        </div>
      </div>
    );
  return (
    <div className={room ? undefined : "learning-bg"}>
      <div className={room ? undefined : "wrap"}>
        {graduate && <details className="graduate-learning-notice"><summary>졸업생 모드 · 학습·질문 이용 안내</summary><p>최신 공개 커리큘럼을 보고 질문할 수 있습니다. {blockLearningEnabled && '개인 실습 입력·저장과 프롬프트 생성도 계속 이용할 수 있습니다. '}공식 미션 제출과 멘토 검수는 종료되었습니다.</p></details>}
        {!room && <><div className="learning-top">
          <div>
            <h1>{t(course, "title")}</h1>
            <p className="meta">
              {t(cohort, "name")} · {graduate ? "개인 학습" : `${completedIds.size}개 학습 완료`}
            </p>
          </div>
          <Link className="btn small" href="/my/classes">
            <ArrowLeft />내 클래스
          </Link>
        </div>
        {!graduate && <LiveSchedule data={data} cohortId={t(enrollment, "cohort_id")} />}
        <DiagnosisEntry key={enrollment.id} courseId={t(enrollment, 'course_id')}/>
        <button
          className="btn learning-mobile-toggle"
          aria-expanded={navOpen}
          aria-controls="classroom-lesson-list"
          onClick={() => setNavOpen(!navOpen)}
        >
          학습 목록
          <ChevronDown />
        </button>
        <a className="skip" href="#classroom-lesson-body" onClick={() => setNavOpen(false)}>학습 목차 건너뛰고 수업 본문으로 이동</a></>}
        <div className={room ? undefined : "learning-layout"}>
          {!room && <aside
            ref={navRef}
            id="classroom-lesson-list"
            className={"learning-nav " + (navOpen ? "open" : "")}
            aria-label="학습 목록"
          >
            {blockLearningEnabled && hasTracks && <nav aria-label="학습 종류">{(['daily', 'learning', 'ongoing', null] as const).map(track => {
              const first = progression.lessons?.filter(item => group(item) === track && allLessons.some(lesson => lesson.id === item.lessonId)).sort((a, b) => (a.dayNumber || 0) - (b.dayNumber || 0))[0];
              return first && <Link className="btn small mb16" key={track || 'legacy'} aria-current={group(selectedGate) === track ? 'page' : undefined} href={lessonStartHref(first.lessonId)}>{track === 'daily' ? '데일리 미션' : track === 'learning' ? '별도 학습' : track === 'ongoing' ? '지속 챌린지' : '기타 학습'}</Link>;
            })}</nav>}
            {weeks.filter(w => lessons.some(l => l.week_id === w.id) || notices.data?.notices.some(n=>n.week_id===w.id)).map((w) => (
              <section className="lesson-week" key={w.id}>
                <div className="lesson-week-title">
                  WEEK {num(w, "week_number")} · {t(w, "title")}
                </div>
                <OutlineNotices selection={noticeSelection} onOpen={() => setNavOpen(false)} placement="before" notices={notices.data?.notices.filter(n=>n.week_id===w.id)}/>
                {lessons
                  .filter((l) => l.week_id === w.id)
                  .map((l) => (
                    <Fragment key={l.id}>{lessonNotices(l.id, 'before', canOpen(l.id))}<Link
                      className={
                        "lesson-nav " + (!selectedNotice && l.id === lesson?.id ? "active" : "")
                      }
                      aria-current={!selectedNotice && l.id === lesson?.id ? "page" : undefined}
                      aria-disabled={!canOpen(l.id)}
                      href={lessonStartHref(l.id)}
                      onClick={event => { if (!canOpen(l.id)) event.preventDefault(); else { noticeSelection.clear(); setNavOpen(false); } }}
                    >
                      {recorded.has(l.id) ? (
                        <Check />
                      ) : (
                        <Play />
                      )}
                      <div>
                        <span className="meta">{lessonLabel(l.id, num(l, "day_number"))}{!canOpen(l.id) ? ' · 잠김' : graduate && recorded.has(l.id) ? ' · 학습 기록 있음' : ''}</span>
                        <b>{t(l, "title")}</b>
                        {blockLearningEnabled && <LessonTag label={progression.lessons?.find(gate => gate.lessonId === l.id)?.tagLabel} />}
                      </div>
                    </Link>{lessonNotices(l.id, 'after', canOpen(l.id))}</Fragment>
                  ))}
              </section>
            ))}
            {noticeError}
          </aside>}
          {selectedNotice && <div id="classroom-lesson-body" className="learning-content" role="region" aria-label="수업 본문" tabIndex={-1}>
            <NoticeArticle imageBase={'/api/platform/outline-notices?enrollment='+enrollment.id} notice={selectedNotice} back={noticeSelection.back}/>
          </div>}
          <div id={selectedNotice ? undefined : 'classroom-lesson-body'} className="learning-content" role="region" aria-label="수업 본문" tabIndex={-1} hidden={!!selectedNotice}>
            {!room && (progressUnavailable
              ? <p role="status">개인 학습 진도를 불러오지 못했습니다. 수업은 계속 볼 수 있어요.</p>
              : <LearningProgress complete={lessons.filter(l => recorded.has(l.id)).length} total={lessons.length} personal={graduate} label={graduate ? "내 학습 진도" : "현재 공개된 학습 진도"}/>)}
            {lesson && canOpen(lesson.id) ? (
              <>
                {graduate && !room && <AlumniReadingPosition enrollment={enrollment.id} lesson={lesson.id}/>}
                {room?.question}
                {room && <><OutlineNotices selection={noticeSelection} onOpen={() => setNavOpen(false)} placement="before" notices={notices.data?.notices.filter(n=>n.week_id===lesson.week_id)}/>{lessonNotices(lesson.id, 'before')}</>}
                <header ref={startLesson} data-lesson={lesson.id} className="lesson-header">
                  <div className="flex gap8">
                    <Badge>{lessonLabel(lesson.id, num(lesson, "day_number"))}</Badge>
                    <Badge color={done ? "green" : ""}>
                      {done ? "학습 완료" : graduate ? recorded.has(lesson.id) ? "개인 학습 기록됨" : "열람 가능" : "학습 중"}
                    </Badge>
                    <span className="meta">{t(lesson, "duration_label")}</span>
                  </div>
                  {!room && <h1>{t(lesson, "title")}</h1>}
                  <p>{t(lesson, "description")}</p>
                  {done && Boolean(complete.find(progress => progress.lesson_id === lesson.id)?.completed_at) && <p className="lesson-completed-at">완료한 날 · {date(complete.find(progress => progress.lesson_id === lesson.id)?.completed_at)}</p>}
                  {!room && <a className="link" href="#lesson-questions">이 수업에 질문 남기기</a>}
                </header>
                <LessonContent inRoom={!!room} enabled={blockLearningEnabled} readOnly={graduate} lessonId={lesson.id} enrollmentId={enrollment.id} legacyCompletion={legacyCompletion}
                  onPracticeSaved={graduate && !recorded.has(lesson.id) ? () => {
                    const key = `${enrollment.id}:${lesson.id}`;
                    setPracticedHere(previous => previous.includes(key) ? previous : [...previous, key]);
                  } : undefined}
                  onCompleted={() => { if (!completedIds.has(lesson.id)) { setCompletedHere(previous => previous.includes(`${enrollment.id}:${lesson.id}`) ? previous : [...previous, `${enrollment.id}:${lesson.id}`]); progression.reload(); notices.retry(); room?.completed(); } }}>
                {safeUrl(content?.vod_url) && (
                  <Video url={t(content, "vod_url")} />
                )}
                <section id="lesson-reading-start" className="reading">
                  {safeUrl(content?.external_url) && (
                    <a
                      className="btn primary mb24"
                      target="_blank"
                      rel="noreferrer"
                      href={safeUrl(content?.external_url)}
                    >
                      외부 학습 열기
                      <ArrowRight />
                    </a>
                  )}
                  <div className="reading-copy">
                    <LessonText text={t(content, "body_text") ||
                      t(lesson, "description") ||
                      "학습 콘텐츠를 준비하고 있습니다."} />
                  </div>
                </section>
                </LessonContent>
                {content?.resource_storage_path && (
                  <section className="reading">
                    <h2>학습 자료</h2>
                    <ResourceRow content={content} />
                  </section>
                )}
                {entries.length > 0 && <section className="lesson-task-panel" aria-label="이 수업 과제"><div className="lesson-task-panel-head"><span className="eyebrow">MY TASK</span><h2>이 수업 과제</h2><p>제출 상태와 피드백을 여기에서 확인하세요.</p></div>
                {!graduate && entries
                  .filter((x) => x.mission.submission_type === "quiz")
                  .map((x) => (
                    <section className="reading" key={x.mission.id}>
                      <MissionForm
                        key={x.mission.id + ":" + t(x.submission, "id")}
                        mission={x.mission}
                        enrollment={enrollment}
                        submission={x.submission}
                        pending={pending}
                        send={send}
                      />
                    </section>
                  ))}
                {entries
                  .filter((x) => x.mission.submission_type !== "quiz")
                  .map((x) => (
                    <section className="reading" key={x.mission.id}>
                      <div className="eyebrow">Apply what you learned</div>
                      <h2>{t(x.mission, "title")}</h2>
                      <p>{t(x.mission, "instructions")}</p>
                      <div className="between">
                        <Badge color={x.status === "approved" ? "green" : ""}>
                          {x.status === "draft" ? "제출 전" : labels[x.status]}
                        </Badge>
                        {(!graduate || x.submission) && (room ? <button type="button" className="btn primary" onClick={() => room.navigate(lesson.id, x.mission.id)}>{x.status === "draft" ? "미션 작성하기" : "제출·피드백 확인"}</button> : <Link className="btn primary" href={x.href}>
                          {x.status === "draft"
                            ? "미션 작성하기"
                            : "제출·피드백 확인"}
                          <ArrowRight />
                        </Link>)}
                      </div>
                    </section>
                  ))}
                </section>}
                <LessonQuestions key={enrollment.id + ":" + lesson.id} enrollmentId={String(enrollment.id)} lessonId={String(lesson.id)} lessonTitle={t(lesson, "title")} />
                {room && <>{lessonNotices(lesson.id, 'after')}{noticeError}</>}
                {room && <DiagnosisEntry key={enrollment.id} courseId={t(enrollment, 'course_id')}/>}
                <section className="lesson-review-invite" aria-label="수강 후기 작성"><div><b>이번 수업은 어떠셨나요?</b><p>수강 경험을 다른 분들과 나눠 주세요.</p></div><CourseReviewButton courseId={String(enrollment.course_id)} courseTitle={t(course, 'title')}/></section>
                <div className="lesson-bottom">
                  {current > 0 ? room ? <button className="btn" disabled={!canOpen(lessons[current-1].id)} onClick={() => room.navigate(lessons[current-1].id)}><ArrowLeft/> 이전 학습</button> : (
                    <Link
                      className="btn"
                      prefetch={canOpen(lessons[current - 1].id)}
                      href={lessonStartHref(lessons[current - 1].id)}
                    >
                      <ArrowLeft />
                      이전 학습
                    </Link>
                  ) : (
                    <span />
                  )}
                  {!blockLearningEnabled && legacyCompletion}
                  {current < lessons.length - 1 && ((graduate || done || selectedGate?.ongoing) && canOpen(lessons[current + 1].id) ? room ? <button className="btn" onClick={() => room.navigate(lessons[current+1].id)}>다음 학습 · {t(lessons[current+1], "title")} <ArrowRight/></button> : (
                    <Link
                      className="btn"
                      prefetch={true}
                      href={lessonStartHref(lessons[current + 1].id)}
                    >
                      다음 학습 · {t(lessons[current + 1], 'title')}
                      <ArrowRight />
                    </Link>
                  ) : <button className="btn" disabled>{!done && !graduate && !selectedGate?.ongoing ? "학습 완료 후 다음 학습" : "다음 학습 · 잠김"}</button>)}
                </div>
              </>
            ) : (
              <Empty title={lesson && blockLearningEnabled ? progression.error || selectedGate?.reason || (progression.lessons ? '아직 열리지 않은 학습입니다.' : '학습 개방 상태를 확인하고 있습니다.') : '공개된 학습이 없습니다.'}>
                <BookOpen />
                {lesson && blockLearningEnabled && <button className="btn mt16" onClick={progression.reload}>학습 상태 다시 확인</button>}
              </Empty>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LessonContent({ inRoom, enabled, readOnly, lessonId, enrollmentId, children, legacyCompletion, onPracticeSaved, onCompleted }: { inRoom: boolean; enabled: boolean; readOnly: boolean; lessonId: string; enrollmentId: string; children: ReactNode; legacyCompletion: ReactNode; onPracticeSaved?: () => void; onCompleted: () => void }) {
  return enabled ? <LessonBlockSession inRoom={inRoom} key={`${enrollmentId}:${lessonId}`} lessonId={lessonId} enrollmentId={enrollmentId} readOnly={readOnly} fallback={<>{children}{legacyCompletion}</>} onPracticeSaved={onPracticeSaved} onCompleted={onCompleted} /> : <>{children}</>;
}
