'use client';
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
export function OutlineNotices({ notices, placement = 'after' }: { notices?: OutlineNotice[]; placement?: NoticePlacement }) {
  return notices?.filter(n => (n.placement ?? 'after') === placement).map((n) => (
    <details className="outline-notice" key={n.id}>
      <summary>
        <span>{n.kind === 'required' ? '필독' : '공지'}</span> {n.title}
      </summary>
      {n.body.startsWith(LESSON_BODY_PREFIX) ? <LessonText text={n.body}/> : <p>{n.body}</p>}
    </details>
  ));
}
