-- Only the server may read links. Student access uses the live-feedback enrollment check.
create table public.edu_live_feedback_replays (
  id uuid primary key default gen_random_uuid(),
  live_date date not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  topic text not null default '' check (length(topic) <= 200),
  video_url text not null check (length(video_url) <= 2048 and video_url like 'https://%'),
  minutes integer check (minutes between 1 and 5999),
  published boolean not null default false,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  revision uuid not null default gen_random_uuid(),
  constraint replay_publication_review check (
    not published or (reviewed_at is not null and reviewed_by is not null)
  )
);
alter table public.edu_live_feedback_replays enable row level security;
revoke all on public.edu_live_feedback_replays from public, anon, authenticated;
grant select, insert, update, delete on public.edu_live_feedback_replays to service_role;
create index edu_live_feedback_replays_recent on public.edu_live_feedback_replays
  (live_date desc, created_at desc, id desc);
