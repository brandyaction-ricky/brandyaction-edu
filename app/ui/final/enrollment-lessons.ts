import { number as num, text as t, type Row } from '@/lib/platform';
import { cohortLessonVisible, cohortWeekVisible } from '@/lib/cohort-curriculum-visibility';
import type { Data } from '../learning-workflows';

const rows = (data: Data, key: string) => data[key] || [];
export function enrollmentLessons(data: Data, e: Row) {
  const weeks = new Map(
    rows(data, "curriculum_weeks")
      .filter((w) => w.course_id === e.course_id && cohortWeekVisible(data,String(e.cohort_id),w))
      .map((w) => [w.id, num(w, 'week_number')] as const),
  );
  return rows(data, "curriculum_lessons")
    .filter((l) => weeks.has(t(l, "week_id")) && cohortLessonVisible(data,String(e.cohort_id),l))
    .sort((a, b) => {
      return (weeks.get(t(a, 'week_id')) ?? 0) - (weeks.get(t(b, 'week_id')) ?? 0) || num(a, 'day_number') - num(b, 'day_number') || a.id.localeCompare(b.id);
    });
}

export function missionEntries(data: Data, enrollments: Row[]) {
  return enrollments.flatMap((enrollment) => {
    const lessons = new Map(enrollmentLessons(data, enrollment).map(lesson => [lesson.id, lesson]));
    const latest = new Map<string, Row>();
    for (const submission of rows(data, 'mission_submissions')) {
      if (submission.enrollment_id !== enrollment.id) continue;
      const id = t(submission, 'mission_id');
      const previous = latest.get(id);
      if (!previous || num(submission, 'attempt_number') > num(previous, 'attempt_number')) latest.set(id, submission);
    }
    return rows(data, 'curriculum_missions')
      .filter(mission => lessons.has(t(mission, 'lesson_id')))
      .map(mission => {
        const submission = latest.get(mission.id);
        return {
          mission,
          enrollment,
          submission,
          lesson: lessons.get(t(mission, 'lesson_id')),
          status: (submission && t(submission, 'status')) || 'draft',
          href:
            "/learn/" +
            enrollment.id +
            "/" +
            mission.lesson_id +
            "/mission?mission=" +
            mission.id,
        };
      });
  });
}
