export type NoticePlacement = 'before' | 'after';
export const noticeKindLabels = { notice: '공지', required: '필독', appendix: '주말 부록' } as const;
export type NoticeKind = keyof typeof noticeKindLabels;
export type OutlineNotice = {
  independent?: boolean;
  placement?: NoticePlacement;
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
};
export type PlacedNotice = OutlineNotice & { lesson_id: string | null; week_id?: string | null };
export type ManagedNotice = PlacedNotice & {
  source_lesson_id?: string | null;
  source_revision?: string | null;
  published: boolean;
  version: number;
};
