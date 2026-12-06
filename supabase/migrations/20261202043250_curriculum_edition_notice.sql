begin;
set local lock_timeout = '4s';

alter table public.edu_curriculum_editions
  add column notice_title text not null default '',
  add column notice_body text not null default '';

create function public.edu_publish_curriculum_edition_with_notice(p_actor uuid,p_id uuid,p_source uuid,p_title text,p_audience uuid[],p_notes jsonb,p_baseline boolean,p_parent uuid,p_notice_title text,p_notice_body text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare audience_id uuid; course uuid; payload jsonb; prior public.edu_curriculum_editions%rowtype;
begin
  select course_id into strict course from public.cohorts where id=p_source and archived_at is null;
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
    where w.course_id=course and l.archived_at is null and w.archived_at is null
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
revoke all on function public.edu_publish_curriculum_edition_with_notice(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid,text,text) from public,anon,authenticated;
grant execute on function public.edu_publish_curriculum_edition_with_notice(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid,text,text) to service_role;

-- Older publishers and automatically pinned baselines use an empty announcement.
create or replace function public.edu_publish_curriculum_edition(p_actor uuid,p_id uuid,p_source uuid,p_title text,p_audience uuid[],p_notes jsonb,p_baseline boolean default false,p_parent uuid default null)
returns uuid language sql security invoker set search_path='' as $$
  select public.edu_publish_curriculum_edition_with_notice(p_actor,p_id,p_source,p_title,p_audience,p_notes,p_baseline,p_parent,'','');
$$;
commit;
