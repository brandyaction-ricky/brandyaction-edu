import { hasGraduatedCohort } from './alumni-access';
import { hasLearningAccess } from './platform-rules';
import type { Row } from './platform';

export function canPreviewFeedback(role: string) {
  return role === 'admin' || role === 'staff';
}

// Expiry can be recorded by date or by status. Only feedback retains alumni access.
function expiredEnrollment(enrollment: Row, now: number) {
  if (enrollment.status !== 'active' && enrollment.status !== 'expired') return false;
  if (enrollment.access_starts_at && !(Date.parse(String(enrollment.access_starts_at)) <= now)) return false;
  if (!enrollment.access_ends_at) return enrollment.status === 'expired';
  return Date.parse(String(enrollment.access_ends_at)) <= now;
}
export function feedbackAudienceFor(user: { id: string; role: string }, enrollments: Row[], courses: Row[], cohorts: Row[], now = Date.now()) {
  if (user.role !== 'student') return null;
  let graduate = false;
  for (const enrollment of enrollments) {
    if (enrollment.user_id !== user.id || enrollment.revoked_at) continue;
    const course = courses.find(item => item.id === enrollment.course_id);
    const cohort = cohorts.find(item => item.id === enrollment.cohort_id);
    if (course?.category !== 'paid_class' || !cohort || cohort.course_id !== course.id || cohort.status === 'cancelled') continue;
    const active = hasLearningAccess(enrollment, now);
    if (hasGraduatedCohort(cohort, now)) {
      if (active || expiredEnrollment(enrollment, now)) graduate = true;
    } else if (active) return 'student';
  }
  return graduate ? 'graduate' : null;
}
