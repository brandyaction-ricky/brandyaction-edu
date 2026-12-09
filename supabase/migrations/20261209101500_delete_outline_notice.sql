begin;
set local lock_timeout = '4s';

create table edu_private.deleted_outline_notices (
  id uuid primary key,
  cohort_id uuid not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default now(),
  original jsonb not null
);
revoke all on edu_private.deleted_outline_notices from public, anon, authenticated, service_role;
grant select(id, cohort_id) on edu_private.deleted_outline_notices to service_role;

create function public.edu_delete_outline_notice(p_actor uuid, p_cohort uuid, p_notice uuid, p_version integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  removed public.edu_curriculum_outline_notices;
begin
  if public.mission_operator_allowed(p_actor, 'products') is not true then
    raise insufficient_privilege;
  end if;
  delete from public.edu_curriculum_outline_notices
  where id = p_notice and cohort_id = p_cohort and version = p_version
  returning * into removed;
  if not found then return false; end if;
  insert into edu_private.deleted_outline_notices (id, cohort_id, deleted_by, original)
  values (removed.id, removed.cohort_id, p_actor, to_jsonb(removed));
  return true;
end;
$$;
revoke all on function public.edu_delete_outline_notice(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.edu_delete_outline_notice(uuid,uuid,uuid,integer) to service_role;

-- Reject a delayed creation retry that reuses an already removed page ID.
create function edu_private.reject_deleted_outline_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from edu_private.deleted_outline_notices where id = new.id) then
    raise unique_violation using message = 'NOTICE_ALREADY_DELETED';
  end if;
  return new;
end;
$$;
revoke all on function edu_private.reject_deleted_outline_notice() from public, anon, authenticated;
create trigger reject_deleted_outline_notice after insert on public.edu_curriculum_outline_notices
for each row execute function edu_private.reject_deleted_outline_notice();

-- Keep the frozen edition intact while omitting deliberately withdrawn notices from its reader.
create or replace function public.edu_read_curriculum_edition_outline_with_notices(
  p_actor uuid, p_enrollment uuid, p_edition uuid, p_lesson uuid default null)
returns table(lesson_id uuid,title text,week_number integer,day_number integer,summary text,keep_work text,apply_steps text,course_id uuid,outline_notices jsonb)
language sql stable security invoker set search_path = '' as $$
  select o.*, coalesce((
    select jsonb_agg(n.item order by n.position)
    from jsonb_array_elements(l.outline_notices) with ordinality as n(item,position)
    where not exists (
      select 1 from edu_private.deleted_outline_notices d
      join public.enrollments e on e.cohort_id = d.cohort_id
      where d.id = (n.item->>'id')::uuid and e.id = p_enrollment
    )
  ), '[]'::jsonb)
  from public.edu_read_curriculum_edition_outline(p_actor,p_enrollment,p_edition,p_lesson) o
  join public.edu_curriculum_edition_lessons l on l.edition_id = p_edition and l.lesson_id = o.lesson_id
  order by o.week_number,o.day_number,o.lesson_id
$$;
commit;
