begin;
set local lock_timeout='5s';

create table public.edu_curriculum_tracks (
  id uuid primary key, course_id uuid not null references public.courses(id),
  title text not null check(length(btrim(title)) between 1 and 160),
  source_track_id uuid references public.edu_curriculum_tracks(id),
  source_edition_id uuid references public.edu_curriculum_editions(id),
  created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
  unique(course_id,id)
);
alter table public.edu_curriculum_tracks enable row level security;
revoke all on public.edu_curriculum_tracks from public,anon,authenticated;
grant select, insert on public.edu_curriculum_tracks to service_role;
alter table public.curriculum_weeks add column curriculum_track_id uuid,
  add foreign key(course_id,curriculum_track_id) references public.edu_curriculum_tracks(course_id,id);
alter table public.cohorts add column curriculum_track_id uuid,
  add foreign key(course_id,curriculum_track_id) references public.edu_curriculum_tracks(course_id,id);
alter table public.edu_curriculum_editions add column source_track_id uuid references public.edu_curriculum_tracks(id);
create function edu_private.remember_edition_track() returns trigger language plpgsql set search_path='' as $$
begin
  select curriculum_track_id into new.source_track_id from public.cohorts where id=new.source_cohort_id;
  return new;
end;
$$;
create trigger remember_edition_track before insert on public.edu_curriculum_editions for each row execute function edu_private.remember_edition_track();

alter table public.curriculum_lessons add column source_lesson_id uuid references public.curriculum_lessons(id);
drop index public.curriculum_weeks_active_course_week_number_key;
create unique index curriculum_weeks_active_course_week_number_key on public.curriculum_weeks(course_id,week_number)
  where archived_at is null and curriculum_track_id is null;
create unique index curriculum_weeks_active_track_week_number_key on public.curriculum_weeks(curriculum_track_id,week_number)
  where archived_at is null and curriculum_track_id is not null;

