begin;
set local lock_timeout = '5s';
alter table public.edu_curriculum_outline_notices add column outline_rank integer not null default 0;

alter table public.edu_curriculum_outline_notices
  alter column lesson_id drop not null,
  add column independent boolean not null default false,
  add column week_id uuid references public.curriculum_weeks(id) on delete cascade,
  add check(num_nonnulls(lesson_id,week_id)=1),
  drop constraint edu_curriculum_outline_notices_body_check,
  add constraint edu_curriculum_outline_notices_body_check check(length(trim(body)) between 1 and
    case when starts_with(body,E'edu-lesson:v1\n') then 100000 else 6000 end),
  add column source_lesson_id uuid references public.curriculum_lessons(id) on delete set null,
  add column source_revision uuid;
create index edu_outline_week_only on public.edu_curriculum_outline_notices(cohort_id,week_id,outline_rank) where week_id is not null;
create or replace function edu_private.edu_validate_outline_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
declare target_week uuid;
begin
  target_week:=new.week_id;
  if new.lesson_id is not null then
    select l.week_id into target_week from public.curriculum_lessons l where l.id=new.lesson_id and (not new.published or l.archived_at is null);
  end if;
  if not exists(select 1 from public.curriculum_weeks w join public.cohorts c on c.course_id=w.course_id
    where w.id=target_week and c.id=new.cohort_id and c.archived_at is null
    and c.curriculum_track_id is not distinct from w.curriculum_track_id and (not new.published or w.archived_at is null)) then raise exception 'INVALID_OUTLINE_LOCATION'; end if;
  if tg_op='UPDATE' then new.version:=old.version+1; end if;
  return new;
end; $$;
create unique index edu_outline_once_per_source on public.edu_curriculum_outline_notices(cohort_id,source_lesson_id) where source_lesson_id is not null;
create function edu_private.edu_validate_notice_source() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.source_lesson_id is null then return new; end if;
  perform 1 from public.curriculum_lessons l join public.curriculum_weeks w on w.id=l.week_id
    join public.cohorts c on c.course_id=w.course_id and c.curriculum_track_id is not distinct from w.curriculum_track_id
    where l.id=new.source_lesson_id and c.id=new.cohort_id and l.archived_at is null and w.archived_at is null for update of l;
  if not found or new.source_revision is distinct from (select h.revision from public.edu_lesson_author_heads h where h.lesson_id=new.source_lesson_id) then raise exception 'NOTICE_SOURCE_CHANGED'; end if;
  return new;
end; $$;
revoke all on function edu_private.edu_validate_notice_source() from public,anon,authenticated;
create trigger edu_validate_notice_source before insert on public.edu_curriculum_outline_notices for each row execute function edu_private.edu_validate_notice_source();

-- The browser supplies the order it actually saw, then a permutation of the same IDs.
-- Both affected weeks and both kinds of item are committed together.
create function public.edu_move_curriculum_outline(p_actor uuid,p_course uuid,p_cohort uuid,p_before jsonb,p_after jsonb)
returns void language plpgsql security invoker set search_path='' set lock_timeout='5s' as $$
declare
  weeks uuid[]; week uuid; track uuid; current_items jsonb; wanted jsonb;
  all_before uuid[]; all_after uuid[]; slots integer[]; lesson_ids uuid[]; extra integer;
  idx integer; item uuid; previous_lesson uuid; next_lesson uuid; anchor uuid; side text;
  head public.edu_lesson_author_heads%rowtype; prior public.edu_lesson_author_versions%rowtype;
  old_week uuid; old_day integer; old_stamp text; new_stamp text; revision_id uuid;
  force_before boolean; existing public.edu_curriculum_outline_notices%rowtype;
