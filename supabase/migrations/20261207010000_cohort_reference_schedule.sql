begin;
set local lock_timeout = '4s';

alter table public.edu_curriculum_edition_audiences add column available_from timestamptz;
alter table public.edu_curriculum_editions add column initial_schedule jsonb not null default '{}';
grant update(initial_schedule) on public.edu_curriculum_editions to service_role;
grant update(available_from) on public.edu_curriculum_edition_audiences to service_role;

create function public.edu_publish_scheduled_curriculum_edition(p_actor uuid,p_id uuid,p_source uuid,p_title text,p_audience uuid[],p_notes jsonb,p_baseline boolean,p_parent uuid,p_notice_title text,p_notice_body text,p_schedule jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare course uuid; existing boolean;
begin
  select course_id into strict course from public.cohorts where id=p_source and archived_at is null;
  perform public.edu_assert_media_author(p_actor,course);
  if jsonb_typeof(p_schedule) is distinct from 'object' or (p_baseline and p_schedule<>'{}'::jsonb)
    then raise exception 'EDITION_INVALID'; end if;
  if exists(select 1 from jsonb_each_text(p_schedule) s
    where not exists(select 1 from unnest(p_audience) a where a::text=s.key)
      or s.value is null or not isfinite(s.value::timestamptz)) then raise exception 'EDITION_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtextextended(course::text,120126));
  select exists(select 1 from public.edu_curriculum_editions where id=p_id) into existing;
  perform public.edu_publish_curriculum_edition_with_notice(p_actor,p_id,p_source,p_title,p_audience,p_notes,p_baseline,p_parent,p_notice_title,p_notice_body);
  if existing then
    if exists(select 1 from public.edu_curriculum_editions where id=p_id and initial_schedule<>p_schedule)
      then raise exception 'EDITION_CONFLICT'; end if;
  else
    update public.edu_curriculum_editions set initial_schedule=p_schedule where id=p_id and p_schedule<>'{}'::jsonb;
    update public.edu_curriculum_edition_audiences a set available_from=(p_schedule->>a.cohort_id::text)::timestamptz
      where a.edition_id=p_id and p_schedule ? a.cohort_id::text;
  end if;
  return p_id;
end;
$$;
revoke all on function public.edu_publish_scheduled_curriculum_edition(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.edu_publish_scheduled_curriculum_edition(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid,text,text,jsonb) to service_role;

create or replace function public.edu_read_curriculum_edition_outline(p_actor uuid, p_enrollment uuid, p_edition uuid, p_lesson uuid default null)
returns table(lesson_id uuid, title text, week_number integer, day_number integer,
  summary text, keep_work text, apply_steps text, course_id uuid)
language plpgsql stable security invoker set search_path='' as $$
declare target_cohort uuid; course uuid; baseline_id uuid; gates jsonb;
begin
  select e.cohort_id,e.course_id,b.id into target_cohort,course,baseline_id
  from public.enrollments e
    join public.profiles p on p.id=e.user_id and p.status='active'
    join public.courses c on c.id=e.course_id and c.archived_at is null
    join public.cohorts co on co.id=e.cohort_id and co.course_id=c.id and co.archived_at is null
    join public.edu_curriculum_edition_audiences a on a.cohort_id=co.id and a.edition_id=p_edition
      and (a.available_from is null or a.available_from<=now())
    join public.edu_curriculum_editions v on v.id=a.edition_id and v.course_id=c.id
    join public.edu_curriculum_editions b on b.source_cohort_id=co.id and b.baseline
  where e.id=p_enrollment and e.user_id=p_actor and e.status='active' and e.revoked_at is null
    and (e.access_starts_at is null or e.access_starts_at<=now()) and (e.access_ends_at is null or e.access_ends_at>now());
  if target_cohort is null then raise exception 'EDITION_FORBIDDEN'; end if;
  gates:=public.edu_read_lesson_progression(p_actor,p_enrollment);
  return query
    select l.lesson_id,l.title,l.week_number,l.day_number,l.summary,l.keep_work,l.apply_steps,course
    from public.edu_curriculum_edition_lessons l
    left join public.edu_curriculum_edition_lessons b on b.edition_id=baseline_id and b.lesson_id=l.lesson_id
    left join jsonb_array_elements(gates) g on g->>'lessonId'=l.lesson_id::text
    where l.edition_id=p_edition and (p_lesson is null or l.lesson_id=p_lesson)
      and (g->>'isUnlocked'='true' or
        (g is null and b.lesson_id is null and l.summary<>'' and p_edition<>baseline_id))
    order by l.week_number,l.day_number,l.lesson_id;
end;
$$;

create function public.edu_set_reference_opening(p_actor uuid,p_edition uuid,p_cohort uuid,p_was_assigned boolean,p_expected timestamptz,p_opens timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare course uuid; previous timestamptz; assigned boolean;
begin
  select course_id into strict course from public.edu_curriculum_editions where id=p_edition and not baseline;
  perform public.edu_assert_media_author(p_actor,course);
  if not exists(select 1 from public.cohorts where id=p_cohort and course_id=course and archived_at is null)
    or p_was_assigned is null or (p_opens is not null and not isfinite(p_opens)) then raise exception 'EDITION_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtextextended(course::text,120126));
  select available_from into previous from public.edu_curriculum_edition_audiences where edition_id=p_edition and cohort_id=p_cohort;
  assigned:=found;
  if assigned and previous is not distinct from p_opens then return; end if;
  if assigned<>p_was_assigned or previous is distinct from p_expected then raise exception 'EDITION_CONFLICT'; end if;
  if not exists(select 1 from public.edu_curriculum_editions where source_cohort_id=p_cohort and baseline) then
    perform public.edu_publish_curriculum_edition(p_actor,gen_random_uuid(),p_cohort,
      (select left(name,140)||' 기본 커리큘럼' from public.cohorts where id=p_cohort),array[p_cohort],'[]',true,null);
  end if;
  insert into public.edu_curriculum_edition_audiences(edition_id,cohort_id,available_from)
    values(p_edition,p_cohort,p_opens) on conflict(edition_id,cohort_id) do update set available_from=excluded.available_from;
end;
$$;
revoke all on function public.edu_set_reference_opening(uuid,uuid,uuid,boolean,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.edu_set_reference_opening(uuid,uuid,uuid,boolean,timestamptz,timestamptz) to service_role;


-- Use the same database clock for the list, deep links, questions and file downloads.
create function public.edu_list_open_curriculum_editions(p_actor uuid,p_enrollment uuid)
returns table(id uuid,title text,course_id uuid,created_at timestamptz,baseline boolean,notice_title text,notice_body text)
language sql stable security invoker set search_path='' as $$
  select ed.id,ed.title,ed.course_id,ed.created_at,ed.baseline,ed.notice_title,ed.notice_body
  from public.enrollments e join public.profiles p on p.id=e.user_id and p.status='active'
  join public.cohorts c on c.id=e.cohort_id and c.course_id=e.course_id and c.archived_at is null
  join public.courses product on product.id=e.course_id and product.archived_at is null
  join public.edu_curriculum_edition_audiences a on a.cohort_id=c.id
  join public.edu_curriculum_editions ed on ed.id=a.edition_id and ed.course_id=e.course_id
  where e.id=p_enrollment and e.user_id=p_actor and e.status='active' and e.revoked_at is null
    and (e.access_starts_at is null or e.access_starts_at<=now()) and (e.access_ends_at is null or e.access_ends_at>now())
    and (a.available_from is null or a.available_from<=now())
  order by ed.created_at desc,ed.id
$$;
revoke all on function public.edu_list_open_curriculum_editions(uuid,uuid) from public,anon,authenticated;
grant execute on function public.edu_list_open_curriculum_editions(uuid,uuid) to service_role;
commit;
