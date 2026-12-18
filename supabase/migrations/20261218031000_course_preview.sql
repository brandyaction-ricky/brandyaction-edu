-- Public preview is an explicit opt-in on a published, non-archived main lesson.
-- No anonymous access to lesson storage, block versions, raw reviews or counters.
create table public.edu_lesson_preview_views (
  lesson_id uuid primary key references public.curriculum_lessons(id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0)
);
alter table public.edu_lesson_preview_views enable row level security;
revoke all on public.edu_lesson_preview_views from public, anon, authenticated;
grant select, insert, update on public.edu_lesson_preview_views to service_role;

create function public.edu_open_course_preview(p_course uuid, p_lesson uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  payload jsonb;
begin
  select jsonb_build_object('body', lc.body_text, 'video', lc.vod_url, 'blocks', ver.document->'blocks')
    into payload
    from public.curriculum_lessons l
    join public.curriculum_weeks w on w.id = l.week_id
    join public.courses c on c.id = w.course_id
    left join public.lesson_contents lc on lc.lesson_id = l.id
    left join public.edu_lesson_block_heads h on h.lesson_id = l.id
    left join public.edu_lesson_block_versions ver on ver.id = h.revision and ver.lesson_id = l.id
    where l.id = p_lesson and l.is_preview and l.is_published and l.archived_at is null
      and w.is_published and w.archived_at is null and w.curriculum_track_id is null
      and c.id = p_course and c.status = 'published' and c.archived_at is null
    for share of c, w, l;
  if payload is null then return null; end if;
  insert into public.edu_lesson_preview_views as v (lesson_id, view_count) values (p_lesson, 1)
    on conflict (lesson_id) do update set view_count = v.view_count + 1;
  return payload;
end $$;
revoke all on function public.edu_open_course_preview(uuid,uuid) from public, anon, authenticated;
grant execute on function public.edu_open_course_preview(uuid,uuid) to service_role;

alter table public.reviews add column cohort_at_review text,
  add column progress_at_review smallint check (progress_at_review between 0 and 100);
-- Capture only at student submission. Existing reviews and moderation retain their snapshot.
create function edu_private.edu_review_at_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.status <> 'pending' or
    (new.body, new.rating, new.cohort_id) is not distinct from (old.body, old.rating, old.cohort_id)) then
    new.cohort_at_review := old.cohort_at_review;
    new.progress_at_review := old.progress_at_review;
    return new;
  end if;
  select c.name, (
    select round(100.0 * count(*) filter (where exists (
      select 1 from public.lesson_progress p where p.enrollment_id = e.id
        and p.lesson_id = l.id and p.completed_at is not null)) / nullif(count(*), 0))
    from public.curriculum_weeks w
    join public.curriculum_lessons l on l.week_id = w.id
    join public.edu_cohort_week_visibility wv on wv.week_id = w.id and wv.cohort_id = c.id and wv.is_published
    join public.edu_cohort_lesson_visibility lv on lv.lesson_id = l.id and lv.cohort_id = c.id and lv.is_published
    where w.course_id = new.course_id and w.curriculum_track_id is not distinct from c.curriculum_track_id
      and w.is_published and w.archived_at is null and l.is_published and l.archived_at is null
  ) into new.cohort_at_review, new.progress_at_review
  from public.cohorts c join public.enrollments e on e.cohort_id = c.id and e.course_id = c.course_id
  where c.id = new.cohort_id and c.course_id = new.course_id and e.user_id = new.user_id
    and e.status = 'active' and e.revoked_at is null
  order by e.created_at desc limit 1;
  return new;
end $$;
revoke all on function edu_private.edu_review_at_submission() from public, anon, authenticated;
create trigger edu_capture_review_snapshot before insert or update on public.reviews
  for each row execute function edu_private.edu_review_at_submission();

-- Other readers use the masked product-reviews API. Keep owner editing and operator moderation.
create policy edu_reviews_raw_scope on public.reviews as restrictive for select to anon, authenticated
  using (user_id = (select auth.uid()) or (select public.has_operator_permission('products')));