begin
  if not public.mission_operator_allowed(p_actor,'products') then raise exception 'LAYOUT_FORBIDDEN'; end if;
  if jsonb_typeof(p_before) is distinct from 'object' or jsonb_typeof(p_after) is distinct from 'object' then raise exception 'LAYOUT_INVALID'; end if;
  select array_agg(k::uuid order by k) into weeks from jsonb_object_keys(p_before) k;
  if coalesce(cardinality(weeks),0) not between 1 and 2 or
    weeks is distinct from (select array_agg(k::uuid order by k) from jsonb_object_keys(p_after) k) then raise exception 'LAYOUT_INVALID'; end if;
  perform 1 from public.courses where id=p_course and archived_at is null for update;
  if not found then raise exception 'LAYOUT_CHANGED'; end if;
  perform 1 from public.curriculum_weeks where id=any(weeks) order by id for update;
  select curriculum_track_id into track from public.curriculum_weeks where id=weeks[1];
  if (select count(*) from public.curriculum_weeks where id=any(weeks) and course_id=p_course and archived_at is null and curriculum_track_id is not distinct from track) <> cardinality(weeks) then raise exception 'LAYOUT_CHANGED'; end if;
  if p_cohort is not null then
    perform 1 from public.cohorts where id=p_cohort and course_id=p_course and archived_at is null and curriculum_track_id is not distinct from track for share;
    if not found then raise exception 'LAYOUT_CHANGED'; end if;
  end if;
  perform 1 from public.curriculum_lessons where week_id=any(weeks) order by id for update;
  perform 1 from public.edu_curriculum_outline_notices n left join public.curriculum_lessons l on l.id=n.lesson_id
    where coalesce(n.week_id,l.week_id)=any(weeks) and n.cohort_id=p_cohort order by n.id for update of n;
  foreach week in array weeks loop
    select coalesce(jsonb_agg(x.id order by l.day_number,x.side,x.rank,x.created,x.id),'[]') into current_items
    from public.curriculum_lessons l cross join lateral (
      select l.id,1 as side,0 as rank,null::timestamptz as created
      union all select n.id,case n.placement when 'before' then 0 else 2 end,n.outline_rank,n.created_at
      from public.edu_curriculum_outline_notices n where n.lesson_id=l.id and n.cohort_id=p_cohort
    ) x where l.week_id=week and l.archived_at is null;
    select coalesce(jsonb_agg(n.id order by n.outline_rank,n.created_at,n.id),'[]') || current_items into current_items
      from public.edu_curriculum_outline_notices n where n.cohort_id=p_cohort and n.week_id=week;
    if current_items is distinct from p_before->(week::text) then raise exception 'LAYOUT_CHANGED'; end if;
    if jsonb_typeof(p_after->(week::text)) is distinct from 'array' then raise exception 'LAYOUT_INVALID'; end if;
  end loop;
  select array_agg(id::uuid order by id) into all_before from jsonb_each(p_before) m cross join lateral jsonb_array_elements_text(m.value) id;
  select array_agg(id::uuid order by id) into all_after from jsonb_each(p_after) m cross join lateral jsonb_array_elements_text(m.value) id;
  if all_after is distinct from all_before or cardinality(all_after) <> (select count(distinct x) from unnest(all_after) x) then raise exception 'LAYOUT_INVALID'; end if;
  set constraints public.curriculum_lessons_week_id_day_number_key deferred;
  -- Capture slots before moving any row between weeks. Archived slots remain reserved.
  declare original_slots jsonb;
  begin
    select jsonb_object_agg(w.id,coalesce((select jsonb_agg(l.day_number order by l.day_number) from public.curriculum_lessons l where l.week_id=w.id and l.archived_at is null),'[]')) into original_slots from public.curriculum_weeks w where w.id=any(weeks);
    foreach week in array weeks loop
      wanted:=p_after->(week::text);
      select array(select x::integer from jsonb_array_elements_text(original_slots->(week::text)) x) into slots;
      select array(select l.id from jsonb_array_elements_text(wanted) with ordinality x(id,pos) join public.curriculum_lessons l on l.id=x.id::uuid order by x.pos) into lesson_ids;

      extra:=coalesce(slots[cardinality(slots)],0);
      while cardinality(slots)<cardinality(lesson_ids) loop
        extra:=extra+1;
        if not exists(select 1 from public.curriculum_lessons where week_id=week and day_number=extra and archived_at is not null) then slots:=array_append(slots,extra); end if;
      end loop;
      for idx in 1..cardinality(lesson_ids) loop
        select l.week_id,l.day_number into old_week,old_day from public.curriculum_lessons l where l.id=lesson_ids[idx];
        if (old_week,old_day) is not distinct from (week,slots[idx]) then continue; end if;
        select * into head from public.edu_lesson_author_heads where lesson_id=lesson_ids[idx] for update;
        if head.revision is not null then
          select * into strict prior from public.edu_lesson_author_versions where id=head.revision;
          if (prior.payload#>>'{form,basic,week_id}')::uuid is distinct from old_week or
            (prior.payload#>>'{form,basic,day_number}')::integer is distinct from old_day then
            raise exception 'LAYOUT_DRAFT_POSITION';
          end if;
          old_stamp:=public.edu_lesson_author_snapshot(p_actor,lesson_ids[idx])->>'stamp';
        end if;
        update public.curriculum_lessons set week_id=week,day_number=slots[idx],display_order=slots[idx],updated_at=clock_timestamp() where id=lesson_ids[idx];
        if head.revision is not null then
          -- Keep immutable author history, unpublished edits and any pre-existing conflict.
          new_stamp:=public.edu_lesson_author_snapshot(p_actor,lesson_ids[idx])->>'stamp';
          revision_id:=gen_random_uuid();
          insert into public.edu_lesson_author_versions(id,lesson_id,payload,base_stamp,created_by)
          values(revision_id,lesson_ids[idx],jsonb_set(jsonb_set(prior.payload,'{form,basic,week_id}',to_jsonb(week::text)),
            '{form,basic,day_number}',to_jsonb(slots[idx]::text)),
            case when prior.base_stamp=old_stamp or (head.revision=head.published_revision and head.published_stamp=old_stamp) then new_stamp else prior.base_stamp end,p_actor);
          update public.edu_lesson_author_heads set revision=revision_id,
            published_revision=case when head.revision=head.published_revision and head.published_stamp=old_stamp then revision_id else head.published_revision end,
            published_stamp=case when head.published_stamp=old_stamp then new_stamp else head.published_stamp end
            where lesson_id=lesson_ids[idx];
        end if;
      end loop;
      previous_lesson:=null; force_before:=false;
      for idx in 0..jsonb_array_length(wanted)-1 loop
        item:=(wanted->>idx)::uuid;
        if item=any(lesson_ids) then previous_lesson:=item; force_before:=false; continue; end if;
        select * into strict existing from public.edu_curriculum_outline_notices where id=item and cohort_id=p_cohort;
        if cardinality(lesson_ids)=0 and not existing.independent then raise exception 'LAYOUT_ANCHORED_NOTICE'; end if;
        if cardinality(lesson_ids)=0 or (previous_lesson is null and existing.week_id is not null and not force_before) then
          update public.edu_curriculum_outline_notices set week_id=week,lesson_id=null,placement='before',outline_rank=idx
            where id=item and (week_id,lesson_id,placement,outline_rank) is distinct from (week,null::uuid,'before'::text,idx);
          continue;
        end if;
        select x.id::uuid into next_lesson from jsonb_array_elements_text(wanted) with ordinality x(id,pos)
          where x.pos>idx+1 and x.id::uuid=any(lesson_ids) order by x.pos limit 1;
        if next_lesson is null or (previous_lesson is not null and not force_before and existing.lesson_id=previous_lesson and existing.placement='after') then
          anchor:=previous_lesson; side:='after';
        else anchor:=next_lesson; side:='before'; force_before:=true;
        end if;
        update public.edu_curriculum_outline_notices set week_id=null,lesson_id=anchor,placement=side,outline_rank=idx
          where id=item and (lesson_id,placement,outline_rank) is distinct from (anchor,side,idx);
      end loop;
    end loop;
  end;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data)
    values(p_actor,'curriculum.outline_moved','courses',p_course::text,p_before,p_after);
end; $$;
revoke all on function public.edu_move_curriculum_outline(uuid,uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.edu_move_curriculum_outline(uuid,uuid,uuid,jsonb,jsonb) to service_role;


create or replace function public.edu_read_outline_notices(p_actor uuid,p_enrollment uuid)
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
  order by n.outline_rank,n.created_at,n.id
$$;

create or replace function edu_private.edu_snapshot_outline_notices() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'body',n.body,'kind',n.kind,'placement',n.placement)
    order by (n.week_id is null),n.outline_rank,n.created_at,n.id),'[]'::jsonb) into new.outline_notices
  from public.edu_curriculum_outline_notices n join public.edu_curriculum_editions e on e.source_cohort_id=n.cohort_id
  where e.id=new.edition_id and n.published and (n.lesson_id=new.lesson_id or
    (n.week_id is not null and new.lesson_id=(select l.id from public.curriculum_lessons l
      where l.week_id=n.week_id and l.archived_at is null and edu_private.edu_cohort_lesson_visible(n.cohort_id,l.id)
      order by l.day_number,l.id limit 1)));
  return new;
