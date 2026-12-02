begin;
set local lock_timeout = '4s';

alter table public.edu_questions add column edition_id uuid references public.edu_curriculum_editions(id);
create index edu_question_edition_idx on public.edu_questions(edition_id) where edition_id is not null;

create function public.edu_create_edition_question(
  p_actor uuid, p_request uuid, p_enrollment uuid, p_edition uuid, p_lesson uuid, p_content text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  lesson record;
  receipt public.edu_mutation_receipts%rowtype;
  intent text;
  saved jsonb;
begin
  if p_request is null or p_lesson is null or p_content is null
     or length(btrim(p_content)) not between 1 and 10000 then raise exception 'QUESTION_INVALID'; end if;

  select entry.*, ed.title as edition_title into lesson
    from public.edu_read_curriculum_edition_outline(p_actor,p_enrollment,p_edition,p_lesson) entry
    join public.edu_curriculum_editions ed on ed.id=p_edition
    where entry.lesson_id=p_lesson;
  if not found then raise exception 'EDITION_FORBIDDEN'; end if;

  intent := md5(jsonb_build_array(p_enrollment,p_edition,p_lesson,p_content)::text);
  insert into public.edu_mutation_receipts(actor_id,request_id,target_table,fingerprint)
    values(p_actor,p_request,'edu_edition_question',intent) on conflict do nothing;
  select * into strict receipt from public.edu_mutation_receipts
    where actor_id=p_actor and request_id=p_request for update;
  if receipt.target_table<>'edu_edition_question' or receipt.fingerprint<>intent then raise exception 'QUESTION_REQUEST_REUSED'; end if;
  if receipt.result is not null then return receipt.result; end if;
  if (select count(*) from public.edu_questions where user_id=p_actor and created_at>now()-interval '1 hour')>=30
    then raise exception 'QUESTION_RATE_LIMIT'; end if;

  insert into public.edu_questions(user_id,course_id,enrollment_id,edition_id,lesson_id,learning_context,
                                   title,content,category,visibility,sharing_requested)
    values(p_actor,lesson.course_id,p_enrollment,p_edition,p_lesson,
      concat_ws(' · ',lesson.edition_title,case when lesson.week_number=0 then '0주차 OT' else lesson.day_number||'일차' end,lesson.title),
      left(regexp_replace(btrim(p_content),'[[:space:]]+',' ','g'),70),btrim(p_content),'learning','private',false)
    returning jsonb_build_object('id',id) into saved;
  update public.edu_mutation_receipts set result=saved where actor_id=p_actor and request_id=p_request;
  return saved;
end;
$$;
revoke all on function public.edu_create_edition_question(uuid,uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.edu_create_edition_question(uuid,uuid,uuid,uuid,uuid,text) to service_role;
commit;
