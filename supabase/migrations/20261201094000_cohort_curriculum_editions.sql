begin;
set local lock_timeout = '4s';

-- References never grant native lesson, submission, or campus membership.
create table public.edu_curriculum_editions (
  id uuid primary key,
  course_id uuid not null references public.courses(id),
  source_cohort_id uuid not null references public.cohorts(id),
  baseline boolean not null default false,
  title text not null check (length(btrim(title)) between 1 and 160),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  parent_id uuid references public.edu_curriculum_editions(id),
  request_payload jsonb not null
);
create table public.edu_curriculum_edition_lessons (
  edition_id uuid not null references public.edu_curriculum_editions(id),
  lesson_id uuid not null references public.curriculum_lessons(id),
  author_revision uuid references public.edu_lesson_author_versions(id),
  revision uuid references public.edu_lesson_block_versions(id),
  week_number integer not null,
  day_number integer not null,
  title text not null,
  body text,
  video text,
  external_url text,
  resource_path text,
  resource_name text,
  summary text not null default '',
  keep_work text not null default '',
  apply_steps text not null default '',
  primary key (edition_id,lesson_id)
);
create table public.edu_curriculum_edition_audiences (
  edition_id uuid not null references public.edu_curriculum_editions(id),
  cohort_id uuid not null references public.cohorts(id),
  primary key (edition_id,cohort_id)
);
create unique index edu_edition_default_cohort on public.edu_curriculum_editions(source_cohort_id) where baseline;
create index edu_editions_by_course on public.edu_curriculum_editions(course_id,created_at desc);
create index edu_edition_by_audience on public.edu_curriculum_edition_audiences(cohort_id,edition_id);
alter table public.edu_curriculum_editions enable row level security;
alter table public.edu_curriculum_edition_lessons enable row level security;
alter table public.edu_curriculum_edition_audiences enable row level security;
revoke all on public.edu_curriculum_editions, public.edu_curriculum_edition_lessons, public.edu_curriculum_edition_audiences from public,anon,authenticated;
grant select,insert on public.edu_curriculum_editions,public.edu_curriculum_edition_lessons,public.edu_curriculum_edition_audiences to service_role;
grant delete on public.edu_curriculum_edition_audiences to service_role;

-- The writer can insert ongoing rules but production grants do not allow it to
-- update that table. Acquire just the catalog locks without widening table grants.
create function edu_private.lock_curriculum_for_baseline() returns void
language plpgsql security definer set search_path='' as $$
begin
    lock table public.curriculum_weeks, public.curriculum_lessons, public.lesson_contents,
      public.edu_lesson_block_heads, public.curriculum_missions, public.mission_quizzes,
      public.edu_ongoing_rules in share mode;
end;
$$;
revoke all on function edu_private.lock_curriculum_for_baseline() from public,anon,authenticated;
grant execute on function edu_private.lock_curriculum_for_baseline() to service_role;

create function public.edu_publish_curriculum_edition(p_actor uuid,p_id uuid,p_source uuid,p_title text,p_audience uuid[],p_notes jsonb,p_baseline boolean default false,p_parent uuid default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare audience_id uuid; course uuid; payload jsonb; prior public.edu_curriculum_editions%rowtype;
begin
  select course_id into strict course from public.cohorts where id=p_source and archived_at is null;
  perform public.edu_assert_media_author(p_actor,course);
  if p_id is null or p_title is null or length(btrim(p_title)) not between 1 and 160
    or coalesce(cardinality(p_audience),0) not between 1 and 200
    or jsonb_typeof(p_notes) is distinct from 'array' then raise exception 'EDITION_INVALID'; end if;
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
  insert into public.edu_curriculum_editions(id,course_id,source_cohort_id,title,created_by,request_payload,baseline,parent_id)
    values(p_id,course,p_source,btrim(p_title),p_actor,payload,p_baseline,p_parent) on conflict(id) do nothing;
  if not found then
    select * into strict prior from public.edu_curriculum_editions where id=p_id;
    if prior.created_by<>p_actor or prior.request_payload<>payload then raise exception 'EDITION_CONFLICT'; end if;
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
revoke all on function public.edu_publish_curriculum_edition(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid) from public,anon,authenticated;
grant execute on function public.edu_publish_curriculum_edition(uuid,uuid,uuid,text,uuid[],jsonb,boolean,uuid) to service_role;
-- Use the same enrollment, visibility and progression checks for the list,
-- lesson body and every attachment, including direct bookmarked URLs.
create function public.edu_read_curriculum_edition_outline(p_actor uuid, p_enrollment uuid, p_edition uuid, p_lesson uuid default null)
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
revoke all on function public.edu_read_curriculum_edition_outline(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.edu_read_curriculum_edition_outline(uuid,uuid,uuid,uuid) to service_role;

-- The normal classroom and study room keep using the original lesson IDs,
-- including their write paths. A pinned lesson can still have author drafts.
create index edu_pinned_lesson_lookup on public.edu_curriculum_edition_lessons(lesson_id,edition_id);
create function edu_private.edu_guard_pinned_curriculum()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_row jsonb; new_row jsonb; ids uuid[]; pinned boolean;
begin
  if tg_op<>'INSERT' then old_row:=to_jsonb(old)-'updated_at'; end if;
  if tg_op<>'DELETE' then new_row:=to_jsonb(new)-'updated_at'; end if;
  if old_row is not distinct from new_row then return new; end if;
  if tg_table_name='mission_quizzes' then
    select array_agg(m.lesson_id) into ids from public.curriculum_missions m
      where m.id in ((old_row->>'mission_id')::uuid,(new_row->>'mission_id')::uuid);
  elsif tg_table_name='curriculum_weeks' then
    select array_agg(l.id) into ids from public.curriculum_lessons l
      where l.week_id in ((old_row->>'id')::uuid,(new_row->>'id')::uuid);
  else
    ids:=array[(old_row->>tg_argv[0])::uuid,(new_row->>tg_argv[0])::uuid];
  end if;
  select exists(select 1 from public.edu_curriculum_edition_lessons l join public.edu_curriculum_editions e on e.id=l.edition_id
    where l.lesson_id=any(ids) and e.baseline) into pinned;
  if pinned then raise exception 'EDITION_BASELINE_PINNED'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function edu_private.edu_guard_pinned_curriculum() from public,anon,authenticated;
create trigger edu_pin_week before update or delete on public.curriculum_weeks for each row execute function edu_private.edu_guard_pinned_curriculum('id');
create trigger edu_pin_lesson before update or delete on public.curriculum_lessons for each row execute function edu_private.edu_guard_pinned_curriculum('id');
create trigger edu_pin_contents before insert or update or delete on public.lesson_contents for each row execute function edu_private.edu_guard_pinned_curriculum('lesson_id');
create trigger edu_pin_blocks before insert or update or delete on public.edu_lesson_block_heads for each row execute function edu_private.edu_guard_pinned_curriculum('lesson_id');
create trigger edu_pin_missions before insert or update or delete on public.curriculum_missions for each row execute function edu_private.edu_guard_pinned_curriculum('lesson_id');
create trigger edu_pin_quizzes before insert or update or delete on public.mission_quizzes for each row execute function edu_private.edu_guard_pinned_curriculum();
create trigger edu_pin_ongoing before insert or update or delete on public.edu_ongoing_rules for each row execute function edu_private.edu_guard_pinned_curriculum('lesson_id');
commit;
