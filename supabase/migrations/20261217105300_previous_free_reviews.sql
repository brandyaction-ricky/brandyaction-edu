-- Free-class reviews are shared by published free courses only, never by paid products.
alter table public.previous_course_reviews
  drop constraint previous_course_reviews_source_check,
  drop constraint previous_course_reviews_source_title_check,
  alter column course_id drop not null,
  alter column written_at drop not null,
  add column source_position integer,
  add column source_age text,
  add constraint previous_course_source_binding check (
    (source = 'liveklass:239500' and course_id is not null and written_at is not null
      and source_title = '사업가 전용 마케팅 교육') or
    (source = 'liveklass:240417' and course_id is null and source_position is not null
      and source_title = '자영업자 맞춤형 AI 마케팅 실전 전략')
  );
create unique index previous_course_reviews_source_slot on public.previous_course_reviews (source, featured_slot)
  where featured_slot is not null;
