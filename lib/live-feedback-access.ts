import { isGraduate } from './alumni-access';
import { hasLearningAccess } from './platform-rules';
import type { Row } from './platform';

// A valid paid-course entitlement includes alumni who retain learning access.
// A free registration, digital purchase or review permission is not an enrollment.
export function feedbackAudienceFor(user: { id: string; role: string }, enrollments: Row[], courses: Row[], cohorts: Row[], now = Date.now()) {
  if (user.role !== 'student') return null;
  let graduate = false;
  for (const enrollment of enrollments) {
    if (enrollment.user_id !== user.id || !hasLearningAccess(enrollment, now)) continue;
    const course = courses.find(item => item.id === enrollment.course_id);
    const cohort = cohorts.find(item => item.id === enrollment.cohort_id);
    if (course?.category !== 'paid_class' || !cohort || cohort.course_id !== course.id || cohort.status === 'cancelled') continue;
    if (!isGraduate(enrollment, course, cohort, now)) return 'student';
    graduate = true;
  }
  return graduate ? 'graduate' : null;
}
