-- EDU member boards. No changes to campus portfolios or historical questions.
begin;
create table public.edu_forum_boards (
  id text primary key default gen_random_uuid()::text,
  name text unique not null check(length(btrim(name)) between 1 and 32),
  sort_order int not null check(sort_order between 0 and 9999),
  hidden boolean not null default false,
  readers text[] not null default '{admin,mentor,paid}',
  writers text[] not null default '{admin}',
  commenters text[] not null default '{admin,mentor,paid}'
);
insert into public.edu_forum_boards(id,name,sort_order,readers,writers,commenters) values
 ('notice','공지',10,'{admin,mentor,paid,free,sponsor}','{admin}','{admin,mentor,paid}'),
 ('questions','질문·답변',20,'{admin,mentor,paid}','{paid}','{admin,mentor,paid}'),
 ('meetup','모임 후기',30,'{admin,mentor,paid,free,sponsor}','{paid}','{admin,mentor,paid}'),
 ('sponsor','협찬사 소식',40,'{admin,mentor,paid,free,sponsor}','{admin,sponsor}','{admin,mentor,paid,sponsor}');

create table public.edu_forum_sponsors (
  member uuid primary key references public.profiles(id) on delete cascade,
  brand text not null check(length(btrim(brand)) between 1 and 60),
  starts date not null, ends date not null check(ends>=starts)
);
create table public.edu_forum_attendance (
  member uuid references public.profiles(id) on delete cascade,
  meeting text check(length(btrim(meeting)) between 1 and 80),
  primary key(member,meeting)
);
create table public.edu_forum_posts (
  id uuid primary key default gen_random_uuid(),
  board text not null references public.edu_forum_boards(id) check(board<>'questions'),
  author uuid references public.profiles(id) on delete set null,
  grade text not null, sponsor_id uuid references public.profiles(id) on delete set null, brand text, meeting text, showcase boolean not null default false,
  title text not null check(length(btrim(title)) between 1 and 120),
  body text not null check(length(btrim(body)) between 1 and 5000),
  photos uuid[] not null default '{}' check(cardinality(photos)<=10),
  state text not null default 'published' check(state in ('published','pending','hidden','deleted')),
  pinned boolean not null default false, created_at timestamptz not null default now(),
  revision integer not null default 1,
  check((brand is not null)=(board='sponsor')),
  check((meeting is not null)=(board='meetup')),
  check(not showcase or board='meetup')
);
create index edu_forum_feed on public.edu_forum_posts(board,state,pinned desc,created_at desc,id);
create index edu_forum_authors on public.edu_forum_posts(author,created_at);
create table public.edu_forum_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.edu_forum_posts(id) on delete cascade,
  author uuid references public.profiles(id) on delete set null, grade text not null,
  body text not null check(length(btrim(body)) between 1 and 1500),
  hidden boolean not null default false, created_at timestamptz not null default now()
);
create index edu_forum_replies on public.edu_forum_comments(post_id,created_at);
create table public.edu_forum_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.edu_forum_posts(id) on delete cascade,
  reporter uuid references public.profiles(id) on delete set null,
  reason text not null check(length(btrim(reason)) between 1 and 300),
  resolved boolean not null default false, unique(post_id,reporter)
);
create table public.edu_forum_audit (
  id uuid primary key default gen_random_uuid(), actor uuid not null, action text not null,
  target text not null, changes jsonb not null, created_at timestamptz not null default now()
);

