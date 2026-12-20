-- Waitlist intake only. No changes to accounts, enrolments, global marketing preferences or delivery queues.
create table public.edu_next_cohort_requests (
  course_id uuid not null references public.courses(id) on delete restrict,
  phone text not null check (phone ~ '^010[0-9]{8}$'),
  full_name text not null check (length(btrim(full_name)) between 1 and 50),
  privacy_agreed boolean not null check (privacy_agreed),
  kakao_agreed boolean not null check (kakao_agreed),
  consent_version text not null check (consent_version = '2026-12-18'),
  created_at timestamptz not null default now(),
  primary key (course_id, phone)
);
create index edu_next_cohort_requests_recent on public.edu_next_cohort_requests (course_id, created_at desc, phone);
alter table public.edu_next_cohort_requests enable row level security;
revoke all on public.edu_next_cohort_requests from public, anon, authenticated, service_role;
grant select, insert (course_id, phone, full_name, privacy_agreed, kakao_agreed, consent_version)
  on public.edu_next_cohort_requests to service_role;
