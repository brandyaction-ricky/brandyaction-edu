begin;
set local lock_timeout = '4s';

alter table public.edu_curriculum_outline_notices
  drop constraint edu_curriculum_outline_notices_kind_check,
  add constraint edu_curriculum_outline_notices_kind_check
    check (kind in ('notice', 'required') or (kind = 'appendix' and independent));

commit;
