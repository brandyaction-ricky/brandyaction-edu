-- BrandyAction OS SEO 칼럼 → EDU 아티클: one article per OS column, found again by its OS source id on every send.
-- Additive only: existing articles keep a null source id.
alter table public.articles add column if not exists os_source_id text;
create unique index if not exists articles_os_source_id_idx on public.articles(os_source_id) where os_source_id is not null;
