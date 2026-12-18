import { introVideo } from './product-metadata';
import type { Row } from './platform';
import { lessonBodyPlainText, LESSON_BODY_PREFIX, parseLessonDocument } from './lesson-body';

export function courseTime(lessons: Row[]) {
  let minutes = 0, missing = false;
  for (const lesson of lessons) {
    const label = String(lesson.duration_label || '').split('(')[0];
    const duration = [...label.matchAll(/(\d+)\s*(시간|분)/g)].reduce((sum, match) =>
      sum + Number(match[1]) * (match[2] === '시간' ? 60 : 1), 0);
    if (!duration) missing = true;
    minutes += duration;
  }
  if (!minutes) return '미정';
  return (minutes >= 60 ? Math.floor(minutes / 60) + '시간 ' : '') + (minutes % 60 ? minutes % 60 + '분' : '') + (missing ? ' 이상' : '');
}

export type PreviewPart = { type: 'heading' | 'text' | 'video'; value: string };
// Only student-facing text and valid videos may cross the public API boundary.
export function previewParts(payload: Record<string, unknown>): PreviewPart[] {
  const parts: PreviewPart[] = [];
  function append(type: PreviewPart['type'], value: unknown) {
    if (typeof value !== 'string' || !value.trim()) return;
    if (type === 'video' && !introVideo(value)) return;
    if (type !== 'video' && value.startsWith(LESSON_BODY_PREFIX) && !parseLessonDocument(value)) return;
    parts.push({ type, value: type === 'video' ? value : lessonBodyPlainText(value) });
  }
  if (Array.isArray(payload.blocks)) {
    for (const block of payload.blocks) {
      if (!block) continue;
      if (['heading','subheading'].includes(block.type)) append('heading', block.content);
      if (['text','prompt'].includes(block.type)) append('text', block.content);
      if (block.type === 'video') append('video', block.url);
    }
  } else {
    append('video', payload.video);
    append('text', payload.body);
  }
  return parts;
}
