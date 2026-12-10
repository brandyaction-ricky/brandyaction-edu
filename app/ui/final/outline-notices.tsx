'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { noticeKindLabels } from '@/lib/curriculum-outline-notice';
import type {
  NoticePlacement,
  OutlineNotice,
  PlacedNotice,
} from '@/lib/curriculum-outline-notice';
import { noticeImageIds } from '@/lib/outline-notice-body';
import { LESSON_BODY_PREFIX } from '@/lib/lesson-body';
import { readNoticeBlocks } from '@/lib/notice-block-document';
import type { LessonBlockAnswers, PublicBlockDocument } from '@/lib/lesson-blocks';
import { LessonBlockView } from './lesson-block-view';
import { LessonImage } from './lesson-image';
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
      <span className="notice-kind-label" data-kind={n.kind}>{noticeKindLabels[n.kind]}</span><strong>{n.title}</strong>
    </button>
  ));
}

function NoticeBlocks({document, mediaBase}: {document: PublicBlockDocument; mediaBase: string}) {
  const [answers, setAnswers] = useState<LessonBlockAnswers>({blocks:{},checklist:[]});
  return <LessonBlockView document={document} values={answers} onChange={setAnswers} filesReadOnly
    assetUrl={id => mediaBase + '&noticeMedia=' + encodeURIComponent(id)} />;
}

export function NoticeArticle({ notice, imageBase, back, backLabel = '수업으로 돌아가기' }: {
  notice: OutlineNotice; imageBase:string; back: () => void; backLabel?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [notice.id]);
  const blocks = readNoticeBlocks(notice.body);
  const images = new Map(noticeImageIds(notice.body).map((id, index) => [id,
    <LessonImage key={id} priority={index === 0} alt={notice.title + ' · 이미지 ' + (index + 1)}
      src={imageBase + '&' + new URLSearchParams({ notice: notice.id, noticeImage: id })}/>]));
  return <article className="notice-article" aria-label={notice.title}>
    <header className="lesson-header">
      <span className="notice-kind-label" data-kind={notice.kind}>{noticeKindLabels[notice.kind]}</span>
      <h2 ref={heading} tabIndex={-1}>{notice.title}</h2>
    </header>
    <div className="reading-copy notice-body">{blocks ? <NoticeBlocks key={notice.id} document={blocks} mediaBase={imageBase + '&notice=' + encodeURIComponent(notice.id)}/> : notice.body.startsWith(LESSON_BODY_PREFIX) ? <LessonText text={notice.body} images={images}/> : <p className="notice-plain-body">{notice.body}</p>}</div>
    <button type="button" className="btn" onClick={back}>{backLabel}</button>
  </article>;
}
