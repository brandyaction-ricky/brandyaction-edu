'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, CirclePlay, LockKeyhole, Play, X } from 'lucide-react';
import { introVideo } from '@/lib/product-metadata';
import { courseTime, type PreviewPart } from '@/lib/course-preview';
import { type Row, text as t } from '@/lib/platform';
import './course-preview.css';

export function PreviewCount({ lesson }: { lesson: string }) {
  const [value, set] = useState<{ key:string; count?:number }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/course-preview?lesson=' + encodeURIComponent(lesson), { signal:controller.signal, cache:'no-store' })
      .then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) set({ key:lesson, count:data.views });
      }).catch(() => { if (!controller.signal.aborted) set({ key:lesson }); });
    return () => controller.abort();
  }, [lesson]);
  return <strong>미리보기 열람 {value?.key !== lesson ? '조회 중' : value.count == null ? '조회 실패' : value.count.toLocaleString() + '회'}</strong>;
}

export function CourseVideo({ url, children, title = '강의 소개 영상' }: { url:unknown; children?:ReactNode; title?:string }) {
  const video = introVideo(url);
  const [playing, play] = useState('');
  if (!video) return children;
  return <div className="cp-video">
    {playing !== video.src ? <button type="button" onClick={() => play(video.src)} aria-label={title + ' 재생'}>
      {children}<span><Play fill="currentColor" size={18}/>{title} 보기</span>
    </button> : video.embed
      ? <iframe title={title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen src={video.src+'?autoplay=1'}/>
      : <video aria-label={title} src={video.src} playsInline autoPlay controls/>}
  </div>;
}

type Outline = { course:string; weeks:Row[]; lessons:Row[] };
function PreviewDialog({ course, weeks, lessons, active, close }: Outline & { active:Row; close:()=>void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [parts, set] = useState<PreviewPart[]>();
  const [failure, fail] = useState('');
  const next = lessons.slice(lessons.indexOf(active)+1).find(l => l.is_preview);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const controller = new AbortController();
    // Do not count prefetches or an effect cancelled during mount.
    const task = setTimeout(async () => {
      try {
        const response = await fetch('/api/course-preview', { method:'POST', signal:controller.signal,
          headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ course, lesson:active.id }) });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || '수업을 불러오지 못했습니다.');
        if (!controller.signal.aborted) set(result.parts);
      } catch (error) { if (!controller.signal.aborted) fail((error as Error).message); }
    },0);
    return () => { clearTimeout(task); controller.abort(); el.close(); };
  }, [course, active.id]);
  return <dialog ref={dialog} aria-labelledby="cp-title" className="cp-dialog" onCancel={close}
    onClick={e => { if (e.target === dialog.current) close(); }}>
    <div>
      <header><strong><CirclePlay size={19}/>무료 미리보기</strong><button onClick={close} aria-label="미리보기 닫기"><X/></button></header>
      <div className="cp-columns">
        <div className="cp-body">
          <h2 id="cp-title">{t(active,'title')}</h2>
          {failure ? <p role="alert">{failure}</p> : !parts ? <p role="status">수업을 불러오고 있어요.</p> : !parts.length ? <p>미리보기 본문을 준비하고 있어요.</p> :
            parts.map((part,index) => part.type === 'video' ? <CourseVideo key={index} url={part.value} title="수업 영상"/> :
              part.type === 'heading' ? <h3 key={index}>{part.value}</h3> : <p key={index}>{part.value}</p>)}
          <div className="cp-actions">
            <button type="button" className="btn" onClick={close}>전체 과정 보기</button>
            {next && <a className="btn primary" href={'#preview='+next.id}>다음 미리보기 <ArrowRight size={16}/></a>}
          </div>
        </div>
        <aside aria-label="전체 목차"><h3>전체 목차</h3>
          {weeks.map(w => <div key={w.id}><b>{t(w,'week_number')}주차 · {t(w,'title')}</b>
            {lessons.filter(l => l.week_id === w.id).map(l => l.is_preview ?
              <a key={l.id} href={'#preview='+l.id} aria-current={active.id === l.id ? 'step' : undefined}><CirclePlay/>{t(l,'title')}</a> :
              <span key={l.id}><LockKeyhole aria-label="잠김"/>{t(l,'title')}</span>)}
          </div>)}
        </aside>
      </div>
    </div>
  </dialog>;
}

export function CourseOutline({ course, weeks, lessons:rows, cohort, resources, criteria }: Outline & {
  cohort?:string; resources:number; criteria:string;
}) {
  const [hash, select] = useState('');
  const [counts, set] = useState<{ key:string; files:number; live:number }>();
  const query = new URLSearchParams({ course, ...(cohort ? { cohort } : {}) }).toString();
  useEffect(() => {
    const controller = new AbortController();
    if (rows.length) fetch('/api/course-preview?' + query,{signal:controller.signal}).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted && Number.isInteger(data.files) && Number.isInteger(data.live)) set({ ...data, key:query });
    }).catch(() => {});
    return () => controller.abort();
  },[query,rows.length]);
  useEffect(() => {
    const update = () => select(location.hash);
    update();
    window.addEventListener('hashchange',update);
    return () => window.removeEventListener('hashchange',update);
  },[]);
  const lessons = weeks.flatMap(w => rows.filter(l => l.week_id === w.id)
    .sort((a,b) => Number(a.day_number)-Number(b.day_number) || Number(a.display_order)-Number(b.display_order)));
  const active = lessons.find(l => l.is_preview && hash === '#preview='+l.id);
  function close() {
    history.replaceState(history.state, '', '#curriculum');
    select('');
    document.getElementById('curriculum')?.scrollIntoView({block:'start'});
  }
  const ready = counts?.key === query;
  return <div className="cp-outline">
    {!!lessons.length && <dl>
      <div><dt>수업</dt><dd>{lessons.length}개</dd></div><div><dt>총 시간</dt><dd>{courseTime(lessons)}</dd></div>
      <div><dt>자료</dt><dd>{ready ? (resources + counts.files)+'개' : '—'}</dd></div><div><dt>라이브</dt><dd>{ready ? counts.live+'회' : '—'}</dd></div>
    </dl>}
    {weeks.map((w,i) => <details key={w.id} open={i===0 || undefined}>
      <summary><span>{t(w,'week_number')}주차</span>{t(w,'title')}<ChevronDown size={19}/></summary>
      {Boolean(w.goal) && <p><b>이번 주에 남는 것</b>{t(w,'goal')}</p>}
      {lessons.filter(l=>l.week_id===w.id).map(l=><div key={l.id} className="cp-row">
        {l.is_preview ? <CirclePlay className="cp-red"/> : <LockKeyhole aria-label="잠김"/>}
        <span>{t(l,'title')}</span><small>{t(l,'duration_label')}</small>
        {Boolean(l.is_preview) && <a href={'#preview='+l.id} aria-label={t(l,'title')+' 미리보기'}>미리보기</a>}
      </div>)}
    </details>)}
    {criteria && <p className="cp-criteria"><CheckCircle2 size={19}/><b>완주 조건</b>{criteria}</p>}
    {active && <PreviewDialog key={active.id} course={course} active={active} lessons={lessons} weeks={weeks} close={close}/>}
  </div>;
}
