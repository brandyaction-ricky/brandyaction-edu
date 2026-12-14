begin;

-- Include unused cohorts. A missing policy always means off.
create function public.edu_admin_ai_cohorts(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id=p_actor and role='admin' and status='active') then
    raise exception 'AI_ADMIN_REQUIRED';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',h.id, 'course',c.title, 'name',h.name, 'enabled',coalesce(s.enabled,false),
      'version',s.updated_at
    ) order by c.title,c.id,h.created_at desc,h.id),'[]'::jsonb)
    from public.cohorts h join public.courses c on c.id=h.course_id
    left join public.edu_ai_cohort_settings s on s.cohort_id=h.id
    where c.archived_at is null and h.archived_at is null
  );
end $$;

create function public.edu_admin_set_cohort_ai(p_actor uuid, p_cohort uuid, p_enabled boolean, p_version timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  old_policy public.edu_ai_cohort_settings%rowtype;
  new_stamp timestamptz;
begin
  perform 1 from public.profiles where id=p_actor and role='admin' and status='active' for share;
  if not found then raise exception 'AI_ADMIN_REQUIRED'; end if;
  if p_enabled is null then raise exception 'AI_SETTING_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtextextended('edu-ai-cohort:'||p_cohort::text,0));
  perform 1 from public.cohorts h join public.courses c on c.id=h.course_id
    where h.id=p_cohort and h.archived_at is null and c.archived_at is null for share of h,c;
  if not found then raise exception 'AI_COHORT_UNAVAILABLE'; end if;

  select * into old_policy from public.edu_ai_cohort_settings where cohort_id=p_cohort for update;
  if old_policy.updated_at is distinct from p_version or coalesce(old_policy.enabled,false)=p_enabled then
    raise exception 'AI_SETTING_CHANGED';
  end if;
  -- Use defaults on first activation and preserve custom limits on subsequent edits.
  if old_policy.cohort_id is null then
    insert into public.edu_ai_cohort_settings(cohort_id,enabled) values(p_cohort,p_enabled)
      on conflict (cohort_id) do nothing returning updated_at into new_stamp;
    if not found then raise exception 'AI_SETTING_CHANGED'; end if;
  else
    update public.edu_ai_cohort_settings set enabled=p_enabled,updated_at=clock_timestamp()
      where cohort_id=p_cohort returning updated_at into new_stamp;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data)
    values(p_actor,'cohort.ai_changed','cohort',p_cohort::text,
      jsonb_build_object('enabled',coalesce(old_policy.enabled,false)),
      jsonb_build_object('enabled',p_enabled));
  return jsonb_build_object('id',p_cohort,'enabled',p_enabled,'version',new_stamp);
end $$;

revoke all on function public.edu_admin_ai_cohorts(uuid),
  public.edu_admin_set_cohort_ai(uuid,uuid,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.edu_admin_ai_cohorts(uuid),
  public.edu_admin_set_cohort_ai(uuid,uuid,boolean,timestamptz) to service_role;
commit;
