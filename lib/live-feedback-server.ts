import 'server-only';
import { createAdminClient } from './supabase/admin';
import { feedbackAudienceFor } from './live-feedback-access';
import type { Row } from './platform';

export async function readFeedbackAudience(user: { id: string; role: string }) {
  if (user.role !== 'student') return null;
  // Pin both direct relationships. PostgREST also discovers indirect cohort links.
  const { data, error } = await createAdminClient().from('enrollments')
    .select('id,user_id,course_id,cohort_id,status,access_starts_at,access_ends_at,revoked_at,courses!enrollments_course_id_fkey!inner(id,category),cohorts!enrollments_cohort_id_fkey!inner(id,course_id,status,operation_end_at,alumni_access_on_enroll)')
    .eq('user_id', user.id).in('status', ['active', 'expired']).eq('courses.category', 'paid_class').is('revoked_at', null);
  if (error) throw error;
  const rows = (data ?? []) as unknown as (Row & { courses: Row; cohorts: Row })[];
  return feedbackAudienceFor(user, rows, rows.map(row => row.courses), rows.map(row => row.cohorts));
}
