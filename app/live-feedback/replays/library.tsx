'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, Play, Search } from 'lucide-react';
import { replayMeta, replayPageSize, replayVideo } from '@/lib/feedback-replays';
import { useReplays } from './use-replays';
import s from './replays.module.css';

export function ReplayLibrary() {
  const { items, error, reload } = useReplays('list', 'library');
  const [selected, select] = useState('');
  const [query, search] = useState('');
  const [limit, setLimit] = useState(replayPageSize);
  const input = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLElement>(null);
  const current = items?.find(item => item.id === selected) || items?.[0];
  const video = current && replayVideo(current.video_url);
  const keyword = query.trim().toLowerCase();
  const matches = (items || []).filter(item => [item.title, item.topic].some(value => value.toLowerCase().includes(keyword)));
  const visible = matches.slice(0,limit);

  return <main className={s.page}>
    <Link className={s.back} href="/my"><ArrowLeft size={16}/> 마이페이지</Link>
    <h1>피드백 라이브 다시보기</h1>
    {error ? <p role="alert">{error} <button onClick={reload}>다시 시도</button></p>
      : !items ? <p role="status">녹화본을 불러오고 있어요.</p>
      : !current ? <p>아직 공개된 녹화본이 없어요.</p>
      : <>
        <section className={s.player} ref={player} tabIndex={-1} aria-label="선택한 녹화본">
          {!video ? <p>영상 링크를 확인해 주세요.</p> : video.provider === '줌'
            ? <div className={s.zoom}><p>줌에서 녹화본을 확인하세요.</p>
                <a href={video.src} target="_blank" rel="noopener noreferrer">줌에서 보기 <ArrowUpRight size={18}/></a></div>
            : <iframe key={current.id} title={current.title} src={video.src}
                allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
          <h2>{current.title}</h2>
          {current.topic && <p>{current.topic}</p>}
          <small>{replayMeta(current)}</small>
        </section>
        <label className={s.search}>제목·주제 검색
          <span><Search size={19} aria-hidden/><input type="search" ref={input} placeholder="예: 광고" value={query}
            onChange={e => { search(e.target.value); setLimit(replayPageSize); }}/></span>
        </label>
        {!matches.length && <>
          <p role="status">검색 결과가 없습니다</p>
          <button type="button" className={s.reset} onClick={() => {
            search(''); setLimit(replayPageSize); input.current?.focus();
          }}>전체 녹화본 보기</button>
        </>}
        {visible.map((item, index) => {
          const month = item.live_date.slice(0,7);
          const active = current.id === item.id;
          const source = replayVideo(item.video_url);
          const zoom = source?.provider === '줌';
          const info = <span><strong>{item.title}</strong>
            {item.topic && <span>{item.topic}</span>}
            <small>{replayMeta(item)}</small></span>;
          return <div key={item.id}>
            {month !== visible[index - 1]?.live_date.slice(0,7) && <h3>{month.slice(0,4)}년 {Number(month.slice(5))}월</h3>}
            {zoom ? <a className={s.row} href={source.src} target="_blank" rel="noopener noreferrer">
              {info}<b>줌에서 보기 <ArrowUpRight size={15}/></b></a>
              : <button className={s.row} aria-current={active || undefined} onClick={() => {
                select(item.id);
                player.current?.focus({ preventScroll: true });
                player.current?.scrollIntoView({ block: 'start' });
              }}>{info}<b>{active ? '선택됨' : <><Play size={14} fill="currentColor"/> 보기</>}</b></button>}
          </div>;
        })}
        {matches.length > limit && <button className={s.more} onClick={() => setLimit(n => n + replayPageSize)}>더 보기 <ChevronDown size={17}/></button>}
      </>}
  </main>;
}
