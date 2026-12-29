begin;
-- No evidence fields on orders, payment payloads, public views or audit logs.
create table public.edu_bank_deposits (
 order_id uuid primary key references public.orders(id) on delete cascade,
 depositor text not null check (length(btrim(depositor)) between 1 and 60),
 kind text not null check (kind in ('none','personal','business','invoice')),
 evidence jsonb not null check(jsonb_typeof(evidence)='object' and octet_length(evidence::text)<=2000),
 due_at timestamptz not null,
 confirmed_at timestamptz, confirmed_by uuid references public.profiles(id),
 issued_at timestamptz, issued_by uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 check ((issued_at is null)=(issued_by is null)),
 check ((confirmed_at is null)=(confirmed_by is null)),
 check (issued_at is null or (confirmed_at is not null and kind<>'none'))
);
alter table public.edu_bank_deposits enable row level security;
revoke all on public.edu_bank_deposits from public,anon,authenticated,service_role;
grant select on public.edu_bank_deposits to service_role;
create policy bank_server_read on public.edu_bank_deposits for select to service_role using(true);
create index edu_bank_due on public.edu_bank_deposits(due_at) where confirmed_at is null;
create index edu_bank_issuance on public.edu_bank_deposits(order_id) where confirmed_at is not null and issued_at is null and kind<>'none';

-- Legacy checkout reuses pending rows. Never let it edit a bank reservation.
create function public.edu_guard_bank_order() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='pending' then raise exception 'BANK_ALREADY_PENDING';end if;
 if new.status='payment_failed' then
  if old.expires_at>now() then raise exception 'BANK_ALREADY_PENDING';end if;
  new.status:='cancelled'; new.cancelled_at:=now();
 end if;
 if new.status='paid' and not exists(select 1 from public.payments where order_id=old.id and provider='bank_transfer' and status='done') then raise exception 'BANK_CONFIRM_REQUIRED';end if;
 return new;
end; $$;
create trigger edu_guard_bank_order before update of customer_name,total_amount,discount_amount,expires_at,status on public.orders
 for each row when (old.order_number like 'BAE-BANK-%' and old.status='pending')
 execute function public.edu_guard_bank_order();

