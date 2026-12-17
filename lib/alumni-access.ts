import type { Row } from './platform';
import { hasLearningAccess } from './platform-rules';

/** Graduation changes participation, never the underlying lifetime entitlement. */
export function isGraduate(enrollment: Row | undefined, course: Row | undefined, cohort: Row | undefined, now = Date.now()) {
  if (!enrollment || !course || !cohort || !hasLearningAccess(enrollment, now)) return false;
  if (course.category !== 'paid_class') return false;
  return hasGraduatedCohort(cohort, now);
}

// This describes cohort history only. It must never grant curriculum access.
export function hasGraduatedCohort(cohort: Row, now = Date.now()) {
  if (cohort.status === 'cancelled') return false;
  if (cohort.alumni_access_on_enroll === true) return true;
  if (cohort.status === 'completed') return true;
  const end = cohort.operation_end_at ? Date.parse(String(cohort.operation_end_at)) : NaN;
  return Number.isFinite(end) && end <= now;
}