create function public.edu_copy_curriculum_track(p_actor uuid,p_course uuid,p_id uuid,p_title text,p_source_track uuid,p_edition uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare prior public.edu_curriculum_tracks%rowtype; w record; item record; mission record; new_week uuid; new_lesson uuid; new_mission uuid; doc jsonb; form jsonb;
begin
  perform public.edu_assert_media_author(p_actor,p_course);
  perform 1 from public.courses where id=p_course and archived_at is null for update;
  if not found or p_id is null or p_title is null or length(btrim(p_title)) not between 1 and 160 then raise exception 'TRACK_INVALID'; end if;
  select * into prior from public.edu_curriculum_tracks where id=p_id;
  if found then
    if (prior.course_id,prior.created_by,prior.title,prior.source_track_id,prior.source_edition_id) is distinct from
      (p_course,p_actor,btrim(p_title),p_source_track,p_edition) then raise exception 'TRACK_CONFLICT'; end if;
    return p_id;
  end if;
  if p_source_track is not null and not exists(select 1 from public.edu_curriculum_tracks where id=p_source_track and course_id=p_course)
    then raise exception 'TRACK_INVALID'; end if;
  if p_edition is not null and not exists(select 1 from public.edu_curriculum_editions e join public.cohorts c on c.id=e.source_cohort_id
    where e.course_id=p_course and e.id=p_edition and e.source_track_id is not distinct from p_source_track) then raise exception 'TRACK_INVALID'; end if;
  perform edu_private.lock_curriculum_for_baseline();
  insert into public.edu_curriculum_tracks(id,course_id,title,created_by,source_track_id,source_edition_id)
    values(p_id,p_course,btrim(p_title),p_actor,p_source_track,p_edition);
  for w in select * from public.curriculum_weeks where course_id=p_course and archived_at is null
    and curriculum_track_id is not distinct from p_source_track order by week_number loop
    if p_edition is not null and not exists(select 1 from public.edu_curriculum_edition_lessons s join public.curriculum_lessons l on l.id=s.lesson_id
      where s.edition_id=p_edition and l.week_id=w.id) then continue; end if;
    new_week:=gen_random_uuid();
    insert into public.curriculum_weeks(id,course_id,curriculum_track_id,week_number,title,goal,is_published,display_order)
      values(new_week,p_course,p_id,w.week_number,w.title,w.goal,w.is_published,w.display_order);
    for item in select l.*,s.title as edition_title,s.body,s.external_url,s.video,s.resource_name,s.resource_path,
        av.payload,v.document,lc.lesson_id as content_id,lc.body_text,lc.vod_url,lc.resource_name as native_resource_name,lc.resource_storage_path,lc.external_url as native_external
      from public.curriculum_lessons l
      left join public.lesson_contents lc on lc.lesson_id=l.id
      left join public.edu_curriculum_edition_lessons s on s.edition_id=p_edition and s.lesson_id=l.id
      left join public.edu_lesson_author_versions av on av.id=s.author_revision and av.lesson_id=l.id
      left join public.edu_lesson_block_heads h on h.lesson_id=l.id
      left join public.edu_lesson_block_versions v on v.lesson_id=l.id and v.id=case when p_edition is null then h.revision else s.revision end
      where l.week_id=w.id and l.archived_at is null and (p_edition is null or s.lesson_id is not null) loop
      new_lesson:=gen_random_uuid();
      form:=item.payload->'form';
      doc:=case when item.payload is null then item.document when (item.payload#>>'{blocks,active}')::boolean then item.payload#>'{blocks,document}' end;
      insert into public.curriculum_lessons(id,week_id,source_lesson_id,day_number,title,description,content_type,duration_label,is_preview,is_published,display_order,access_mode)
        values(new_lesson,new_week,coalesce(item.source_lesson_id,item.id),item.day_number,coalesce(item.edition_title,item.title),
          coalesce(form#>>'{basic,description}',item.description),coalesce(form->>'format',item.content_type),
          coalesce(form#>>'{basic,duration_label}',item.duration_label),false,item.is_published,item.display_order,item.access_mode);
      if form is not null and doc is null then
        insert into public.lesson_contents(lesson_id,body_text,vod_url,external_url,resource_storage_path,resource_name)
          values(new_lesson,case when form->>'format'='text' then form->>'bodyText' end,
            case when form->>'format'='vod' then form->>'videoUrl' end,
            case when form->>'format'='link' then form->>'externalUrl' end,
            case when form->>'format'='material' and item.resource_path=form->>'resourcePath' then item.resource_path end,
            form->>'resourceName');
      elsif p_edition is null and item.content_id is not null then
        insert into public.lesson_contents(lesson_id,body_text,vod_url,external_url,resource_storage_path,resource_name)
          values(new_lesson,item.body_text,item.vod_url,item.native_external,item.resource_storage_path,item.native_resource_name);
      elsif p_edition is not null and num_nonnulls(item.body,item.video,item.external_url,item.resource_path)>0 then
        insert into public.lesson_contents(lesson_id,body_text,vod_url,external_url,resource_storage_path,resource_name)
          values(new_lesson,item.body,item.video,item.external_url,item.resource_path,item.resource_name);
      end if;
      if doc is not null then perform public.edu_save_lesson_blocks(p_actor,new_lesson,null,gen_random_uuid(),doc); end if;
      perform public.edu_configure_ongoing(p_actor,new_lesson,cadence,gen_random_uuid()) from public.edu_ongoing_rules where lesson_id=item.id;
      for mission in select * from public.curriculum_missions where lesson_id=item.id and archived_at is null loop
        new_mission:=gen_random_uuid();
        insert into public.curriculum_missions(id,lesson_id,title,instructions,is_required,submission_type,is_published)
          values(new_mission,new_lesson,mission.title,mission.instructions,mission.is_required,mission.submission_type,mission.is_published);
        if to_jsonb(mission) ? 'form_schema' then
          execute 'update public.curriculum_missions set form_schema=$1 where id=$2' using to_jsonb(mission)->'form_schema',new_mission;
        end if;
        insert into public.mission_quizzes(mission_id,revision,questions,pass_percent)
          select new_mission,gen_random_uuid(),questions,pass_percent from public.mission_quizzes where mission_id=mission.id;
      end loop;
    end loop;
  end loop;
  if p_edition is not null and (select count(*) from public.edu_curriculum_edition_lessons where edition_id=p_edition) <>
    (select count(*) from public.curriculum_lessons l join public.curriculum_weeks w2 on w2.id=l.week_id where w2.curriculum_track_id=p_id)
    then raise exception 'TRACK_SOURCE_CHANGED'; end if;
  return p_id;
end;
$$;

create function public.edu_assign_curriculum_track(p_actor uuid,p_cohort uuid,p_expected uuid,p_track uuid)
returns void language plpgsql security definer set search_path='' as $$
declare target public.cohorts%rowtype;
begin
  select * into strict target from public.cohorts where id=p_cohort and archived_at is null for update;
  perform public.edu_assert_media_author(p_actor,target.course_id);
  if target.curriculum_track_id is not distinct from p_track then return; end if;
  if target.curriculum_track_id is distinct from p_expected then raise exception 'TRACK_CONFLICT'; end if;
  if p_track is not null and not exists(select 1 from public.edu_curriculum_tracks where course_id=target.course_id and id=p_track)
    then raise exception 'TRACK_INVALID'; end if;
  -- Admissions and curriculum selection serialize on the cohort FK. Never repoint an existing enrollment.
  if exists(select 1 from public.enrollments where cohort_id=p_cohort)
    or exists(select 1 from public.edu_curriculum_editions where source_cohort_id=p_cohort and baseline)
    then raise exception 'TRACK_IN_USE'; end if;
  update public.edu_cohort_lesson_visibility set is_published=false where cohort_id=p_cohort and is_published;
  update public.edu_cohort_week_visibility set is_published=false where cohort_id=p_cohort and is_published;
  update public.cohorts set curriculum_track_id=p_track where id=p_cohort;
  insert into public.edu_cohort_week_visibility(cohort_id,week_id,is_published)
    select p_cohort,id,true from public.curriculum_weeks where course_id=target.course_id and curriculum_track_id is not distinct from p_track and archived_at is null and is_published
    on conflict(cohort_id,week_id) do update set is_published=true;
  insert into public.edu_cohort_lesson_visibility(cohort_id,lesson_id,is_published)
    select p_cohort,l.id,true from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
    where w.course_id=target.course_id and w.curriculum_track_id is not distinct from p_track and w.archived_at is null and l.archived_at is null and l.is_published
    on conflict(cohort_id,lesson_id) do update set is_published=true;
end;
$$;

create function edu_private.check_cohort_curriculum_track() returns trigger language plpgsql set search_path='' as $$
declare w public.curriculum_weeks%rowtype; c public.cohorts%rowtype;
begin
  if not new.is_published then return new; end if;
  select * into strict c from public.cohorts where id=new.cohort_id for share;
  if tg_table_name='edu_cohort_week_visibility' then select * into strict w from public.curriculum_weeks where id=new.week_id;
  else select cw.* into strict w from public.curriculum_weeks cw join public.curriculum_lessons l on l.week_id=cw.id where l.id=new.lesson_id; end if;
  if (w.course_id,w.curriculum_track_id) is distinct from (c.course_id,c.curriculum_track_id) then raise exception 'TRACK_MISMATCH'; end if;
  return new;
end;
$$;
create trigger check_week_track before insert or update on public.edu_cohort_week_visibility for each row execute function edu_private.check_cohort_curriculum_track();
create trigger check_lesson_track before insert or update on public.edu_cohort_lesson_visibility for each row execute function edu_private.check_cohort_curriculum_track();

revoke all on function public.edu_copy_curriculum_track(uuid,uuid,uuid,text,uuid,uuid),public.edu_assign_curriculum_track(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.edu_copy_curriculum_track(uuid,uuid,uuid,text,uuid,uuid),public.edu_assign_curriculum_track(uuid,uuid,uuid,uuid) to service_role;

create or replace function public.edu_create_track_week(
  p_actor uuid,
  p_request uuid,
  p_course uuid,
  p_title text,
  p_goal text, p_track uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  receipt public.edu_mutation_receipts%rowtype;
  request_fingerprint text;
  next_number integer;
  upper_number integer;
  created_id uuid;
  created_row jsonb;
begin
  if p_request is null or p_course is null or nullif(trim(coalesce(p_title, '')), '') is null
    or char_length(trim(p_title)) > 300 or char_length(coalesce(p_goal, '')) > 10000 then
    raise exception using errcode = '22023', message = 'WEEK_INVALID';
  end if;
  if not exists(
    select 1 from public.profiles p
    where p.id = p_actor and p.status = 'active'
      and (p.role = 'admin' or (p.role = 'staff' and exists(
        select 1 from public.site_settings s
        where s.key = 'edu_staff_permissions_' || p_actor::text
          and s.value->'products' = 'true'::jsonb
      )))
  ) then raise exception using errcode = '42501', message = 'CURRICULUM_FORBIDDEN'; end if;

  perform 1 from public.courses where id = p_course for update;
  if not found then raise exception using errcode = 'P0001', message = 'WEEK_COURSE_NOT_FOUND'; end if;

  request_fingerprint := md5('curriculum_weeks' || jsonb_build_object(
    'course_id', p_course,
    'title', trim(p_title),
    'goal', nullif(trim(coalesce(p_goal, '')), ''),
    'is_published', false
  )::text);
  if p_track is not null then
    if not exists(select 1 from public.edu_curriculum_tracks where id=p_track and course_id=p_course) then raise exception 'TRACK_INVALID'; end if;
    request_fingerprint:=md5(request_fingerprint||p_track::text);
  end if;
  insert into public.edu_mutation_receipts(actor_id, request_id, target_table, fingerprint)
    values (p_actor, p_request, 'curriculum_weeks', request_fingerprint)
    on conflict do nothing;
  select * into receipt from public.edu_mutation_receipts
    where actor_id = p_actor and request_id = p_request for update;
  if receipt.fingerprint is distinct from request_fingerprint or receipt.target_table <> 'curriculum_weeks' then
    raise exception using errcode = 'P0001', message = '같은 요청 ID로 다른 내용을 저장할 수 없습니다.';
  end if;
  if receipt.result is not null then return receipt.result; end if;

  select greatest(1, coalesce(max(w.week_number) + 1, 1)) into upper_number
    from public.curriculum_weeks w
    where w.course_id = p_course and w.curriculum_track_id is not distinct from p_track and w.archived_at is null and w.week_number > 0;
  select min(candidate.week_number) into next_number
    from generate_series(1, upper_number) as candidate(week_number)
    where not exists (
      select 1 from public.curriculum_weeks w
      where w.course_id = p_course and w.curriculum_track_id is not distinct from p_track and w.archived_at is null
        and w.week_number = candidate.week_number
    );
  if next_number is null then next_number := upper_number + 1; end if;

  insert into public.curriculum_weeks(course_id, curriculum_track_id, week_number, title, goal, is_published, display_order)
    values (p_course, p_track, next_number, trim(p_title), nullif(trim(coalesce(p_goal, '')), ''), false, next_number - 1)
    returning id into created_id;
  select to_jsonb(w) into created_row from public.curriculum_weeks w where w.id = created_id;
  update public.edu_mutation_receipts set result = created_row
    where actor_id = p_actor and request_id = p_request;
  return created_row;
end;
$$;
revoke all on function public.edu_create_track_week(uuid,uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.edu_create_track_week(uuid,uuid,uuid,text,text,uuid) to service_role;
create or replace function public.edu_create_curriculum_week(p_actor uuid,p_request uuid,p_course uuid,p_title text,p_goal text default null)
returns jsonb language sql security invoker set search_path='' as $$
  select public.edu_create_track_week(p_actor,p_request,p_course,p_title,p_goal,null);
$$;

create or replace function public.edu_admin_reorder_weeks(p_actor uuid, p_course uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  track_id uuid;
  onboarding_id uuid;
  expected_count integer;
  changed_count integer;
  before_order jsonb;
  after_order jsonb;
  max_number integer;
begin
  if not public.mission_operator_allowed(p_actor, 'products') then
    raise exception using errcode = '42501', message = '상품 관리 권한이 필요합니다.';
  end if;
  if p_course is null
    or coalesce(cardinality(p_ids), 0) not between 1 and 1000
    or (select count(distinct id) from unnest(p_ids) as supplied(id)) <> cardinality(p_ids) then
    raise exception using errcode = '22023', message = '상품과 주차 목록을 다시 확인해 주세요.';
  end if;

  perform 1 from public.courses where id = p_course for update;
  if not found then
    raise exception using errcode = 'P0002', message = '상품을 찾을 수 없습니다.';
  end if;

  select curriculum_track_id into strict track_id from public.curriculum_weeks where id=p_ids[1] and course_id=p_course;
  perform 1 from public.curriculum_weeks where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null order by id for update;
  select count(*) into expected_count from public.curriculum_weeks where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null;
  if expected_count <> cardinality(p_ids)
    or exists (
      select 1 from public.curriculum_weeks w
      where w.course_id = p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null and not (w.id = any(p_ids))
    )
    or exists (
      select 1 from unnest(p_ids) as supplied(id)
      where not exists (select 1 from public.curriculum_weeks w where w.id = supplied.id and w.course_id = p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null)
    ) then
    raise exception using errcode = 'PT409', message = '주차 목록이 변경되었습니다. 새로고침한 뒤 다시 시도해 주세요.';
  end if;

  select id into onboarding_id from public.curriculum_weeks
    where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null and week_number = 0;
  if onboarding_id is not null and p_ids[array_lower(p_ids, 1)] is distinct from onboarding_id then
    raise exception using errcode = '22023', message = '0주차 온보딩은 첫 번째 순서를 유지해야 합니다.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'week_number', week_number) order by week_number), '[]'::jsonb)
    into before_order from public.curriculum_weeks where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null;
  select coalesce(max(week_number), 0) into max_number
    from public.curriculum_weeks where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null;

  update public.curriculum_weeks as w
  set week_number = max_number + supplied.position::integer, updated_at = now()
  from unnest(p_ids) with ordinality as supplied(id, position)
  where w.id = supplied.id and w.course_id = p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null;
  update public.curriculum_weeks as w
  set week_number = supplied.position::integer - case when onboarding_id is null then 0 else 1 end, updated_at = now()
  from unnest(p_ids) with ordinality as supplied(id, position)
  where w.id = supplied.id and w.course_id = p_course and w.curriculum_track_id is not distinct from track_id and w.archived_at is null;
  get diagnostics changed_count = row_count;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'week_number', week_number) order by week_number), '[]'::jsonb)
    into after_order from public.curriculum_weeks where course_id = p_course and curriculum_track_id is not distinct from track_id and archived_at is null;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, before_data, after_data)
    values (p_actor, 'curriculum.weeks_reordered', 'curriculum_weeks', p_course::text, before_order, after_order);
  return changed_count;
end;
$$;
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
    select l.week_id into target_week
      from public.curriculum_lessons l
      join public.curriculum_weeks w on w.id=l.week_id
      where l.id=p_id and w.course_id=p_course
      for update of l,w;
    if target_week is null then raise exception 'CURRICULUM_NOT_FOUND'; end if;
    if not p_archived and exists(select 1 from public.curriculum_weeks where id=target_week and archived_at is not null) then
      raise exception 'CURRICULUM_PARENT_ARCHIVED';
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
        'week_number_changed',original_week_number is distinct from target_week_number
      ));
  return jsonb_build_object(
    'id',p_id,'kind',p_kind,'archived',p_archived,'affected',affected,
    'week_number',target_week_number,'previous_week_number',original_week_number
  );
end;
$$;
create or replace function public.edu_save_lesson_blocks(p_actor uuid,p_lesson uuid,p_expected_revision uuid,p_new_revision uuid,p_document jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare target_track uuid; head_id uuid; v public.edu_lesson_block_versions%rowtype; course uuid; progression jsonb;
begin
  select w.curriculum_track_id into target_track from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id where l.id=p_lesson;
  perform public.edu_assert_block_access(p_actor,p_lesson,null,true);
  if p_new_revision is null or p_document is null then raise exception 'BLOCK_INVALID'; end if;
  select w.course_id into course from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id where l.id=p_lesson;
  perform pg_advisory_xact_lock(hashtextextended(course::text, 261029));
  progression:=p_document->'progression';
  if progression is not null then
    if jsonb_typeof(progression) is distinct from 'object' or coalesce(progression->>'track','') not in ('daily','learning') or
      jsonb_typeof(progression->'dayNumber') is distinct from 'number' or (progression->>'dayNumber')!~'^[0-9]+$' or
      (progression->>'dayNumber')::integer not between 1 and 30 then raise exception 'BLOCK_INVALID'; end if;
    if exists(select 1 from public.edu_lesson_block_heads h join public.edu_lesson_block_versions existing_version on existing_version.id=h.revision
      join public.curriculum_lessons l on l.id=h.lesson_id join public.curriculum_weeks w on w.id=l.week_id
      where h.lesson_id<>p_lesson and w.course_id=course and w.curriculum_track_id is not distinct from target_track and l.archived_at is null and w.archived_at is null
      and existing_version.document->'progression'->>'track'=progression->>'track' and existing_version.document->'progression'->'dayNumber'=progression->'dayNumber') then raise exception 'BLOCK_PROGRESSION_DUPLICATE'; end if;
    if (progression->>'track'='daily' and p_document->'completion'->>'mode' is distinct from 'mentor') or
      (progression->>'track'='learning' and (p_document->'completion'->>'mode' is distinct from 'self' or p_document->'completion'->'requireQuizPass' is distinct from 'true'::jsonb or
       exists(select 1 from jsonb_array_elements(p_document->'blocks') b where b->>'type'='quiz' and b->'quiz'->'passPercent' is distinct from '100'::jsonb))) then raise exception 'BLOCK_INVALID'; end if;
  end if;
  -- Lock a row that already exists even for the first edit: two authors cannot
  -- both create competing initial versions and silently replace one another.
  perform 1 from public.curriculum_lessons where id=p_lesson for update;
  select * into v from public.edu_lesson_block_versions where id=p_new_revision;
  if found then
    if v.lesson_id<>p_lesson or v.created_by<>p_actor or v.document<>p_document then raise exception 'BLOCK_REQUEST_REUSED'; end if;
    return jsonb_build_object('revision',v.id);
  end if;
  select revision into head_id from public.edu_lesson_block_heads where lesson_id=p_lesson;
  if head_id is distinct from p_expected_revision then raise exception 'BLOCK_CONTENT_CHANGED'; end if;
  insert into public.edu_lesson_block_versions(id,lesson_id,document,created_by) values(p_new_revision,p_lesson,p_document,p_actor);
  insert into public.edu_lesson_block_heads(lesson_id,revision) values(p_lesson,p_new_revision)
    on conflict(lesson_id) do update set revision=excluded.revision;
  return jsonb_build_object('revision',p_new_revision);
end;
$$;
create or replace function public.edu_lesson_progression_gate(p_enrollment uuid,p_lesson uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare target_track uuid; progression jsonb; course uuid; ordinal integer; track text; cap integer; reached integer; unlocked boolean; automatic boolean:=false; reason text:=''; frontier_week integer; frontier_day integer; frontier_id uuid;
begin
  select w.curriculum_track_id into target_track from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id where l.id=p_lesson;
  select v.document->'progression',w.course_id into progression,course from public.edu_lesson_block_heads h
    join public.edu_lesson_block_versions v on v.id=h.revision join public.curriculum_lessons l on l.id=h.lesson_id
    join public.curriculum_weeks w on w.id=l.week_id where h.lesson_id=p_lesson;
  if exists(select 1 from public.edu_ongoing_rules where lesson_id=p_lesson) then
    if not exists(select 1 from public.enrollments where id=p_enrollment and course_id=course) then raise exception 'BLOCK_FORBIDDEN';end if;
    unlocked:=exists(select 1 from public.edu_enrollment_progression_grants where enrollment_id=p_enrollment and daily_open_through>28)
      or exists(select 1 from public.lesson_progress p join public.edu_lesson_block_heads h on h.lesson_id=p.lesson_id
        join public.edu_lesson_block_versions v on v.id=h.revision join public.curriculum_lessons done_l on done_l.id=p.lesson_id
        join public.curriculum_weeks done_w on done_w.id=done_l.week_id
        where p.enrollment_id=p_enrollment and p.completed_at is not null and done_w.course_id=course
          and v.document->'progression'->>'track'='daily' and (v.document->'progression'->>'dayNumber')::integer>=28);
    return jsonb_build_object('lessonId',p_lesson,'isUnlocked',unlocked,'automaticApproval',false,'track',null,'dayNumber',null,
      'ongoing',true,'reason',case when unlocked then '' else '28일차 데일리 미션을 승인받은 뒤 이용할 수 있습니다.' end);
  end if;
  if progression is null then
    -- Untracked lessons (including onboarding) also require explicit completion.
    -- Completed lessons remain revisitable when an earlier lesson is added later.
    select w.course_id into course from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id where l.id=p_lesson;
    if not exists(select 1 from public.enrollments where id=p_enrollment and course_id=course) then raise exception 'BLOCK_FORBIDDEN'; end if;
    -- The highest earned active lesson anchors the learner's existing frontier.
    -- Evaluate it once, independently of the number of inserted prerequisites.
    select done_w.week_number,done_l.day_number,done_l.id into frontier_week,frontier_day,frontier_id
      from public.lesson_progress earned
      join public.curriculum_lessons done_l on done_l.id=earned.lesson_id
      join public.curriculum_weeks done_w on done_w.id=done_l.week_id
      left join public.edu_lesson_block_heads dh on dh.lesson_id=done_l.id
      left join public.edu_lesson_block_versions dv on dv.id=dh.revision
      where earned.enrollment_id=p_enrollment and earned.completed_at is not null
        and done_w.course_id=course and done_l.archived_at is null and done_w.archived_at is null
        and dv.document->'progression' is null
        and not exists(select 1 from public.edu_ongoing_rules where lesson_id=done_l.id)
      order by done_w.week_number desc,done_l.day_number desc,done_l.id desc limit 1;
    unlocked:=exists(select 1 from public.edu_preserved_lesson_access a
        join public.enrollments e on e.id=a.enrollment_id and e.cohort_id=a.cohort_id
        where a.enrollment_id=p_enrollment and a.lesson_id=p_lesson and not a.legacy
          and edu_private.edu_cohort_lesson_visible(a.cohort_id,p_lesson))
      or exists(select 1 from public.lesson_progress where enrollment_id=p_enrollment and lesson_id=p_lesson and completed_at is not null)
      or not exists(
        select 1 from public.curriculum_lessons prev
        join public.curriculum_weeks pw on pw.id=prev.week_id
        join public.curriculum_lessons current on current.id=p_lesson
        join public.curriculum_weeks cw on cw.id=current.week_id
        join public.enrollments e on e.id=p_enrollment
        left join public.edu_lesson_block_heads ph on ph.lesson_id=prev.id
        left join public.edu_lesson_block_versions pv on pv.id=ph.revision
        where pw.course_id=course and (pw.week_number,prev.day_number,prev.id)<(cw.week_number,current.day_number,current.id)
          and edu_private.edu_cohort_lesson_visible(e.cohort_id,prev.id)
          and pv.document->'progression' is null
          and not exists(select 1 from public.edu_ongoing_rules where lesson_id=prev.id)
          and not exists(select 1 from public.lesson_progress p where p.enrollment_id=p_enrollment and p.lesson_id=prev.id and p.completed_at is not null)
          and prev.archived_at is null and pw.archived_at is null
          and (frontier_id is null or (pw.week_number,prev.day_number,prev.id)>(frontier_week,frontier_day,frontier_id))
      );
    return jsonb_build_object('lessonId',p_lesson,'isUnlocked',unlocked,'automaticApproval',false,'track',null,'dayNumber',null,'reason',case when unlocked then '' else '앞 학습에서 학습 완료하기를 눌러 주세요.' end);
  end if;
  track:=progression->>'track'; ordinal:=(progression->>'dayNumber')::integer;
  if coalesce(track,'') not in ('daily','learning') or ordinal not between 1 and 30 then raise exception 'BLOCK_INVALID'; end if;
  if not exists(select 1 from public.enrollments where id=p_enrollment and course_id=course) then raise exception 'BLOCK_FORBIDDEN'; end if;
  -- Ambiguous mappings (including an operator restoring an archived duplicate)
  -- must not accidentally unlock the wrong lesson.
  if (select count(*) from public.edu_lesson_block_heads h join public.edu_lesson_block_versions v on v.id=h.revision
      join public.curriculum_lessons l on l.id=h.lesson_id join public.curriculum_weeks w on w.id=l.week_id
      where w.course_id=course and w.curriculum_track_id is not distinct from target_track and l.archived_at is null and w.archived_at is null
        and v.document->'progression'=progression)>1 then raise exception 'BLOCK_PROGRESSION_DUPLICATE'; end if;
  if track='daily' then
    select s.auto_approve_through_week*5 into cap from public.edu_cohort_progression_settings s join public.enrollments e on e.cohort_id=s.cohort_id where e.id=p_enrollment;
    select greatest(1,coalesce(max((v.document->'progression'->>'dayNumber')::integer)+1,1),
      coalesce((select daily_open_through from public.edu_enrollment_progression_grants where enrollment_id=p_enrollment),1)) into reached
      from public.lesson_progress p join public.edu_lesson_block_heads h on h.lesson_id=p.lesson_id join public.edu_lesson_block_versions v on v.id=h.revision
      join public.curriculum_lessons done_l on done_l.id=p.lesson_id join public.curriculum_weeks done_w on done_w.id=done_l.week_id
      where done_w.course_id=course and p.enrollment_id=p_enrollment and p.completed_at is not null and v.document->'progression'->>'track'='daily';
    unlocked:=ordinal<=least(reached,coalesce(cap,31)); automatic:=cap is not null and ordinal<=cap;
    if not unlocked then reason:=case when cap is not null and ordinal>cap then '아직 공개하지 않은 주차입니다. 운영자의 안내를 기다려 주세요.' else '이전 데일리 미션의 승인이 끝나면 열립니다.' end; end if;
  else
    unlocked:=ordinal=1 or exists(select 1 from public.lesson_progress p join public.edu_lesson_block_heads h on h.lesson_id=p.lesson_id
      join public.edu_lesson_block_versions v on v.id=h.revision join public.curriculum_lessons done_l on done_l.id=p.lesson_id join public.curriculum_weeks done_w on done_w.id=done_l.week_id
      where done_w.course_id=course and p.enrollment_id=p_enrollment and p.completed_at is not null and
        v.document->'progression'->>'track'='learning' and (v.document->'progression'->>'dayNumber')::integer in (ordinal-1,ordinal));
    if not unlocked then reason:='바로 앞 학습의 시험을 통과하면 열립니다.'; end if;
  end if;
  return jsonb_build_object('lessonId',p_lesson,'track',track,'dayNumber',ordinal,'isUnlocked',unlocked,'automaticApproval',automatic,'reason',reason);
end;
$$;
create or replace function edu_private.edu_learning_care_cells(p_enrollment uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare e public.enrollments%rowtype; graduate boolean; cap integer; cells jsonb;
begin
 select * into e from public.enrollments where id=p_enrollment;
 if not found then raise exception 'CARE_NOT_FOUND'; end if;
 graduate:=public.edu_is_graduate_enrollment(e.id);
 select auto_approve_through_week*5 into cap from public.edu_cohort_progression_settings where cohort_id=e.cohort_id;
 with all_items as materialized (
  select l.id,l.title,w.week_number,l.day_number,l.archived_at as lesson_archived,w.archived_at as week_archived,
   v.document->'progression' as progression,p.completed_at,
   exists(select 1 from public.edu_ongoing_rules r where r.lesson_id=l.id) as ongoing,
   coalesce(l.is_published and w.is_published and wv.is_published and lv.is_published and c.id is not null,false) as visible
  from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
  left join public.edu_lesson_block_heads h on h.lesson_id=l.id
  left join public.edu_lesson_block_versions v on v.id=h.revision
  left join public.lesson_progress p on p.lesson_id=l.id and p.enrollment_id=e.id
  left join public.cohorts c on c.id=e.cohort_id and c.course_id=w.course_id
  left join public.edu_cohort_week_visibility wv on wv.cohort_id=c.id and wv.week_id=w.id
  left join public.edu_cohort_lesson_visibility lv on lv.cohort_id=c.id and lv.lesson_id=l.id
  where w.course_id=e.course_id and w.curriculum_track_id is not distinct from c.curriculum_track_id
 ), completion as (
  select greatest(1,coalesce(max((progression->>'dayNumber')::integer) filter(where progression->>'track'='daily')+1,1),
    coalesce((select daily_open_through from public.edu_enrollment_progression_grants where enrollment_id=e.id),1)) as reached,
   coalesce(array_agg((progression->>'dayNumber')::integer) filter(where progression->>'track'='learning'),'{}'::integer[]) as learned
  from all_items where completed_at is not null
 ), active_items as (
  select *,count(*) over(partition by progression) as mapping_count
  from all_items where lesson_archived is null and week_archived is null
 ), untracked_frontier as (
  select week_number,day_number,id from active_items
  where progression is null and not ongoing and completed_at is not null
  order by week_number desc,day_number desc,id desc limit 1
 ), ordered_items as (
  -- Ongoing items participate in duplicate detection but never in care cells
  -- or the untracked prerequisite sequence.
  select i.*,count(*) filter(where progression is null and visible and completed_at is null
    and (f.id is null or (i.week_number,i.day_number,i.id)>(f.week_number,f.day_number,f.id)))
    over(order by i.week_number,i.day_number,i.id rows between unbounded preceding and 1 preceding) as prior_incomplete,
   progression->>'track' as configured_track,(progression->>'dayNumber')::integer as ordinal,
   coalesce((progression->>'dayNumber')::integer,i.day_number) as day
  from active_items i left join untracked_frontier f on true where not ongoing
 ), tracked_predecessors as (
  -- The gate recognizes archived/hidden completed mappings too. A duplicate
  -- predecessor is ambiguous: keep the existing gate, but never guess a clock.
  select (progression->>'dayNumber')::integer as ordinal,count(*) as mappings,
   (array_agg(id order by id))[1] as previous_id,min(completed_at) as previous_completed
  from all_items where progression->>'track'='learning' and not ongoing
  group by (progression->>'dayNumber')::integer
 ), untracked_sequence as (
  -- This is the same visible, untracked required sequence used by the gate.
  select id,lag(id) over seq as previous_id,lag(completed_at) over seq as previous_completed
  from ordered_items where progression is null and visible
  window seq as (order by week_number,day_number,id)
 ), gates as (
  select i.*,visible and (graduate or configured_track is distinct from 'daily' or cap is null or day<=cap) as published,
   progression is not null and (coalesce(configured_track,'') not in ('daily','learning') or ordinal not between 1 and 30 or mapping_count>1) as gate_error,
   case when progression is null then completed_at is not null or prior_incomplete=0
     or exists(select 1 from public.edu_preserved_lesson_access a where a.enrollment_id=e.id
       and a.cohort_id=e.cohort_id and a.lesson_id=i.id and not a.legacy and i.visible)
    when configured_track='daily' then ordinal<=least(reached,coalesce(cap,31))
    else ordinal=1 or exists(select 1 from unnest(learned) done where done in (ordinal-1,ordinal)) end as unlocked
  from ordered_items i cross join completion
 ), with_timing as (
  select g.*,jsonb_build_object(
   'state',case
    when gate_error or not published or configured_track='daily' then 'unavailable'
    when g.configured_track='learning' and g.ordinal=1 then 'first'
    when configured_track='learning' and t.mappings=1 then 'known'
    when progression is null and u.id is not null and prior_incomplete=0 then
     case when u.previous_id is null then 'first' when u.previous_completed is not null then 'known' else 'unavailable' end
    else 'unavailable' end,
   'previousLessonId',case when g.progression is null and g.prior_incomplete=0 then u.previous_id when g.configured_track='learning' and g.ordinal>1 and t.mappings=1 then t.previous_id end,
   'previousCompletedAt',case when g.progression is null and g.prior_incomplete=0 then u.previous_completed when g.configured_track='learning' and g.ordinal>1 and t.mappings=1 then t.previous_completed end
  ) as timing
  from gates g left join tracked_predecessors t on t.ordinal=g.ordinal-1
  left join untracked_sequence u on u.id=g.id
 ), with_receipts as (
  -- Preserve the live batch projection: do not fetch complete submission receipts
  -- (answers and block documents) for every learner/lesson cell.
  select g.*,s.id as submission_id,case when s.id is not null then jsonb_build_object(
   'state',case when r.decision='auto_approved' then 'approved' else coalesce(r.decision,s.outcome) end,
   'createdAt',s.created_at,'reviewedAt',r.created_at) end as receipt
  from with_timing g left join lateral (select * from public.edu_lesson_block_submissions s
   where s.enrollment_id=e.id and s.lesson_id=g.id order by s.sequence desc limit 1) s on true
  left join lateral (select decision,created_at from public.edu_lesson_block_reviews r
   where r.submission_id=s.id order by sequence desc limit 1) r on true
 ), states as (
  select *,case
   when not published then 'scheduled'
   when gate_error then 'error'
   when receipt->>'state' in ('changes_requested','reopened') then 'changes_requested'
   when receipt->>'state'='submitted' then 'submitted'
   when completed_at is not null then 'completed'
   when not graduate and not coalesce(unlocked,false) then 'locked'
   else 'not_submitted' end as state,
   case when published and not coalesce(gate_error,false) and not unlocked then
    case when progression is null then '앞 학습에서 학습 완료하기를 눌러 주세요.'
     when configured_track='daily' then case when cap is not null and ordinal>cap
      then '아직 공개하지 않은 주차입니다. 운영자의 안내를 기다려 주세요.' else '이전 데일리 미션의 승인이 끝나면 열립니다.' end
     else '바로 앞 학습의 시험을 통과하면 열립니다.' end
    else '' end as reason
  from with_receipts
 )
 select coalesce(jsonb_agg(jsonb_build_object('lessonId',id,'title',title,'week',week_number,
  'day',day,'track',coalesce(configured_track,'learning'),'state',state,'published',published,
  'completedAt',case when state='completed' then completed_at end,
  'timing',timing,'submittedAt',receipt->>'createdAt','reviewedAt',receipt->>'reviewedAt','submissionId',submission_id,'reason',reason)
  order by week_number,day_number,id),'[]') into cells from states;
 return cells;
end; $$;
create or replace function public.edu_publish_curriculum_edition_with_notice(p_actor uuid,p_id uuid,p_source uuid,p_title text,p_audience uuid[],p_notes jsonb,p_baseline boolean,p_parent uuid,p_notice_title text,p_notice_body text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare audience_id uuid; course uuid; payload jsonb; prior public.edu_curriculum_editions%rowtype;
begin
  select course_id into strict course from public.cohorts where id=p_source and archived_at is null for share;
  perform public.edu_assert_media_author(p_actor,course);
  if p_id is null or p_title is null or length(btrim(p_title)) not between 1 and 160
    or coalesce(cardinality(p_audience),0) not between 1 and 200
    or jsonb_typeof(p_notes) is distinct from 'array' then raise exception 'EDITION_INVALID'; end if;
  if p_notice_title is null or p_notice_body is null
    or length(p_notice_title)>160 or length(p_notice_body)>6000
    or (btrim(p_notice_title)='') <> (btrim(p_notice_body)='')
    then raise exception 'EDITION_INVALID'; end if;
  if p_baseline is null or (p_baseline and (p_audience<>array[p_source] or jsonb_array_length(p_notes)<>0)) or (not p_baseline and jsonb_array_length(p_notes) not between 1 and 1000) then raise exception 'EDITION_INVALID'; end if;
  if exists(select 1 from unnest(p_audience) a where not exists(select 1 from public.cohorts c
      where c.id=a and c.course_id=course and c.archived_at is null)) then raise exception 'EDITION_INVALID'; end if;
  if exists(select 1 from jsonb_array_elements(p_notes) n where
    coalesce(length(trim(n->>'summary')),0) not between 1 and 2000 or
    coalesce(length(trim(n->>'keep')),0) not between 1 and 2000 or
    coalesce(length(trim(n->>'steps')),0) not between 1 and 4000)
    or (select count(distinct n->>'lesson') from jsonb_array_elements(p_notes) n) <> jsonb_array_length(p_notes)
    then raise exception 'EDITION_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtextextended(course::text,120126));
  if p_parent is not null and (p_baseline or not exists(select 1 from public.edu_curriculum_editions e
    where e.id=p_parent and e.course_id=course and e.source_cohort_id=p_source)) then raise exception 'EDITION_INVALID'; end if;
  payload:=jsonb_build_array(p_parent,p_baseline,p_source,btrim(p_title),(select array_agg(distinct a order by a) from unnest(p_audience) a),p_notes);
  insert into public.edu_curriculum_editions(id,course_id,source_cohort_id,title,created_by,request_payload,baseline,parent_id,notice_title,notice_body)
    values(p_id,course,p_source,btrim(p_title),p_actor,payload,p_baseline,p_parent,btrim(p_notice_title),btrim(p_notice_body)) on conflict(id) do nothing;
  if not found then
    select * into strict prior from public.edu_curriculum_editions where id=p_id;
    if prior.created_by<>p_actor or prior.request_payload<>payload or prior.notice_title<>btrim(p_notice_title) or prior.notice_body<>btrim(p_notice_body) then raise exception 'EDITION_CONFLICT'; end if;
    return p_id;
  end if;
  if not p_baseline then
    for audience_id in select distinct a from unnest(p_audience) a order by a loop
      if not exists(select 1 from public.edu_curriculum_editions where source_cohort_id=audience_id and baseline) then
        perform public.edu_publish_curriculum_edition(p_actor,gen_random_uuid(),audience_id,
          (select left(name,140)||' 기본 커리큘럼' from public.cohorts where id=audience_id),array[audience_id],'[]',true,null);
      end if;
    end loop;
  end if;
  if p_baseline then
    -- Publish infrequently. Let in-flight author writes finish before pinning
    -- their exact state; do not take locks on answers, progress or submissions.
    set local lock_timeout = '4s';
    perform edu_private.lock_curriculum_for_baseline();
  end if;
  -- One MVCC snapshot captures the published revision and legacy material together.
  with ordered as (
    select l.id,l.title,w.week_number,
      case when w.week_number=0 then l.day_number else
        count(*) filter(where w.week_number>0) over(order by w.week_number,w.id,l.day_number,l.id)::integer end as day_number
    from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
    where w.course_id=course and w.curriculum_track_id is not distinct from (select c.curriculum_track_id from public.cohorts c where c.id=p_source) and l.archived_at is null and w.archived_at is null
  )
  insert into public.edu_curriculum_edition_lessons(edition_id,lesson_id,revision,author_revision,week_number,day_number,title,
    body,video,external_url,resource_path,resource_name,summary,keep_work,apply_steps)
  select p_id,l.id,case when prev.lesson_id is null then h.revision else prev.revision end,coalesce(av.id,prev.author_revision),
    l.week_number,l.day_number,coalesce(av.payload#>>'{form,basic,title}',prev.title,l.title),
    case when prev.lesson_id is null then c.body_text else prev.body end,
    case when prev.lesson_id is null then c.vod_url else prev.video end,
    case when prev.lesson_id is null then c.external_url else prev.external_url end,
    case when prev.lesson_id is null then c.resource_storage_path else prev.resource_path end,
    case when prev.lesson_id is null then c.resource_name else prev.resource_name end,
    coalesce(n->>'summary',prev.summary,''),coalesce(n->>'keep',prev.keep_work,''),coalesce(n->>'steps',prev.apply_steps,'')
  from ordered l left join public.edu_lesson_block_heads h on h.lesson_id=l.id
    left join public.edu_curriculum_edition_lessons prev on prev.edition_id=p_parent and prev.lesson_id=l.id
    left join public.lesson_contents c on c.lesson_id=l.id
    left join jsonb_array_elements(p_notes) n on n->>'lesson'=l.id::text
    left join public.edu_lesson_author_heads ah on ah.lesson_id=l.id
    left join public.edu_lesson_author_versions av on av.lesson_id=l.id and av.id=ah.revision and av.id::text=n->>'authorRevision'
  where edu_private.edu_cohort_lesson_visible(p_source,l.id);
  if not found then raise exception 'EDITION_NOT_PUBLIC'; end if;
  if exists(select 1 from jsonb_array_elements(p_notes) n where n ? 'authorRevision' and
    not exists(select 1 from public.edu_curriculum_edition_lessons el where el.edition_id=p_id and el.lesson_id::text=n->>'lesson'
      and el.author_revision::text=n->>'authorRevision')) then raise exception 'EDITION_CONFLICT'; end if;
  if exists(select 1 from jsonb_array_elements(p_notes) n where not exists(select 1 from public.edu_curriculum_edition_lessons l where l.edition_id=p_id and l.lesson_id::text=n->>'lesson'))
    then raise exception 'EDITION_NOT_PUBLIC'; end if;
  insert into public.edu_curriculum_edition_audiences select distinct p_id,a from unnest(p_audience) a;
  return p_id;
end;
$$;
create or replace function public.edu_read_curriculum_edition_outline(p_actor uuid, p_enrollment uuid, p_edition uuid, p_lesson uuid default null)
returns table(lesson_id uuid, title text, week_number integer, day_number integer,
  summary text, keep_work text, apply_steps text, course_id uuid)
language plpgsql stable security invoker set search_path='' as $$
declare target_cohort uuid; course uuid; baseline_id uuid; gates jsonb; other_track boolean;
begin
  select e.cohort_id,e.course_id,b.id,(not v.baseline and v.source_track_id is distinct from co.curriculum_track_id) into target_cohort,course,baseline_id,other_track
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
    join public.curriculum_lessons origin on origin.id=l.lesson_id
    left join lateral (
      select bl.lesson_id from public.edu_curriculum_edition_lessons bl join public.curriculum_lessons native on native.id=bl.lesson_id
      where bl.edition_id=baseline_id and coalesce(native.source_lesson_id,native.id)=coalesce(origin.source_lesson_id,origin.id)
    ) b on true
    left join jsonb_array_elements(gates) g on g->>'lessonId'=coalesce(b.lesson_id,l.lesson_id)::text
    where l.edition_id=p_edition and (p_lesson is null or l.lesson_id=p_lesson)
      and (other_track or g->>'isUnlocked'='true' or
        (g is null and b.lesson_id is null and l.summary<>'' and p_edition<>baseline_id))
    order by l.week_number,l.day_number,l.lesson_id;
end;
$$;

create or replace function public.edu_curriculum_copy_snapshot(p_source uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  -- Parse each current document once, even when many blocks share one file.
  with current_blocks as materialized (
    select l.id as lesson_id,v.id as revision,v.document
    from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
    join public.edu_lesson_block_heads h on h.lesson_id=l.id join public.edu_lesson_block_versions v on v.id=h.revision
    where w.curriculum_track_id is null and w.course_id=p_source and w.archived_at is null and l.archived_at is null
  ), media_ids as (
    select distinct b->>'assetId' as id from current_blocks,
    lateral jsonb_array_elements(document->'blocks') b where b ? 'assetId'
  )
  select jsonb_build_object(
    'course', jsonb_build_object('id',c.id,'title',c.title),
    'resources', coalesce(c.metadata->'product_resources','[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(to_jsonb(w) order by w.week_number,w.id)
      from public.curriculum_weeks w where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null),'[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(to_jsonb(l) order by l.week_id,l.day_number,l.id)
      from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
      where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null and l.archived_at is null),'[]'::jsonb),
    'contents', coalesce((select jsonb_agg(to_jsonb(t) order by t.lesson_id)
      from public.lesson_contents t join public.curriculum_lessons l on l.id=t.lesson_id
      join public.curriculum_weeks w on w.id=l.week_id
      where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null and l.archived_at is null),'[]'::jsonb),
    'missions', coalesce((select jsonb_agg(to_jsonb(m) order by m.id)
      from public.curriculum_missions m join public.curriculum_lessons l on l.id=m.lesson_id
      join public.curriculum_weeks w on w.id=l.week_id
      where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null and l.archived_at is null and m.archived_at is null),'[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(to_jsonb(v) order by v.lesson_id) from current_blocks v),'[]'::jsonb),
    'media', coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from public.edu_lesson_media f
      join media_ids refs on refs.id=f.id::text where f.course_id=c.id and f.ready_at is not null),'[]'::jsonb),
    'ongoing', coalesce((select jsonb_agg(jsonb_build_object('lesson_id',l.id,'cadence',r.cadence) order by l.id)
      from public.edu_ongoing_rules r join public.curriculum_lessons l on l.id=r.lesson_id
      join public.curriculum_weeks w on w.id=l.week_id
      where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null and l.archived_at is null),'[]'::jsonb),
    'quizzes', coalesce((select jsonb_agg(to_jsonb(q) order by q.mission_id)
      from public.mission_quizzes q join public.curriculum_missions m on m.id=q.mission_id
      join public.curriculum_lessons l on l.id=m.lesson_id join public.curriculum_weeks w on w.id=l.week_id
      where w.curriculum_track_id is null and w.course_id=c.id and w.archived_at is null and l.archived_at is null and m.archived_at is null),'[]'::jsonb)
  ) from public.courses c where c.id=p_source and c.archived_at is null
    and c.status<>'archived' and c.category in ('free','paid_class');
$$;
create or replace function public.edu_import_lesson_batch(p_actor uuid,p_request uuid,p_batch jsonb,p_apply boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare course uuid; prior public.edu_curriculum_import_batches%rowtype; w jsonb; l jsonb; m jsonb; b jsonb; receipt jsonb; weeks_count integer:=0;
begin
 if p_request is null or p_apply is null or jsonb_typeof(p_batch) is distinct from 'object' or octet_length(p_batch::text)>8000000
  or p_batch->'formatVersion' is distinct from '1'::jsonb or coalesce(p_batch->>'sourceDigest','')!~'^[a-f0-9]{64}$'
  or jsonb_typeof(p_batch->'weeks') is distinct from 'array' or jsonb_typeof(p_batch->'lessons') is distinct from 'array' or jsonb_typeof(p_batch->'media') is distinct from 'array'
  then raise exception 'IMPORT_INVALID'; end if;
 if jsonb_array_length(p_batch->'weeks') not between 1 and 100 or jsonb_array_length(p_batch->'lessons') not between 1 and 200 or jsonb_array_length(p_batch->'media')>2000 then raise exception 'IMPORT_INVALID'; end if;
 course:=(p_batch->>'courseId')::uuid;
 perform public.edu_assert_media_author(p_actor,course);
 -- Same course lock as lesson block authoring, acquired before row locks.
 perform pg_advisory_xact_lock(hashtextextended(course::text,261029));
 perform 1 from public.courses where id=course and archived_at is null for update;
 if not found then raise exception 'BLOCK_NOT_FOUND'; end if;
 select * into prior from public.edu_curriculum_import_batches where id=p_request;
 if found then
  if prior.actor_id<>p_actor or prior.course_id<>course or prior.payload<>p_batch then raise exception 'IMPORT_REQUEST_REUSED'; end if;
  return prior.receipt;
 end if;
 if exists(select 1 from jsonb_array_elements(p_batch->'lessons') x group by x->>'id' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'lessons') x group by x->>'revision' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'lessons') x group by x->>'sourceKey' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'lessons') x group by x->>'weekId',x->>'order' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'lessons') x where not x ? 'ongoing' group by x->'document'->'progression' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'weeks') x group by x->>'id' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'weeks') x group by x->>'number' having count(*)>1)
  or exists(select 1 from jsonb_array_elements(p_batch->'media') x group by x->>'assetId' having count(*)>1) then raise exception 'IMPORT_INVALID'; end if;
 for w in select value from jsonb_array_elements(p_batch->'weeks') order by value->>'id' loop
  if jsonb_typeof(w->'existing') is distinct from 'boolean' or jsonb_typeof(w->'number') is distinct from 'number' or (w->>'number')!~'^[0-9]+$'
   or (w->>'number')::integer not between 1 and 10000 or length(btrim(w->>'title')) not between 1 and 300 then raise exception 'IMPORT_INVALID'; end if;
  if (w->>'existing')::boolean then
   perform 1 from public.curriculum_weeks where id=(w->>'id')::uuid and curriculum_track_id is null and course_id=course and week_number=(w->>'number')::integer and archived_at is null for share;
   if not found then raise exception 'IMPORT_TARGET_CHANGED'; end if;
  else
   if exists(select 1 from public.curriculum_weeks where id=(w->>'id')::uuid or (curriculum_track_id is null and course_id=course and week_number=(w->>'number')::integer and archived_at is null)) then raise exception 'IMPORT_TARGET_CHANGED'; end if;
   weeks_count:=weeks_count+1;
  end if;
 end loop;
 for l in select value from jsonb_array_elements(p_batch->'lessons') loop
  if length(btrim(coalesce(l->>'title',''))) not between 1 and 300 or length(coalesce(l->>'sourceKey','')) not between 1 and 200
   or jsonb_typeof(l->'order') is distinct from 'number' or (l->>'order')!~'^[0-9]+$' or (l->>'order')::integer not between 1 and 100000
   or not exists(select 1 from jsonb_array_elements(p_batch->'weeks') target_week where target_week->>'id'=l->>'weekId')
   or l->'document'->'schemaVersion' is distinct from '1'::jsonb or jsonb_typeof(l->'document'->'blocks') is distinct from 'array'
   or (case when l ? 'ongoing' then coalesce(l->>'ongoing','') not in ('daily','weekly','monthly') or l->'document' ? 'progression' or l->'document'->'completion'->>'mode' is distinct from 'self'
    else coalesce(l->'document'->'progression'->>'track','') not in ('daily','learning') end) then raise exception 'IMPORT_INVALID'; end if;
  if exists(select 1 from public.curriculum_lessons where id=(l->>'id')::uuid or (week_id=(l->>'weekId')::uuid and day_number=(l->>'order')::integer))
   or exists(select 1 from public.edu_lesson_block_versions where id=(l->>'revision')::uuid)
   or exists(select 1 from public.edu_curriculum_import_items where course_id=course and source_key=l->>'sourceKey') then raise exception 'IMPORT_TARGET_CHANGED'; end if;
  if exists(select 1 from public.edu_lesson_block_heads h join public.edu_lesson_block_versions v on v.id=h.revision join public.curriculum_lessons x on x.id=h.lesson_id join public.curriculum_weeks existing_week on existing_week.id=x.week_id
   where existing_week.curriculum_track_id is null and existing_week.course_id=course and x.archived_at is null and existing_week.archived_at is null and v.document->'progression'=l->'document'->'progression') then raise exception 'BLOCK_PROGRESSION_DUPLICATE'; end if;
  for b in select value from jsonb_array_elements(l->'document'->'blocks') where value ? 'assetId' loop
   if not exists(select 1 from jsonb_array_elements(p_batch->'media') target_media where target_media->>'assetId'=b->>'assetId' and target_media->>'kind'=b->>'type') then raise exception 'IMPORT_MEDIA_CHANGED'; end if;
  end loop;
 end loop;
 -- Recheck on the destination DB in the same transaction; offline receipts are
 -- not trusted as authorization or proof that an upload exists.
 for m in select value from jsonb_array_elements(p_batch->'media') loop
  if not exists(select 1 from public.edu_lesson_media f where f.id=(m->>'assetId')::uuid and f.owner_id=p_actor and f.course_id=course and f.ready_at is not null
   and f.sha256=m->>'sha256' and f.size=(m->>'bytes')::integer and f.content_type=m->>'mimeType' and f.kind=m->>'kind') then raise exception 'IMPORT_MEDIA_CHANGED'; end if;
 end loop;
 receipt:=jsonb_build_object('requestId',p_request,'applied',p_apply,'weeksCreated',weeks_count,'lessonsCreated',jsonb_array_length(p_batch->'lessons'),
  'daily',(select count(*) from jsonb_array_elements(p_batch->'lessons') x where x->'document'->'progression'->>'track'='daily'),
  'ongoing',(select count(*) from jsonb_array_elements(p_batch->'lessons') x where x ? 'ongoing'),
  'learning',(select count(*) from jsonb_array_elements(p_batch->'lessons') x where x->'document'->'progression'->>'track'='learning'),
  'lessons',(select jsonb_agg(jsonb_build_object('sourceKey',x->>'sourceKey','lessonId',x->>'id','revision',x->>'revision') order by n) from jsonb_array_elements(p_batch->'lessons') with ordinality a(x,n)));
 if not p_apply then return receipt; end if;
 for w in select value from jsonb_array_elements(p_batch->'weeks') where value->'existing'='false'::jsonb loop
  insert into public.curriculum_weeks(id,course_id,week_number,title,goal,is_published,display_order)
   values((w->>'id')::uuid,course,(w->>'number')::integer,w->>'title',w->>'goal',false,(w->>'number')::integer);
 end loop;
 for l in select value from jsonb_array_elements(p_batch->'lessons') loop
  insert into public.curriculum_lessons(id,week_id,day_number,title,description,content_type,duration_label,is_preview,is_published,display_order,access_mode)
   values((l->>'id')::uuid,(l->>'weekId')::uuid,(l->>'order')::integer,l->>'title',l->>'description','text',l->>'durationLabel',false,false,(l->>'order')::integer,'enrolled');
  perform public.edu_save_lesson_blocks(p_actor,(l->>'id')::uuid,null,(l->>'revision')::uuid,l->'document');
  if l ? 'ongoing' then perform public.edu_configure_ongoing(p_actor,(l->>'id')::uuid,l->>'ongoing',(l->>'revision')::uuid);end if;
 end loop;
 insert into public.edu_curriculum_import_batches(id,course_id,actor_id,source_digest,source_captured_at,payload,receipt)
  values(p_request,course,p_actor,p_batch->>'sourceDigest',(p_batch->>'sourceCapturedAt')::timestamptz,p_batch,receipt);
 insert into public.edu_curriculum_import_items(course_id,source_key,batch_id,lesson_id,revision)
  select course,x->>'sourceKey',p_request,(x->>'id')::uuid,(x->>'revision')::uuid from jsonb_array_elements(p_batch->'lessons') x;
 return receipt;
end;
$$;
-- A lesson identity stays within its own edition even through older editing clients.
create function edu_private.keep_lesson_in_curriculum_track() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from public.curriculum_weeks before_week,public.curriculum_weeks after_week
    where before_week.id=old.week_id and after_week.id=new.week_id
      and (before_week.curriculum_track_id is not null or after_week.curriculum_track_id is not null)
      and before_week.curriculum_track_id is distinct from after_week.curriculum_track_id)
    then raise exception 'TRACK_MISMATCH'; end if;
  return new;
end;
$$;
create trigger keep_lesson_in_track before update of week_id on public.curriculum_lessons
for each row when (new.week_id is distinct from old.week_id) execute function edu_private.keep_lesson_in_curriculum_track();
create policy curriculum_tracks_private_weeks on public.curriculum_weeks as restrictive for select to anon using (curriculum_track_id is null);
create policy curriculum_tracks_private_lessons on public.curriculum_lessons as restrictive for select to anon using (
  exists(select 1 from public.curriculum_weeks w where w.id=week_id and w.curriculum_track_id is null));

commit;
