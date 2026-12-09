'use client';
import { LessonBodyEditor } from './lesson-body-editor';

export function NoticeBodyField({ value, change, course, pending, uploading, disabled }: {
  value: string; change: (value: string) => void; course: string;
  pending: (busy: boolean) => void; disabled: boolean; uploading: boolean;
}) {
  return <LessonBodyEditor label="본문" value={value} onChange={change} disabled={disabled}
    noticeImages={{ course, pending, uploading }} />;
}
