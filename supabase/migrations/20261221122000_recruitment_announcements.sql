-- Isolated from live room settings, enrollment links and delivery queues.
create table public.edu_recruitment_announcements (
  period_id text not null check (period_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  version integer not null check (version > 0),
  body text not null check (length(trim(body)) between 1 and 6000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key(period_id, version)
);
alter table public.edu_recruitment_announcements enable row level security;
revoke all on public.edu_recruitment_announcements from public, anon, authenticated, service_role;
grant select, insert on public.edu_recruitment_announcements to service_role;
