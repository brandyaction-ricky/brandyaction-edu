export type EditionNote = {
  lesson: string;
  summary: string;
  keep: string;
  steps: string;
  authorRevision?: string;
};
export type EditionSummary = { id: string; title: string; created_at: string; baseline: boolean; notice_title: string; notice_body: string };
export type EditionLesson = {
  lesson_id: string;
  outline_notices?: import('./curriculum-outline-notice').OutlineNotice[];
  title: string;
  week_number: number;
  day_number: number;
  summary: string;
  keep_work: string;
  apply_steps: string;
};
export function editionUrl(enrollment: string, edition?: string, lesson?: string) {
  const query = new URLSearchParams({ enrollment });
  if (edition) query.set('edition', edition);
  if (lesson) query.set('lesson', lesson);
  return '/api/platform/curriculum-editions?' + query;
}