end;
$$;

-- Week-level notices can exist before the first lesson is written. Existing
-- lesson placements still use the original lesson unlock check.
create function public.edu_read_curriculum_notices(p_actor uuid,p_enrollment uuid)
returns table(id uuid,lesson_id uuid,placement text,kind text,title text,body text,week_id uuid,independent boolean)
language sql stable security invoker set search_path='' as $$
  select r.*,null::uuid,false from public.edu_read_outline_notices(p_actor,p_enrollment) r join public.edu_curriculum_outline_notices legacy on legacy.id=r.id where not legacy.independent
  union all
  (select n.id,case when loc.at_lesson then n.lesson_id end,case when loc.at_lesson then n.placement else 'before' end,n.kind,n.title,n.body,
    case when not loc.at_lesson then w.id end,true from public.edu_curriculum_outline_notices n
    join public.enrollments e on e.id=p_enrollment and e.cohort_id=n.cohort_id and e.user_id=p_actor
    join public.profiles p on p.id=e.user_id and p.status='active'
    join public.cohorts c on c.id=e.cohort_id and c.archived_at is null
    join public.courses course on course.id=c.course_id and course.id=e.course_id and course.archived_at is null
    left join public.curriculum_lessons anchor on anchor.id=n.lesson_id
    join public.curriculum_weeks w on w.id=coalesce(n.week_id,anchor.week_id) and w.course_id=c.course_id and w.curriculum_track_id is not distinct from c.curriculum_track_id
    cross join lateral (select n.lesson_id is not null and edu_private.edu_cohort_lesson_visible(c.id,n.lesson_id) as at_lesson) loc
    where n.published and n.independent and e.status='active' and e.revoked_at is null
      and (e.access_starts_at is null or e.access_starts_at<=now()) and (e.access_ends_at is null or e.access_ends_at>now())
      and edu_private.edu_cohort_week_visible(c.id,w.id) order by n.outline_rank,n.created_at,n.id)
$$;
revoke all on function public.edu_read_curriculum_notices(uuid,uuid) from public,anon,authenticated;
grant execute on function public.edu_read_curriculum_notices(uuid,uuid) to service_role;
commit;