do $$
declare t text;
begin
 foreach t in array array['edu_forum_boards','edu_forum_sponsors','edu_forum_attendance','edu_forum_posts',
   'edu_forum_comments','edu_forum_reports','edu_forum_audit'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
   execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;
revoke update on public.edu_forum_audit from service_role;
grant delete on public.edu_forum_sponsors, public.edu_forum_attendance to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('edu-board-photos','edu-board-photos',false,2097152,array['image/webp']);

-- Resolve rights at request time. Only existing question operators can act as mentors.
create function public.edu_forum_role(p_actor uuid) returns text
language sql stable security invoker set search_path='' as $$
 select case
 when p.role='admin' then 'admin'
 when p.role='staff' and exists(select 1 from public.site_settings s
   where s.key='edu_staff_permissions_'||p_actor and s.value->'members'='true'::jsonb) then 'mentor'
 when exists(select 1 from public.edu_forum_sponsors s where s.member=p_actor
   and (now() at time zone 'Asia/Seoul')::date between s.starts and s.ends) then 'sponsor'
 when p.role='student' and exists(
   select 1 from public.enrollments e
   join public.courses c on c.id=e.course_id and c.category='paid_class' and c.list_price>0
   join public.cohorts h on h.id=e.cohort_id and h.course_id=c.id and h.status<>'cancelled'
   left join public.order_items i on i.id=e.order_item_id and i.cohort_id=e.cohort_id
   left join public.orders o on o.id=i.order_id and o.user_id=e.user_id
   where e.user_id=p_actor and e.status in ('active','expired') and e.revoked_at is null
   and e.access_starts_at<=now() and (e.source='admin_grant' or (e.source='purchase'
     and o.status in ('paid','partially_refunded') and not o.is_test_order
     and (o.total_amount>0 or (o.subtotal>0 and o.discount_amount=o.subtotal))))
 ) then 'paid' else 'free' end
 from public.profiles p where p.id=p_actor and p.status='active' and p.deleted_at is null
$$;

create function public.edu_forum_access(p_actor uuid)
returns table(id text,name text,sort_order integer,can_write boolean,can_comment boolean)
language sql stable security invoker set search_path='' as $$
 select b.id,b.name,b.sort_order,
  g=any(b.writers) and (b.id<>'meetup' or g='paid') and (b.id<>'sponsor' or g in ('admin','sponsor')),
  g=any(b.commenters)
 from public.edu_forum_boards b cross join public.edu_forum_role(p_actor) g
 where not b.hidden and g=any(b.readers)
 and (g<>'sponsor' or b.id in ('notice','meetup','sponsor'))
 and (b.id<>'questions' or g in ('paid','admin','mentor'))
 order by b.sort_order,b.id
$$;

create function public.edu_forum_read(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 grade_now text:=public.edu_forum_role(p_actor);
 kind text:=p_input->>'mode';
 selected text:=p_input->>'board';
 term text:=coalesce(p_input->>'q','');
 pg integer:=coalesce((p_input->>'page')::integer,0);
 item uuid:=(p_input->>'post')::uuid;
 allowed record;
 result jsonb;
begin
 if grade_now is null then raise exception 'FORUM_DENIED'; end if;
 if kind='admin' then
  if grade_now<>'admin' then raise exception 'FORUM_DENIED'; end if;
  return jsonb_build_object(
   'boards',(select jsonb_agg(b order by b.sort_order,b.id) from public.edu_forum_boards b),
   'sponsors',coalesce((select jsonb_agg(s order by s.ends desc) from public.edu_forum_sponsors s),'[]'),
   'reports',coalesce((select jsonb_agg((to_jsonb(r)-'reporter')||jsonb_build_object('board',f.board,'title',f.title)) from public.edu_forum_reports r join public.edu_forum_posts f on r.post_id=f.id where not r.resolved),'[]'),
   'recent',coalesce((select jsonb_agg(x) from (select actor,action,target,created_at from public.edu_forum_audit order by created_at desc limit 30) x),'[]')
  );
 end if;
 if kind='menu' then
  return jsonb_build_object('grade',grade_now,
   'boards',coalesce((select jsonb_agg(b order by b.sort_order,b.id) from public.edu_forum_access(p_actor) b),'[]'),
   'meetings',coalesce((select jsonb_agg(a.meeting order by a.meeting) from public.edu_forum_attendance a where a.member=p_actor),'[]'),
   'brands',case when grade_now='admin' then coalesce((select jsonb_agg(jsonb_build_object('member',s.member,'brand',s.brand))
    from public.edu_forum_sponsors s where (now() at time zone 'Asia/Seoul')::date between s.starts and s.ends),'[]') else '[]'::jsonb end);
 end if;
 select * into allowed from public.edu_forum_access(p_actor) where id=selected;
 if not found or selected='questions' then raise exception 'FORUM_DENIED'; end if;
 if kind='upload' then
  if not allowed.can_write or (selected='meetup' and not exists(select 1 from public.edu_forum_attendance where member=p_actor)) then raise exception 'FORUM_DENIED'; end if;
  if (select count(*) from storage.objects o where o.bucket_id='edu-board-photos' and o.name like p_actor::text||'/%'
       and o.created_at>now()-interval '24 hours')>=100 then raise exception 'FORUM_LIMIT'; end if;
  return 'true';
 end if;
 if kind is distinct from 'feed' or pg not between 0 and 10000 or length(term)>100 then raise exception 'FORUM_INVALID'; end if;
 with matches as materialized (
  select f.* from public.edu_forum_posts f where f.board=selected
   and (f.state='published' or (f.state='pending' and f.author=p_actor) or (grade_now='admin' and f.state<>'deleted'))
   and (item is null or f.id=item)
   and (term='' or strpos(lower(f.title||' '||f.body),lower(term))>0)
  order by f.pinned desc,f.created_at desc,f.id limit 16 offset pg*15
 ), visible as (select * from matches order by pinned desc,created_at desc,id limit 15)
 select jsonb_build_object('more',(select count(*) from matches)>15,
  'posts',coalesce(jsonb_agg((to_jsonb(f)-'author'-'photos'-'sponsor_id'-'showcase')||jsonb_build_object(
   'showcase',case when f.author=p_actor or grade_now='admin' then f.showcase else false end,
   'mine',coalesce(f.author=p_actor,false),'photoCount',cardinality(f.photos),
   'commentCount',(select count(*) from public.edu_forum_comments c where c.post_id=f.id and not c.hidden),
   'comments',case when item is not null then coalesce((select jsonb_agg((to_jsonb(c)-'author')||
     jsonb_build_object('mine',coalesce(c.author=p_actor,false)) order by c.created_at,c.id)
     from public.edu_forum_comments c where c.post_id=f.id and (not c.hidden or grade_now='admin')),'[]') else '[]'::jsonb end,
   'canReply',allowed.can_comment and f.state='published' and (grade_now<>'sponsor' or (f.sponsor_id=p_actor and f.board='sponsor'))
  ) order by f.pinned desc,f.created_at desc,f.id),'[]')) into result from visible f;
 return result;
end $$;

create function public.edu_forum_manage(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 cmd text:=p_input->>'action';
 target text:=p_input->>'board';
 person uuid;
 b public.edu_forum_boards;
begin
 if public.edu_forum_role(p_actor) is distinct from 'admin' then raise exception 'FORUM_DENIED'; end if;
 if cmd='add' then
  insert into public.edu_forum_boards(name,sort_order) values(btrim(p_input->>'name'),(p_input->>'sort_order')::int)
  returning id into target;
 elsif cmd='settings' then
  select * into b from public.edu_forum_boards where id=target for update;
  if not found then raise exception 'FORUM_INVALID'; end if;
  b.readers:=array(select jsonb_array_elements_text(p_input->'readers'));
  b.writers:=array(select jsonb_array_elements_text(p_input->'writers'));
  b.commenters:=array(select jsonb_array_elements_text(p_input->'commenters'));
  if not ('admin'=any(b.readers)) or not b.readers<@array['admin','mentor','paid','sponsor','free']
   or not b.commenters<@b.readers or not b.writers<@b.readers
   or (target='questions' and (not b.readers<@array['admin','mentor','paid'] or not b.writers<@array['paid']))
   or (target='meetup' and not b.writers<@array['paid'])
   or (target='sponsor' and not b.writers<@array['admin','sponsor'])
   or (target<>'sponsor' and 'sponsor'=any(b.writers||b.commenters))
   or (target not in ('notice','meetup','sponsor') and 'sponsor'=any(b.readers))
   then raise exception 'FORUM_INVALID'; end if;
  update public.edu_forum_boards set hidden=(p_input->>'hidden')::boolean,sort_order=(p_input->>'sort_order')::int,
   readers=b.readers,writers=b.writers,commenters=b.commenters where id=target;
 elsif cmd in ('sponsor','revoke','attend','unattend') then
  if cmd='revoke' then person:=(p_input->>'member')::uuid;
  else
   select p.id into strict person from public.profiles p where lower(p.email)=lower(btrim(p_input->>'email'))
    and p.status='active' and p.deleted_at is null and p.role='student';
  end if;
  target:=person::text;
  if cmd='sponsor' then
   insert into public.edu_forum_sponsors(member,brand,starts,ends) values(person,btrim(p_input->>'brand'),(p_input->>'starts')::date,(p_input->>'ends')::date)
   on conflict(member) do update set brand=excluded.brand,starts=excluded.starts,ends=excluded.ends;
  elsif cmd='revoke' then delete from public.edu_forum_sponsors where member=person;
  elsif cmd='attend' then insert into public.edu_forum_attendance(member,meeting) values(person,btrim(p_input->>'meeting')) on conflict do nothing;
  else delete from public.edu_forum_attendance where member=person and meeting=btrim(p_input->>'meeting');
  end if;
 elsif cmd='resolve' then
  update public.edu_forum_reports set resolved=true where id=(p_input->>'report')::uuid returning id::text into target;
 else raise exception 'FORUM_INVALID';
 end if;
 if target is null then raise exception 'FORUM_INVALID'; end if;
 insert into public.edu_forum_audit(actor,action,target,changes) values(p_actor,cmd,target,p_input-'email');
 return jsonb_build_object('ok',true);
exception when no_data_found or too_many_rows then raise exception 'FORUM_MEMBER';
end $$;

create function public.edu_forum_write(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 g text:=public.edu_forum_role(p_actor);
 cmd text:=p_input->>'action';
 selected text:=p_input->>'board';
 dest text:=p_input->>'destination';
 b record;
 f public.edu_forum_posts;
 title_in text:=btrim(p_input->>'title');
 body_in text:=btrim(p_input->>'body');
 event_name text:=btrim(p_input->>'meeting');
 company text;
 partner uuid;
 picture_ids uuid[];
begin
 select * into b from public.edu_forum_access(p_actor) where id=selected;
 if not found or selected='questions' then raise exception 'FORUM_DENIED'; end if;
 if cmd is distinct from 'create' then
  select * into f from public.edu_forum_posts where id=(p_input->>'post')::uuid and board=selected and state<>'deleted' for update;
  if not found or (f.state<>'published' and g<>'admin' and not (f.state='pending' and f.author is not distinct from p_actor))
   then raise exception 'FORUM_DENIED'; end if;
  if cmd in ('edit','publish','move','delete','hide','pin','restore') and (p_input->>'revision')::integer is distinct from f.revision
   then raise exception 'FORUM_STALE'; end if;
 end if;
 if cmd in ('create','edit') then
  if not b.can_write or (cmd='edit' and (f.author is distinct from p_actor or f.state='hidden')) then raise exception 'FORUM_DENIED'; end if;
  if selected='meetup' and not exists(select 1 from public.edu_forum_attendance where member=p_actor and meeting=event_name)
   then raise exception 'FORUM_MEETING'; end if;
  if selected='sponsor' then
   partner:=case when g='sponsor' then p_actor when cmd='edit' then f.sponsor_id else (p_input->>'partner')::uuid end;
   select brand into company from public.edu_forum_sponsors where member=partner and (now() at time zone 'Asia/Seoul')::date between starts and ends;
   if company is null then raise exception 'FORUM_DENIED'; end if;
  end if;
  if cmd='edit' and not p_input?'photos' then picture_ids:=f.photos;
  else
   picture_ids:=array(select jsonb_array_elements_text(p_input->'photos')::uuid);
   if cardinality(picture_ids)>10 or exists(select 1 from unnest(picture_ids) x where not exists(
     select 1 from storage.objects o where o.bucket_id='edu-board-photos' and o.name=p_actor::text||'/'||x::text||'.webp'))
    then raise exception 'FORUM_INVALID'; end if;
  end if;
  if cmd='create' then
   insert into public.edu_forum_posts(board,author,grade,brand,sponsor_id,title,body,photos,meeting,showcase,state)
    values(selected,p_actor,g,company,partner,title_in,body_in,picture_ids,
     case when selected='meetup' then event_name end,selected='meetup' and coalesce((p_input->>'showcase')::boolean,false),
     case when g='sponsor' then 'pending' else 'published' end) returning * into f;
  else
   update public.edu_forum_posts set title=title_in,body=body_in,photos=picture_ids,brand=company,
    meeting=case when selected='meetup' then event_name end,showcase=selected='meetup' and coalesce((p_input->>'showcase')::boolean,false),
    state=case when g='sponsor' then 'pending' else 'published' end,revision=revision+1 where id=f.id returning * into f;
  end if;
 elsif cmd='delete' and f.author=p_actor then
  update public.edu_forum_posts set state='deleted',revision=revision+1 where id=f.id;
 elsif cmd='comment' and b.can_comment and f.state='published' and (g<>'sponsor' or (selected='sponsor' and f.sponsor_id=p_actor)) then
  insert into public.edu_forum_comments(post_id,author,grade,body) values(f.id,p_actor,g,body_in);
 elsif cmd='report' and f.state='published' then
  insert into public.edu_forum_reports(post_id,reporter,reason) values(f.id,p_actor,body_in) on conflict do nothing;
 elsif g='admin' and cmd in ('publish','hide','restore','move','pin','hideComment') then
  if cmd='publish' and f.state='pending' and exists(select 1 from public.edu_forum_sponsors s where s.member=f.sponsor_id
    and s.brand=f.brand and (now() at time zone 'Asia/Seoul')::date between s.starts and s.ends) then
   update public.edu_forum_posts set state='published',revision=revision+1 where id=f.id;
  elsif cmd='hide' and f.state='published' then
   update public.edu_forum_posts set state='hidden',revision=revision+1 where id=f.id;
  elsif cmd='restore' and f.state='hidden' then
   update public.edu_forum_posts set state='published',revision=revision+1 where id=f.id;
  elsif cmd='pin' and f.state='published' and selected='notice' then
   update public.edu_forum_posts set pinned=not pinned,revision=revision+1 where id=f.id;
  elsif cmd='move' and f.state='published' and selected not in ('meetup','sponsor') and dest not in ('meetup','sponsor','questions')
    and exists(select 1 from public.edu_forum_boards d join public.edu_forum_boards s on s.id=selected
     where d.id=dest and not d.hidden and d.readers<@s.readers) then
   update public.edu_forum_posts set board=dest,pinned=false,revision=revision+1 where id=f.id;
  elsif cmd='hideComment' then
   update public.edu_forum_comments set hidden=true where post_id=f.id and id=(p_input->>'comment')::uuid;
   if not found then raise exception 'FORUM_INVALID'; end if;
  else raise exception 'FORUM_INVALID';
  end if;
  insert into public.edu_forum_audit(actor,action,target,changes) values(p_actor,cmd,f.id::text,p_input-'body');
 else raise exception 'FORUM_DENIED';
 end if;
 return jsonb_build_object('id',f.id,'state',f.state);
end $$;

-- The web server reads a single private object after rechecking view permissions.
create function public.edu_forum_photo(p_actor uuid,p_post uuid,p_slot int,p_revision int)
returns text language sql stable security invoker set search_path='' as $$
 select f.author::text||'/'||f.photos[p_slot+1]::text||'.webp'
 from public.edu_forum_posts f join public.edu_forum_access(p_actor) b on b.id=f.board
 where f.id=p_post and f.revision=p_revision and p_slot between 0 and 9
 and (f.state='published' or (f.state='pending' and f.author=p_actor) or (public.edu_forum_role(p_actor)='admin' and f.state<>'deleted'))
$$;

revoke execute on function public.edu_forum_role(uuid),public.edu_forum_access(uuid),public.edu_forum_read(uuid,jsonb),
 public.edu_forum_write(uuid,jsonb),public.edu_forum_manage(uuid,jsonb),public.edu_forum_photo(uuid,uuid,int,int) from public,anon,authenticated;
grant execute on function public.edu_forum_role(uuid),public.edu_forum_access(uuid),public.edu_forum_read(uuid,jsonb),
 public.edu_forum_write(uuid,jsonb),public.edu_forum_manage(uuid,jsonb),public.edu_forum_photo(uuid,uuid,int,int) to service_role;
commit;