create function public.edu_bank_checkout(p_user_id uuid,p_cohort_id uuid,p_customer_name text,p_customer_email text,p_customer_phone text,p_terms_version text,p_privacy_version text,p_refund_policy_version text,p_code text,p_entry_src text,p_bank jsonb,p_amount integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; result jsonb; deadline timestamptz; k text:=p_bank->>'kind'; e jsonb:=p_bank->'evidence';
begin
 perform 1 from public.cohorts where id=p_cohort_id for update;
 select a.* into o from public.orders a join public.order_items i on i.order_id=a.id
 where a.user_id=p_user_id and i.cohort_id=p_cohort_id and a.status='pending' and a.expires_at>now()
 order by a.created_at desc limit 1 for update of a;
 if found then
  if o.order_number like 'BAE-BANK-%' then
   return jsonb_build_object('orderId',o.id,'bank',true,'totalAmount',o.total_amount,'existing',true);
  end if;
  -- Never relabel an order number that could still be open in a payment window.
  raise exception 'CARD_ALREADY_PENDING';
 end if;
 if k is null or k not in ('none','personal','business','invoice') or e is null or jsonb_typeof(e)<>'object'
    or (k='none' and e<>'{}'::jsonb)
    or (k='personal' and coalesce(e->>'phone','')!~'^01[016789][0-9]{7,8}$')
    or (k in ('business','invoice') and coalesce(e->>'registration','')!~'^[0-9]{10}$')
    or (k='invoice' and (not (e ?& array['company','owner','contact','contactPhone','email']) or length(trim(e->>'company'))=0 or length(trim(e->>'owner'))=0 or length(trim(e->>'contact'))=0 or (e->>'contactPhone')!~'^0[0-9]{8,10}$' or position('@' in e->>'email')<2))
 then raise exception 'BANK_INVALID'; end if;
 result:=public.edu_checkout_with_source(p_user_id,p_cohort_id,p_customer_name,p_customer_email,p_customer_phone,p_terms_version,p_privacy_version,p_refund_policy_version,p_code,p_entry_src);
 if (result->>'totalAmount')::integer is distinct from p_amount or p_amount<=0 then raise exception 'BANK_AMOUNT_CHANGED';end if;
 deadline:=now()+interval '72 hours';
 update public.orders set expires_at=deadline, order_number='BAE-BANK-'||substr(order_number,5)
 where id=(result->>'orderId')::uuid and user_id=p_user_id and status='pending' returning * into o;
 if not found then raise exception 'BANK_INVALID';end if;
 insert into public.edu_bank_deposits(order_id,depositor,kind,evidence,due_at)
 values(o.id,trim(p_bank->>'depositor'),k,e,deadline);
 return jsonb_build_object('orderId',o.id,'bank',true,'totalAmount',o.total_amount);
end; $$;

create function public.edu_expire_bank_deposits() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 with due as (select o.id from public.orders o join public.edu_bank_deposits d on d.order_id=o.id
   where o.status='pending' and d.confirmed_at is null and d.due_at<=now()
   order by d.due_at limit 500 for update of o skip locked)
 update public.orders set status='cancelled',cancelled_at=now() where id in(select id from due);
 get diagnostics n=row_count;
 return n;
end; $$;

create function public.edu_bank_manage(p_actor uuid,p_order uuid,p_action text,p_amount integer default null,p_date date default null,p_expected integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; d public.edu_bank_deposits%rowtype; item public.order_items%rowtype;
 pay public.payments%rowtype; ends timestamptz; is_admin boolean; transfer_time timestamptz; ref text;
begin
 select role='admin' into is_admin from public.profiles p where id=p_actor and status='active' and
 (role='admin' or (role='staff' and exists(select 1 from public.site_settings s where s.key='edu_staff_permissions_'||p_actor::text and s.value @> '{"orders":true}'::jsonb))) for share;
 if not found or (p_action='refund' and not is_admin) then raise exception 'BANK_FORBIDDEN';end if;
 select * into o from public.orders where id=p_order and order_number like 'BAE-BANK-%' for update;
 if not found then raise exception 'BANK_UNKNOWN';end if;
 select * into strict d from public.edu_bank_deposits where order_id=o.id for update;
 if p_action='cancel' then
  if o.status='cancelled' then return jsonb_build_object('ok',true);end if;
  if o.status<>'pending' then raise exception 'BANK_STATE';end if;
  update public.orders set status='cancelled',cancelled_at=now() where id=o.id;
 elsif p_action='confirm' then
  if o.status='paid' and d.confirmed_at is not null then return jsonb_build_object('ok',true);end if;
  if o.status<>'pending' or d.due_at<=clock_timestamp() or o.total_amount is distinct from p_amount or o.total_amount<=0 then raise exception 'BANK_STATE'; end if;
  select * into strict item from public.order_items where order_id=o.id;
  select operation_end_at into strict ends from public.cohorts where id=item.cohort_id;
  if ends<=now() or not exists(select 1 from public.profiles where id=o.user_id and status='active') then raise exception 'BANK_ACCESS';end if;
  insert into public.payments(order_id,provider,method,status,approved_amount,approved_at)
    values(o.id,'bank_transfer','무통장입금','done',o.total_amount,now());
  update public.orders set status='paid',paid_at=now(),expires_at=null where id=o.id;
  insert into public.enrollments(user_id,course_id,cohort_id,order_item_id,status,access_starts_at,access_ends_at)
    values(o.user_id,item.course_id,item.cohort_id,item.id,'active',now(),ends)
    on conflict(user_id,cohort_id) do update set order_item_id=excluded.order_item_id,
     status='active',access_starts_at=now(),access_ends_at=excluded.access_ends_at,revoked_at=null
     where public.enrollments.status<>'active';
  if not found then raise exception 'BANK_ACCESS';end if;
  update public.edu_bank_deposits set confirmed_at=now(),confirmed_by=p_actor where order_id=o.id;
  perform public.crm_sync_automatic_tags(o.user_id);
 elsif p_action='issue' then
  if d.issued_at is not null then return jsonb_build_object('ok',true);end if;
  if o.status not in ('paid','partially_refunded') or d.kind='none' or d.confirmed_at is null then raise exception 'BANK_STATE';end if;
  update public.edu_bank_deposits set issued_at=now(),issued_by=p_actor where order_id=o.id;
 elsif p_action='refund' then
  select * into strict pay from public.payments where order_id=o.id and provider='bank_transfer' for update;
  if p_date is null or p_date<(o.paid_at at time zone 'Asia/Seoul')::date or p_date>(now() at time zone 'Asia/Seoul')::date
    or p_amount is null or p_amount<=0 or pay.cancelled_amount is distinct from p_expected
    or p_amount>pay.approved_amount-pay.cancelled_amount or o.status not in ('paid','partially_refunded') then raise exception 'BANK_REFUND_INVALID'; end if;
  ref:='bank-'||o.id::text||'-'||pay.cancelled_amount::text;
  transfer_time:=p_date::timestamp at time zone 'Asia/Seoul';
  -- Existing synchronous ledger routine only writes local refund, payment and access records.
  perform public.finalize_toss_refund(o.order_number,p_amount,'무통장입금 계좌 환불',ref,jsonb_build_object('actor',p_actor,'date',p_date));
  update public.refunds set completed_at=transfer_time where payment_id=pay.id and provider_refund_key=ref;
  if not found then raise exception 'BANK_REFUND_INVALID';end if;
 else raise exception 'BANK_ACTION';end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,after_data)
 values(p_actor,'bank.'||p_action,'order',o.id::text,jsonb_build_object('amount',p_amount,'date',p_date));
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.edu_guard_bank_order(), public.edu_expire_bank_deposits(),
 public.edu_bank_checkout(uuid,uuid,text,text,text,text,text,text,text,text,jsonb,integer),
 public.edu_bank_manage(uuid,uuid,text,integer,date,integer) from public,anon,authenticated;
grant execute on function public.edu_expire_bank_deposits(),
 public.edu_bank_checkout(uuid,uuid,text,text,text,text,text,text,text,text,jsonb,integer),
 public.edu_bank_manage(uuid,uuid,text,integer,date,integer) to service_role;
commit;
