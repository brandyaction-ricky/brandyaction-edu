'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import type {
  NoticePlacement,
  OutlineNotice,
  PlacedNotice,
} from '@/lib/curriculum-outline-notice';
import { LESSON_BODY_PREFIX } from '@/lib/lesson-body';
import { LessonText } from './lesson-text';
import { useReviewRead } from './use-review-read';
import './outline-notices.css';

export function useOutlineNotices(enrollment?: string) {
  return useReviewRead<{ notices: PlacedNotice[] }>(
    enrollment
      ? '/api/platform/outline-notices?enrollment=' +
          encodeURIComponent(enrollment)
      : '',
  );
}
export function useNoticeSelection() {
  const [selectedId, select] = useState('');
  const trigger = useRef<HTMLButtonElement | null>(null);
  return {
    selectedId,
    open(id: string, button: HTMLButtonElement) {
      trigger.current = button;
      select(id);
    },
    clear() { select(''); },
    back() {
      select('');
      requestAnimationFrame(() => {
        if (trigger.current?.getClientRects().length) trigger.current.focus();
        else document.querySelector<HTMLButtonElement>('.learning-mobile-toggle')?.focus();
      });
    },
  };
}

type Selection = ReturnType<typeof useNoticeSelection>;

export function OutlineNotices({ notices, placement = 'after', selection, onOpen }: {
  notices?: OutlineNotice[]; placement?: NoticePlacement; selection: Selection; onOpen?: () => void;
}) {
  return notices?.filter(n => (n.placement ?? 'after') === placement).map(n => (
    <button type="button" className="outline-notice" key={n.id}
      aria-current={selection.selectedId === n.id ? 'page' : undefined}
      onClick={event => { selection.open(n.id, event.currentTarget); onOpen?.(); }}>
      <span>{n.kind === 'required' ? '필독' : '공지'}</span><strong>{n.title}</strong>
    </button>
  ));
}

export function NoticeArticle({ notice, back, backLabel = '수업으로 돌아가기' }: {
  notice: OutlineNotice; back: () => void; backLabel?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [notice.id]);
  return <article className="notice-article" aria-label={notice.title}>
    <header className="lesson-header">
      <span>{notice.kind === 'required' ? '필독' : '공지'}</span>
      <h2 ref={heading} tabIndex={-1}>{notice.title}</h2>
    </header>
    <div className="reading-copy notice-body">{notice.body.startsWith(LESSON_BODY_PREFIX) ? <LessonText text={notice.body}/> : <p className="notice-plain-body">{notice.body}</p>}</div>
    <button type="button" className="btn" onClick={back}>{backLabel}</button>
  </article>;
}
