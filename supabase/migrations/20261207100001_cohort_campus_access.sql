begin;
-- Preserve campus access for existing cohorts. Opening a new cohort is explicit.
alter table public.cohorts add column campus_open boolean not null default true;
alter table public.cohorts alter column campus_open set default false;

-- Campus services and their row-level policies use this view. Ordinary classroom
-- enrollments and access to curriculum editions continue to use their own scope.
create or replace view private.edu_campus_access_records with (security_invoker = true) as
  select e.id, e.user_id, e.course_id, e.cohort_id, e.status::text, e.access_starts_at, e.access_ends_at, e.revoked_at
  from public.enrollments e join public.cohorts c on c.id=e.cohort_id and c.campus_open
  union all
  select a.id, a.user_id, a.course_id, a.cohort_id, 'active'::text, a.created_at, a.access_ends_at, a.revoked_at
  from public.edu_external_partner_access a join public.profiles p on p.id=a.user_id and p.role='student'
  join public.cohorts c on c.id=a.cohort_id and c.campus_open;
-- Campus membership is narrower than curriculum-review access for partners.
create function public.edu_my_campus_partner_scopes(p_access uuid default null)
returns table(id uuid, course_id uuid, cohort_id uuid, course_title text, cohort_name text, access_ends_at timestamptz)
language sql stable security definer set search_path='' as $$
  select s.* from public.edu_my_external_partner_scopes(p_access) s
  join public.cohorts c on c.id=s.cohort_id and c.campus_open
$$;
revoke all on function public.edu_my_campus_partner_scopes(uuid) from public, anon;
grant execute on function public.edu_my_campus_partner_scopes(uuid) to authenticated;

-- Limit the initial closure to the identified Moonshot cohort; keep its classroom open.
update public.cohorts set campus_open=false
where id='0ae1a369-8327-4b34-a0f0-96d9215b2c04' and course_id='c73c9629-7e5e-478c-b337-8f044cfdf55f';
commit;
