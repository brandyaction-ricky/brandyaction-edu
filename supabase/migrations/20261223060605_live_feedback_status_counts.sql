-- One member may submit several times and appear under both filters.
create function public.edu_live_feedback_status_counts()
returns table (
  total_count bigint, done_count bigint,
  total_people bigint, pending_people bigint, done_people bigint
)
language sql stable security invoker set search_path = ''
as $$
  select count(*), count(a.completed_at),
    count(distinct a.user_id),
    count(distinct a.user_id) filter (where a.completed_at is null),
    count(distinct a.user_id) filter (where a.completed_at is not null)
  from public.edu_live_feedback_applications a
  join public.profiles p on p.id = a.user_id
  where p.status = 'active';
$$;
revoke all on function public.edu_live_feedback_status_counts() from public, anon, authenticated;
grant execute on function public.edu_live_feedback_status_counts() to service_role;
