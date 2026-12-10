'use client';
import { lazy, Suspense, useCallback, useState } from 'react';
import { noticeDocumentForEditor, NOTICE_BLOCK_PREFIX } from '@/lib/notice-block-document';
import type { BlockAuthorState } from './lesson-block-author';

const Author = lazy(() => import('./lesson-block-author').then(module => ({default:module.LessonBlockAuthor})));

export function NoticeBodyField({ value, change, course, pending, disabled }: {
  value: string; change: (value: string) => void; course: string;
  pending: (busy: boolean) => void; disabled: boolean;
}) {
  const [snapshot] = useState(() => ({ revision:null, editable:true, document:noticeDocumentForEditor(value) }));
  const [initial] = useState(() => JSON.stringify(snapshot.document));
  const [originalBody] = useState(value);
  const onState = useCallback((state:BlockAuthorState) => {
    pending(state.blocked);
    if (state.changeKey) change(state.changeKey === initial ? originalBody : NOTICE_BLOCK_PREFIX + state.changeKey);
  }, [pending, change, initial, originalBody]);
  return <Suspense fallback={<p role="status">편집기를 준비하고 있습니다.</p>}>
    <Author notice lessonId="" initialSnapshot={snapshot} courseId={course} disabled={disabled} legacyBlocks={[]} onState={onState}/>
  </Suspense>;
}
