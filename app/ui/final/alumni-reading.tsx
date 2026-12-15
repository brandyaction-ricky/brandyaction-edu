'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { curriculumDay } from '@/lib/curriculum-days';
import { text, type Row } from '@/lib/platform';
import type { Data } from '../learning-workflows';
import './alumni-reading.css';

type Position = { lesson: string; block?: string; heading?: number; label?: string };
const key = (enrollment: string) => 'edu:alumni-reading:' + enrollment;
function read(enrollment: string) {
  try { return localStorage.getItem(key(enrollment)); } catch { return null; }
}
function parse(value: string | null): Position | null {
  try {
    const result = JSON.parse(value || 'null');
    return typeof result?.lesson === 'string' ? result : null;
  } catch { return null; }
}
function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
  return () => {
    window.removeEventListener('storage', refresh);
    window.removeEventListener('pageshow', refresh);
  };
}
const serverPosition = () => null;

export function AlumniResume({ data, enrollment, lessons }: { data: Data; enrollment: Row; lessons: Row[] }) {
  const position = parse(useSyncExternalStore(subscribe, () => read(enrollment.id), serverPosition));
  const lesson = lessons.find(row => row.id === position?.lesson);
  const week = lesson && data.curriculum_weeks?.find(row => row.id === lesson.week_id);
  const href = '/learn/' + enrollment.id;
  return <div className="alumni-resume">
    {lesson ? <div className="alumni-place">
      <p className="alumni-caption">마지막으로 본 수업</p>
      <p className="meta">{text(week, 'week_number')}주차 · {curriculumDay(data, lesson)}일차</p>
      <strong>{text(lesson, 'title')}</strong>
      {typeof position?.label === 'string' && position.label && <p className="alumni-task">읽던 곳 · {position.label}</p>}
    </div> : <p>{lessons.length ? '목차에서 학습할 수업을 선택하세요. 다음에는 이 기기에서 읽던 곳으로 이어집니다.' : '현재 공개된 수업이 없습니다.'}</p>}
    {lessons.length > 0 && <div className="alumni-actions">
      {lesson && <Link className="btn primary" href={href + '/' + lesson.id + (position?.label ? '#resume-reading' : '#top')}>이어서 학습하기 <ArrowRight/></Link>}
      <Link className={lesson ? 'btn' : 'btn primary'} href={href}><BookOpen/> 전체 커리큘럼 보기</Link>
    </div>}
  </div>;
}

import { NoticeArticle, useNoticeSelection, OutlineNotices } from './outline-notices';
import type { PlacedNotice } from '@/lib/curriculum-outline-notice';
export function AlumniContents({ data, enrollment, lessons, notices, retryNotice, recorded }: { recorded: ReadonlySet<string>; notices?: PlacedNotice[]; retryNotice?: import('react').ReactNode; data: Data; enrollment: Row; lessons: Row[] }) {
  const noticeSelection = useNoticeSelection();
  const selectedNotice = notices?.find(n => n.id === noticeSelection.selectedId);
  const weeks = (data.curriculum_weeks || []).filter(week => lessons.some(lesson => lesson.week_id === week.id) || notices?.some(n=>n.week_id===week.id))
    .sort((a,b) => Number(a.week_number) - Number(b.week_number));
  return <main className="wrap alumni-contents">
    <Link className="link" href="/my/classes">← 내 클래스</Link>
    <h1>전체 커리큘럼</h1>
    <p className="meta">{text(data.courses?.find(row => row.id === enrollment.course_id), 'title')} · {text(data.cohorts?.find(row => row.id === enrollment.cohort_id), 'name')}</p>
    {selectedNotice && <NoticeArticle imageBase={'/api/platform/outline-notices?enrollment='+enrollment.id} notice={selectedNotice} back={noticeSelection.back} backLabel="수업 목록으로 돌아가기"/>}
    <div className="notice-lesson-surface" hidden={!!selectedNotice}>
    {weeks.map(week => <section key={week.id}><h2>{text(week, 'week_number')}주차 {text(week, 'title')}</h2>
      <OutlineNotices selection={noticeSelection} placement="before" notices={notices?.filter(n=>n.week_id===week.id)}/>
      <ul>{lessons.filter(row => row.week_id === week.id).map(lesson => <li key={lesson.id}><OutlineNotices selection={noticeSelection} placement="before" notices={notices?.filter(n=>n.lesson_id===lesson.id)}/><Link href={'/learn/' + enrollment.id + '/' + lesson.id + '#top'}>
        <span>{curriculumDay(data, lesson)}일차</span><b>{text(lesson, 'title')}{recorded.has(lesson.id) && <small className="meta alumni-record">학습 기록 있음</small>}</b><ArrowRight aria-hidden="true"/>
      </Link><OutlineNotices selection={noticeSelection} notices={notices?.filter(n=>n.lesson_id===lesson.id)}/></li>)}</ul>
    </section>)}
    {retryNotice}
    {!weeks.length && <p>현재 공개된 수업이 없습니다.</p>}
    </div>
  </main>;
}

// Only observe the graduate's current reading surface. No answers or progress are written.
export function AlumniReadingPosition({ enrollment, lesson }: { enrollment: string; lesson: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const region = marker.current?.closest('.learning-content');
    if (!region) return;
    const saved = parse(read(enrollment));
    let last = '';
    function save(position: Position) {
      const value = JSON.stringify(position);
      if (value === last) return;
      last = value;
      try { localStorage.setItem(key(enrollment), value); } catch { /* Reading also works without storage. */ }
    }
    const resume = location.hash === '#resume-reading' && saved?.lesson === lesson ? saved : null;
    save(resume || { lesson });
    const selector = '.lesson-blocks [data-lesson-block] h1, .lesson-blocks [data-lesson-block] h2, .lesson-blocks [data-lesson-block] h3, .reading-copy h1, .reading-copy h2, .reading-copy h3';
    function positionOf(heading: HTMLElement): Position {
      const block = heading.closest('[data-lesson-block], .reading-copy')!;
      return { lesson, block: block.getAttribute('data-lesson-block') || '', heading: Array.from(block.querySelectorAll('h1,h2,h3')).indexOf(heading), label: heading.textContent?.trim() };
    }
    let restored = !resume?.label;
    function restore() {
      if (restored || !region || !resume) return;
      const content = region.querySelector('.lesson-blocks, .reading-copy');
      if (!content) return;
      restored = true;
      const heading = Array.from(content.querySelectorAll<HTMLElement>('h1,h2,h3')).find(element => {
        if (!element.matches(selector)) return false;
        const target = positionOf(element);
        return target.block === resume.block && target.heading === resume.heading && target.label === resume.label;
      });
      if (heading) {
        for (let p = heading.parentElement; p && p !== region; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true;
        heading.scrollIntoView({ block: 'start' });
      } else { save({ lesson }); }
    }
    restore();
    const observer = new MutationObserver(restore);
    if (!restored) observer.observe(region, { childList: true, subtree: true });
    let frame = 0;
    function track() {
      if (!region || !restored || region.hasAttribute('hidden')) return;
      const cutoff = Math.min(200, window.innerHeight / 3);
      const heading = Array.from(region.querySelectorAll<HTMLElement>(selector)).filter(el => el.getClientRects().length && el.getBoundingClientRect().top <= cutoff).at(-1);
      save(heading ? positionOf(heading) : { lesson });
    }
    function onScroll() {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; track(); });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
  }, [enrollment, lesson]);
  return <span ref={marker} hidden/>;
}
