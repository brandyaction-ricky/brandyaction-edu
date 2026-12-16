-- Only the server may write a validated submission or read the member inbox.
create table public.edu_live_feedback_applications (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  audience text not null check (audience in ('student', 'graduate')),
  funnel_status text not null check (length(funnel_status) <= 1500 and funnel_status ~ '[^[:space:]]'),
  funnel_metrics text not null check (length(funnel_metrics) <= 1500 and funnel_metrics ~ '[^[:space:]]'),
  creative_urls text[] not null default '{}' check (cardinality(creative_urls) <= 10),
  landing_url text not null default '' check (landing_url = '' or (landing_url ~* '^https://' and length(landing_url) <= 1000)),
  product_package text not null default '' check (length(product_package) <= 1500),
  question text not null default '' check (length(question) <= 1500),
  show_channel boolean not null default false,
  show_brand boolean not null default false,
  show_face boolean not null default false,
  show_metrics boolean not null default false,
  allow_clips boolean not null default false,
  edit_consent boolean not null check (edit_consent),
  privacy_consent boolean not null check (privacy_consent),
  consent_version text not null,
  -- Withdrawn profiles may be retained after the authentication account is erased.
  foreign key (user_id) references auth.users(id) on delete cascade,
  primary key (user_id, request_id)
);
create index edu_feedback_received_idx on public.edu_live_feedback_applications (created_at desc, request_id desc);
alter table public.edu_live_feedback_applications enable row level security;
revoke all on public.edu_live_feedback_applications from public, anon, authenticated, service_role;
grant select, insert on public.edu_live_feedback_applications to service_role;
