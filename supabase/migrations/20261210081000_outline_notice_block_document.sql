begin;
set local lock_timeout = '4s';
-- The table is accessible only to the service role. Readers and edition
-- snapshots project body explicitly and never select the author document.
alter table public.edu_curriculum_outline_notices
  add column author_document jsonb,
  drop constraint edu_curriculum_outline_notices_body_check,
  add constraint edu_curriculum_outline_notices_body_check check (
    length(trim(body)) between 1 and case
      when starts_with(body, E'edu-notice-blocks:v1\n') then 2000000
      when starts_with(body, E'edu-lesson:v1\n') then 100000 else 6000 end
  );
commit;
