export type NoticePlacement = 'before' | 'after';
export type OutlineNotice = {
  independent?: boolean;
  placement?: NoticePlacement;
  id: string;
  kind: 'notice' | 'required';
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
