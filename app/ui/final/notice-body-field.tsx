'use client';
import { LESSON_BODY_PREFIX } from '@/lib/lesson-body';
import { LessonBodyEditor } from './lesson-body-editor';

export function NoticeBodyField({value,change}:{value:string;change:(value:string)=>void}) {
  if (value.startsWith(LESSON_BODY_PREFIX)) return <LessonBodyEditor label="본문" value={value} onChange={change}/>;
  return <label>본문<textarea required rows={7} maxLength={6000} value={value} onChange={e=>change(e.target.value)}/></label>;
}
