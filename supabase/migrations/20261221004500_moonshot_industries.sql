-- One answer per student. Do not expose the response through public profiles.
create table public.edu_moonshot_industries (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  category text not null check (category in (
    '미용·뷰티','운동·건강','음식점·카페','식품·정육','온라인 판매','교육·학원',
    '강사·코치','인테리어·시공','설치·수리','병원·의료','사진·영상','디자인·제작',
    '공방·클래스','전문직·상담','반려동물','숙박·공간대여','기타'
  )),
  detail text not null check (char_length(btrim(detail)) between 1 and 40 and detail !~ '[[:cntrl:]]'),
  updated_at timestamptz not null default now()
);
alter table public.edu_moonshot_industries enable row level security;
revoke all on public.edu_moonshot_industries from public, anon, authenticated;
grant select, insert, update on public.edu_moonshot_industries to service_role;

-- Shared audience for the student's guide and the operator's cohort counts.
create view public.edu_moonshot_industry_roster with (security_invoker = true) as
select e.user_id, e.cohort_id, h.name as cohort_name, c.title as course_title, p.full_name, i.category, i.detail,
  case when e.source = 'purchase' and o.status = 'paid' then o.id end as paid_order_id
from public.enrollments e
join public.profiles p on p.id = e.user_id
join public.cohorts h on h.id = e.cohort_id and h.course_id = e.course_id
join public.courses c on c.id = e.course_id
left join public.order_items oi on oi.id = e.order_item_id and oi.cohort_id = e.cohort_id
left join public.orders o on o.id = oi.order_id and o.user_id = e.user_id
left join public.edu_moonshot_industries i on i.user_id = e.user_id
where c.category = 'paid_class' and c.list_price > 0 and c.title like '%문샷%'
  and h.archived_at is null and h.status <> 'cancelled' and p.role = 'student' and p.status = 'active'
  and not coalesce(p.is_internal, false) and p.deleted_at is null
  and e.status = 'active' and e.revoked_at is null and (e.access_ends_at is null or e.access_ends_at > now())
  and ((e.source = 'admin_grant' and e.access_starts_at <= now())
    or (e.source = 'purchase' and o.status in ('paid','partially_refunded')
        and (o.total_amount > 0 or (o.total_amount = 0 and o.subtotal > 0 and o.discount_amount = o.subtotal))
        and o.is_test_order = false));
revoke all on public.edu_moonshot_industry_roster from public, anon, authenticated;
grant select on public.edu_moonshot_industry_roster to service_role;
