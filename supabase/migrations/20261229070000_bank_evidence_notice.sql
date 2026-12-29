begin;
-- One delivery slot per deposit. A lost response after send is never retried blindly.
alter table public.edu_bank_deposits
 add column notice_state text not null default 'pending'
   check (notice_state in ('pending','preparing','sending','sent','unknown','failed')),
 add column notice_attempt integer not null default 0,
 add column notice_retries integer not null default 0,
 add column notice_after timestamptz,
 add column notice_message_id bigint;

create index edu_bank_notice_ready on public.edu_bank_deposits(confirmed_at,order_id)
 where confirmed_at is not null and issued_at is null and kind in ('invoice','business')
 and notice_state in ('pending','preparing');

-- Only pre-send preparation may be reclaimed after a crash.
create function public.edu_claim_bank_notice(p_order_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
 with candidate as (
   select d.order_id from public.edu_bank_deposits d join public.orders o on o.id=d.order_id
   where (p_order_id is null or d.order_id=p_order_id)
     and d.confirmed_at is not null and d.issued_at is null and d.kind in ('invoice','business')
     and d.notice_state in ('pending','preparing') and (d.notice_after is null or d.notice_after<=now())
     and o.status in ('paid','partially_refunded') and o.is_test_order is false
     and exists(select 1 from public.payments p where p.order_id=d.order_id and p.provider='bank_transfer'
                and p.status in ('done','partial_cancelled') and p.approved_amount>0)
   order by d.confirmed_at,d.order_id limit 1 for update of d skip locked
 ), claimed as (
   update public.edu_bank_deposits d set notice_state='preparing',notice_after=now()+interval '2 minutes',
     notice_attempt=d.notice_attempt+1 from candidate c where c.order_id=d.order_id
   returning d.order_id,d.notice_attempt
 ) select jsonb_build_object('id',order_id,'attempt',notice_attempt) from claimed
$$;

-- Recheck after looking up the private chat, immediately before sending.
create function public.edu_begin_bank_notice(p_order_id uuid,p_attempt integer)
returns jsonb language sql security definer set search_path = '' as $$
 with started as (
   update public.edu_bank_deposits d set notice_state='sending',notice_after=now()
   from public.orders o join public.payments p on p.order_id=o.id
   where d.order_id=p_order_id and d.notice_state='preparing' and d.notice_attempt=p_attempt and d.notice_after>now()
    and d.confirmed_at is not null and d.issued_at is null and d.kind in ('invoice','business')
    and o.id=d.order_id and o.status in ('paid','partially_refunded') and o.is_test_order is false
    and p.provider='bank_transfer' and p.status in ('done','partial_cancelled') and p.approved_amount>0
   returning d.kind,o.order_number,p.approved_amount
 ) select jsonb_build_object('kind',kind,'number',order_number,'amount',approved_amount) from started
$$;

create function public.edu_finish_bank_notice(p_order_id uuid,p_attempt integer,p_result text,p_message_id bigint,p_delay integer)
returns boolean language sql security definer set search_path = '' as $$
 with finished as (
  update public.edu_bank_deposits d set
   notice_state=case when p_result='waiting' then 'pending'
                     when p_result='retry' then case when notice_retries>=4 then 'failed' else 'pending' end else p_result end,
   notice_retries=notice_retries+case when p_result='retry' then 1 else 0 end,
   notice_after=case when p_result='waiting' then now()+interval '15 minutes'
                     when p_result='retry' and notice_retries<4 then now()+make_interval(secs=>greatest(60,p_delay)) end,
   notice_message_id=p_message_id
  where order_id=p_order_id and notice_attempt=p_attempt and
    ((notice_state='sending' and p_result in ('sent','unknown','retry','failed'))
      or (notice_state='preparing' and p_result='waiting'))
    and ((p_result='sent' and p_message_id>0) or (p_result<>'sent' and p_message_id is null))
  returning 1
 ) select exists(select 1 from finished)
$$;

revoke all on function public.edu_claim_bank_notice(uuid), public.edu_begin_bank_notice(uuid,integer),
 public.edu_finish_bank_notice(uuid,integer,text,bigint,integer) from public,anon,authenticated;
grant execute on function public.edu_claim_bank_notice(uuid), public.edu_begin_bank_notice(uuid,integer),
 public.edu_finish_bank_notice(uuid,integer,text,bigint,integer) to service_role;
commit;
