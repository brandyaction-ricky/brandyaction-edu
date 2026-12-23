-- Existing applications stay pending. The members API can update only this column.
alter table public.edu_live_feedback_applications add column completed_at timestamptz;
grant update (completed_at) on public.edu_live_feedback_applications to service_role;
