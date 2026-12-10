begin;
-- An explicit setting always wins. Keep existing courses and earlier cohorts on their current paths.
alter table public.cohorts add column campus_office_open boolean not null default true;

create function private.moonshot_study_only_default(course uuid, cohort_name text)
returns boolean language sql immutable set search_path='' as $$
  select course in ('c73c9629-7e5e-478c-b337-8f044cfdf55f', '29ab7f32-5431-459b-acd8-900d8261e25d')
     and coalesce(substring(trim(cohort_name) from '^([0-9]+)[[:space:]]*기([[:space:]]|$)')::numeric >= 6, false);
$$;

update public.cohorts set campus_open=true, campus_office_open=false
where archived_at is null and private.moonshot_study_only_default(course_id,name);

-- A before-insert trigger fills omitted fields, including for future Moonshot cohorts.
alter table public.cohorts alter column campus_office_open drop default, alter column campus_open drop default;
create function private.initialise_campus_permissions()
returns trigger language plpgsql set search_path='' as $$
declare study_only boolean := private.moonshot_study_only_default(new.course_id,new.name);
begin
  new.campus_open := coalesce(new.campus_open,study_only);
  new.campus_office_open := coalesce(new.campus_office_open,not study_only);
  return new;
end;
$$;
create trigger initialise_campus_permissions before insert on public.cohorts
for each row execute function private.initialise_campus_permissions();

create or replace function private.campus_office_scope(p_enrollment uuid,p_owner uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.edu_campus_access_records e join public.profiles p on p.id=e.user_id join public.courses c on c.id=e.course_id
 join public.cohorts h on h.id=e.cohort_id and h.course_id=c.id where e.id=p_enrollment and e.user_id=p_owner and (p_owner=(select auth.uid()) or current_setting('role',true)='service_role') and p.status='active'
 and e.status='active' and e.revoked_at is null and (e.access_starts_at is null or e.access_starts_at<=now()) and (e.access_ends_at is null or e.access_ends_at>now())
 and c.status='published' and c.archived_at is null and h.archived_at is null and h.campus_office_open);
$$;
commit;
