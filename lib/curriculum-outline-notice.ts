export type NoticePlacement = 'before' | 'after';
export type OutlineNotice = {
  placement?: NoticePlacement;
  id: string;
  kind: 'notice' | 'required';
  title: string;
  body: string;
};
export type PlacedNotice = OutlineNotice & { lesson_id: string };
export type ManagedNotice = PlacedNotice & {
  published: boolean;
  version: number;
};
