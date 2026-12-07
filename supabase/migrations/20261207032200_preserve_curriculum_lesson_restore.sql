begin;
set local lock_timeout='5s';

create or replace function public.edu_set_curriculum_archive(
  p_actor uuid,
  p_course uuid,
  p_kind text,
  p_id uuid,
  p_archived boolean,
  p_reassign_on_conflict boolean default false
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  track_id uuid;
  affected integer := 0;
  target_week uuid;
  target_week_number integer;
  original_week_number integer;
  target_archived_at timestamptz;
  upper_number integer;
  target_day integer;
  original_day integer;
begin
  if p_kind not in ('week','lesson') or p_archived is null or p_reassign_on_conflict is null then
    raise exception 'CURRICULUM_INVALID';
  end if;
  if not exists(
    select 1 from public.profiles p
    where p.id=p_actor and p.status='active'
      and (p.role='admin' or (p.role='staff' and exists(
        select 1 from public.site_settings s
        where s.key='edu_staff_permissions_'||p_actor::text
          and s.value->'products'='true'::jsonb
      )))
  ) then raise exception 'CURRICULUM_FORBIDDEN'; end if;

  perform 1 from public.courses where id=p_course for update;
  if not found then raise exception 'CURRICULUM_NOT_FOUND'; end if;

  if p_kind='week' then
    select week_number, archived_at, curriculum_track_id into target_week_number, target_archived_at, track_id
      from public.curriculum_weeks where id=p_id and course_id=p_course for update;
    if not found then raise exception 'CURRICULUM_NOT_FOUND'; end if;
    original_week_number := target_week_number;

    if not p_archived and target_archived_at is not null and exists(
      select 1 from public.curriculum_weeks w
      where w.course_id=p_course and w.curriculum_track_id is not distinct from track_id and w.id<>p_id and w.archived_at is null
        and w.week_number=target_week_number
    ) then
      if not p_reassign_on_conflict then raise exception 'CURRICULUM_WEEK_NUMBER_IN_USE'; end if;
      select greatest(1, coalesce(max(w.week_number) + 1, 1)) into upper_number
        from public.curriculum_weeks w
        where w.course_id=p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null and w.week_number > 0;
      select min(candidate.week_number) into target_week_number
        from generate_series(1, upper_number) as candidate(week_number)
        where not exists (
          select 1 from public.curriculum_weeks w
          where w.course_id=p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null
            and w.id<>p_id and w.week_number=candidate.week_number
        );
      if target_week_number is null then target_week_number := upper_number + 1; end if;
      update public.curriculum_weeks set week_number=target_week_number
        where id=p_id and course_id=p_course;
    end if;

    update public.curriculum_weeks
      set archived_at=case when p_archived then now() else null end,
          is_published=case when p_archived then false else is_published end
      where id=p_id and course_id=p_course;
    get diagnostics affected=row_count;

    -- A restored week remains private. Restore its lessons separately so the
    -- operator can review each item before it appears in the active outline.
    if p_archived then
      update public.curriculum_lessons
        set archived_at=now(), is_published=false
        where week_id=p_id and archived_at is null;
      update public.curriculum_missions m
        set archived_at=now(), is_published=false, archived_by_curriculum=true
        from public.curriculum_lessons l
        where m.lesson_id=l.id and l.week_id=p_id and m.archived_at is null;
    end if;
  else
    select l.week_id,l.day_number,l.archived_at into target_week,target_day,target_archived_at
      from public.curriculum_lessons l
      join public.curriculum_weeks w on w.id=l.week_id
      where l.id=p_id and w.course_id=p_course
      for update of l,w;
    if target_week is null then raise exception 'CURRICULUM_NOT_FOUND'; end if;
    if not p_archived and exists(select 1 from public.curriculum_weeks where id=target_week and archived_at is not null) then
      raise exception 'CURRICULUM_PARENT_ARCHIVED';
    end if;

    original_day := target_day;
    if not p_archived and target_archived_at is not null and exists (
      select 1 from public.curriculum_lessons
      where week_id=target_week and archived_at is null and id<>p_id and day_number=target_day
    ) then
      if not p_reassign_on_conflict then raise exception 'CURRICULUM_LESSON_NUMBER_IN_USE'; end if;
      select max(day_number)+1 into target_day from public.curriculum_lessons
        where week_id=target_week and archived_at is null;
      update public.curriculum_lessons set day_number=target_day,display_order=target_day where id=p_id;
    end if;

    update public.curriculum_lessons
      set archived_at=case when p_archived then now() else null end,
          is_published=false
      where id=p_id and week_id=target_week;
    get diagnostics affected=row_count;
    update public.curriculum_missions
      set archived_at=case when p_archived then now() else null end,
          is_published=false,
          archived_by_curriculum=p_archived
      where lesson_id=p_id and ((p_archived and archived_at is null) or (not p_archived and archived_by_curriculum));
  end if;

  if affected<>1 then raise exception 'CURRICULUM_NOT_FOUND'; end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,after_data)
    values(p_actor,
      case when p_archived then 'curriculum.item_archived' else 'curriculum.item_restored' end,
      case when p_kind='week' then 'curriculum_week' else 'curriculum_lesson' end,
      p_id::text,
      jsonb_build_object(
        'course_id',p_course,'kind',p_kind,'archived',p_archived,'affected',affected,
        'previous_week_number',original_week_number,'week_number',target_week_number,
        'previous_day_number',original_day,'day_number',target_day,
        'week_number_changed',original_week_number is distinct from target_week_number
      ));
  return jsonb_build_object(
    'id',p_id,'kind',p_kind,'archived',p_archived,'affected',affected,
    'week_number',target_week_number,'previous_week_number',original_week_number,
    'day_number',target_day,'previous_day_number',original_day
  );
end;
$$;

commit;
