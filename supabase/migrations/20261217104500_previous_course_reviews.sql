-- Liveklass exports stay independent of EDU enrollments, orders and ratings.
create table public.previous_course_reviews (
  source text not null default 'liveklass:239500' check (source = 'liveklass:239500'),
  source_id integer not null check (source_id > 0),
  source_title text not null default '사업가 전용 마케팅 교육' check (source_title = '사업가 전용 마케팅 교육'),
  course_id uuid not null references public.courses(id) on delete restrict,
  author text not null check (btrim(author) <> ''),
  rating smallint not null check (rating between 1 and 5),
  written_at timestamptz not null,
  body text not null check (btrim(body) <> ''),
  hidden boolean not null default false,
  featured_slot smallint check (featured_slot between 1 and 3),
  check (not hidden or featured_slot is null),
  primary key (source, source_id),
  unique (course_id, featured_slot)
);
alter table public.previous_course_reviews enable row level security;
revoke all on table public.previous_course_reviews from public, anon, authenticated, service_role;
grant select, update (hidden, featured_slot) on table public.previous_course_reviews to service_role;
