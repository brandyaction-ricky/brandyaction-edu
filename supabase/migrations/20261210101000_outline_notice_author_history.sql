begin;
set local lock_timeout = '4s';

create table public.edu_outline_notice_versions (
  id uuid primary key default gen_random_uuid(),
  notice_id uuid not null references public.edu_curriculum_outline_notices(id) on delete cascade,
  version_number integer not null,
  created_at timestamptz not null default now(),
  editor_id uuid references public.profiles(id) on delete set null,
  editor text not null,
  source text not null check (source in ('baseline','autosave','manual','publish','hide')),
  note text not null default '' check (length(note)<=160),
  kind text not null,
  title text not null,
  body text not null,
  unique(notice_id,version_number)
);
alter table public.edu_outline_notice_versions enable row level security;
revoke all on public.edu_outline_notice_versions from public,anon,authenticated;
grant select,insert on public.edu_outline_notice_versions to service_role;

-- Preserve exactly the document the editor could open before this migration.
-- The author of the original edit is unknown.
insert into public.edu_outline_notice_versions(notice_id,version_number,editor,source,note,kind,title,body)
select id,version,'편집자 기록 없음','baseline',
  case when published then '기록 시작 시점의 공개본' else '기록 시작 시점의 비공개 글' end,
  kind,title,coalesce(E'edu-notice-blocks:v1\n'||author_document::text,body)
from public.edu_curriculum_outline_notices;

create function public.edu_save_outline_notice_version(
 p_actor uuid,p_cohort uuid,p_id uuid,p_expected integer,p_request uuid,p_action text,p_note text,
 p_draft jsonb,p_display jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 current_notice public.edu_curriculum_outline_notices%rowtype;
 receipt public.edu_outline_notice_versions%rowtype;
 editor_name text;
 visible boolean;
begin
 if public.mission_operator_allowed(p_actor,'products') is not true then raise insufficient_privilege; end if;
 if p_action not in ('autosave','manual','publish','hide') or p_action is null
    or p_expected is null or p_expected<0 or p_request is null or p_note is null or length(p_note)>160
    or p_draft->>'kind' not in ('notice','required','appendix') or length(p_draft->>'title')>160
    then raise exception 'NOTICE_INVALID'; end if;
 -- Concurrent first saves for the same new document must also serialize.
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into current_notice from public.edu_curriculum_outline_notices where id=p_id for update;
 if current_notice.id is not null and current_notice.cohort_id<>p_cohort then raise exception 'NOTICE_CHANGED'; end if;
 select * into receipt from public.edu_outline_notice_versions where id=p_request;
 if found then
   if (receipt.notice_id,receipt.editor_id,receipt.source,receipt.title,receipt.body,receipt.kind,receipt.note)
      is distinct from (p_id,p_actor,p_action,p_draft->>'title',p_draft->>'body',p_draft->>'kind',p_note)
      or receipt.version_number<>current_notice.version then raise exception 'NOTICE_CHANGED'; end if;
   return jsonb_build_object('id',p_id,'version',receipt.version_number,'published',current_notice.published);
 end if;
 if coalesce(current_notice.version,0)<>p_expected then raise exception 'NOTICE_CHANGED'; end if;

 visible := p_action='publish';
 if current_notice.id is null then
   insert into public.edu_curriculum_outline_notices(id,cohort_id,week_id,lesson_id,placement,independent,
       source_lesson_id,source_revision,title,kind,body,author_document,published)
   values(p_id,p_cohort,(p_draft->>'week_id')::uuid,(p_draft->>'lesson_id')::uuid,p_draft->>'placement',
       (p_draft->>'independent')::boolean,(p_draft->>'source_lesson_id')::uuid,(p_draft->>'source_revision')::uuid,
       coalesce(nullif(trim(p_draft->>'title'),''),'작성 중인 글'),p_draft->>'kind',
       case when visible then p_display->>'body' else '작성 중인 글' end,
       case when visible then nullif(p_display->'author_document','null'::jsonb) end,visible)
   returning * into current_notice;
 else
   -- Keep public content and location intact on every private checkpoint.
   update public.edu_curriculum_outline_notices set
      title=case when visible then trim(p_draft->>'title') else title end,
      kind=case when visible then p_draft->>'kind' else kind end,
      body=case when visible then p_display->>'body' else body end,
      author_document=case when visible then nullif(p_display->'author_document','null'::jsonb) else author_document end,
      published=case when visible then true when p_action='hide' then false else published end
   where id=p_id returning * into current_notice;
 end if;
 select coalesce(nullif(full_name,''),'이름 없는 관리자') into strict editor_name from public.profiles where id=p_actor;
 insert into public.edu_outline_notice_versions(id,notice_id,version_number,editor_id,editor,source,note,kind,title,body)
 values(p_request,p_id,current_notice.version,p_actor,editor_name,p_action,p_note,p_draft->>'kind',p_draft->>'title',p_draft->>'body');
 return jsonb_build_object('id',p_id,'version',current_notice.version,'published',current_notice.published);
end;
$$;
revoke all on function public.edu_save_outline_notice_version(uuid,uuid,uuid,integer,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.edu_save_outline_notice_version(uuid,uuid,uuid,integer,uuid,text,text,jsonb,jsonb) to service_role;
-- Keep the editable draft in the existing private deletion archive as well as the published row.
create or replace function public.edu_delete_outline_notice(p_actor uuid,p_cohort uuid,p_notice uuid,p_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  original public.edu_curriculum_outline_notices;
  last_edit jsonb;
begin
  if public.mission_operator_allowed(p_actor,'products') is not true then raise insufficient_privilege; end if;
  select * into original from public.edu_curriculum_outline_notices
    where id=p_notice and cohort_id=p_cohort and version=p_version for update;
  if not found then return false; end if;
  select to_jsonb(v) into last_edit from public.edu_outline_notice_versions v
    where v.notice_id=p_notice order by version_number desc limit 1;
  insert into edu_private.deleted_outline_notices(id,cohort_id,deleted_by,original)
    values(p_notice,p_cohort,p_actor,to_jsonb(original)||jsonb_build_object('latest_edit',last_edit));
  delete from public.edu_curriculum_outline_notices where id=p_notice;
  return true;
end;
$$;
commit;
