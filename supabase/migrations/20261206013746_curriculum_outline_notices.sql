begin;
set local lock_timeout = '4s';

create table public.edu_curriculum_outline_notices (
  id uuid primary key,
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  lesson_id uuid not null references public.curriculum_lessons(id) on delete cascade,
  placement text not null default 'after' check (placement in ('before','after')),
  kind text not null check (kind in ('notice','required')),
  title text not null check (length(trim(title)) between 1 and 160),
  body text not null check (length(trim(body)) between 1 and 6000),
  published boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now()
);
create index edu_outline_notice_placement on public.edu_curriculum_outline_notices(cohort_id,lesson_id,created_at,id);
alter table public.edu_curriculum_outline_notices enable row level security;
revoke all on public.edu_curriculum_outline_notices from public, anon, authenticated;
grant select,insert,update on public.edu_curriculum_outline_notices to service_role;

create function edu_private.edu_validate_outline_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.curriculum_lessons l
    join public.curriculum_weeks w on w.id=l.week_id
    join public.cohorts c on c.course_id=w.course_id
    where l.id=new.lesson_id and c.id=new.cohort_id and c.archived_at is null
    and (not new.published or (w.archived_at is null and l.archived_at is null)))
    then raise exception 'INVALID_OUTLINE_LOCATION'; end if;
  if tg_op='UPDATE' then new.version:=old.version+1; end if;
  return new;
end;
$$;
create trigger edu_validate_outline_notice before insert or update on public.edu_curriculum_outline_notices
for each row execute function edu_private.edu_validate_outline_notice();

create function public.edu_read_outline_notices(p_actor uuid,p_enrollment uuid)
returns table(id uuid,lesson_id uuid,placement text,kind text,title text,body text)
language sql stable security invoker set search_path='' as $$
  select n.id,n.lesson_id,n.placement,n.kind,n.title,n.body from public.edu_curriculum_outline_notices n
  join public.enrollments e on e.cohort_id=n.cohort_id
  join public.cohorts c on c.id=e.cohort_id and c.archived_at is null
  join public.courses course on course.id=c.course_id and course.archived_at is null
  where e.id=p_enrollment and e.user_id=p_actor and n.published
  and n.lesson_id in (select (g->>'lessonId')::uuid
    from jsonb_array_elements(public.edu_read_lesson_progression(p_actor,p_enrollment)) g
    where g->>'isUnlocked'='true')
  order by n.created_at,n.id
$$;
alter table public.edu_curriculum_edition_lessons add column outline_notices jsonb not null default '[]';
create function edu_private.edu_snapshot_outline_notices() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'body',n.body,'kind',n.kind,'placement',n.placement)
    order by n.created_at,n.id),'[]'::jsonb) into new.outline_notices
  from public.edu_curriculum_outline_notices n join public.edu_curriculum_editions e on e.source_cohort_id=n.cohort_id
  where e.id=new.edition_id and n.lesson_id=new.lesson_id and n.published;
  return new;
end;
$$;
create trigger edu_snapshot_outline_notices before insert on public.edu_curriculum_edition_lessons
for each row execute function edu_private.edu_snapshot_outline_notices();

create function public.edu_read_curriculum_edition_outline_with_notices(p_actor uuid,p_enrollment uuid,p_edition uuid,p_lesson uuid default null)
returns table(lesson_id uuid,title text,week_number integer,day_number integer,summary text,keep_work text,apply_steps text,course_id uuid,outline_notices jsonb)
language sql stable security invoker set search_path='' as $$
  select o.*,l.outline_notices from public.edu_read_curriculum_edition_outline(p_actor,p_enrollment,p_edition,p_lesson) o
  join public.edu_curriculum_edition_lessons l on l.edition_id=p_edition and l.lesson_id=o.lesson_id
  order by o.week_number,o.day_number,o.lesson_id
$$;
revoke all on function edu_private.edu_validate_outline_notice(),edu_private.edu_snapshot_outline_notices(),
public.edu_read_outline_notices(uuid,uuid),public.edu_read_curriculum_edition_outline_with_notices(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.edu_read_outline_notices(uuid,uuid),public.edu_read_curriculum_edition_outline_with_notices(uuid,uuid,uuid,uuid) to service_role;
commit;
