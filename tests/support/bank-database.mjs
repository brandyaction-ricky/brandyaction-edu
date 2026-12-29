import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const migrations = [
  '202608040001_initial_education_platform',
  '202608060001_launch_transactions',
  '202608060002_security_hardening',
  '202608120006_crm',
  '202608160006_coupons',
  '202608160007_crm_automation_engine',
  '202608160008_customer_coupon_wallet',
  '202608160009_automatic_customer_tags',
  '202608190001_free_class_checkout',
  '202609080001_learning_missions_and_achievements',
  '20260914020500_configurable_customer_tag_rules',
  '20260914063811_configurable_tag_thresholds',
  '20260916074606_repair_payment_coupon_consistency',
  '20260916075611_align_zero_total_checkout',
  '20260927115057_admin_coupon_lifecycle',
];

export async function bankDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } });
  // Recreate only the Supabase platform objects referenced by these migrations.
  await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create role supabase_auth_admin;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, phone text);
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;
      create schema storage;
      create table storage.buckets(
        id text primary key, name text, public boolean,
        file_size_limit bigint, allowed_mime_types text[]
      );
      create table storage.objects(bucket_id text, name text);
      create function storage.foldername(text) returns text[] language sql
        as $$select string_to_array($1, chr(47))$$;
    `);

  for (const migration of migrations) {
    await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'));
  }

  await db.exec(
    `create table public.edu_consent_reward_config(coupon_id uuid);create table public.edu_consent_reward_awards(member_id uuid,wallet_id uuid);`,
  );
  await db.exec(readFileSync('supabase/migrations/20261105085527_campus_event_zone.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261105103056_campus_event_shared_link.sql', 'utf8'));
  await db.exec('alter table public.coupons add column is_alumni boolean not null default false');
  await db.exec(readFileSync('supabase/migrations/20260911100100_edu_refund_requests.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261106003248_partial_refund_stackable_coupons.sql', 'utf8'));
  const sql = (name) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
  await db.exec(sql('20260927060000_order_entry_source'));
  const source = sql('20261005024620_edu_entry_source_e2');
  await db.exec(
    source.slice(
      source.indexOf('create function public.edu_checkout_with_source'),
      source.indexOf('create or replace function public.edu_claim_recruitment_delivery'),
    ),
  );
  await db.exec(sql('20261229044000_bank_deposits'));
  await db.exec('alter table public.orders add column if not exists is_test_order boolean not null default false');
  await db.exec(sql('20261229070000_bank_evidence_notice'));
  await db.exec(`
    insert into auth.users(id,email,raw_user_meta_data) values
    ('${admin}','admin@example.invalid','{}'),('${student}','student@example.invalid','{}'),('${staff}','staff@example.invalid','{}');
    update public.profiles set role='admin' where id='${admin}';
    update public.profiles set role='staff' where id='${staff}';
    insert into public.courses(id,course_code,title,slug,category,status,list_price) values('${course}','MOON-QA','AI 문샷 챌린지','moon-qa','paid_class','published',2050000);
    insert into public.cohorts(id,cohort_code,course_id,name,status,price,recruitment_start_at,recruitment_end_at)
      values('${cohort}','MOON-QA','${course}','7기','recruiting',2050000,now()-interval '1 day',now()+interval '7 days');
    insert into public.coupons(name,code,discount_type,discount_value,product_scope,per_user_limit)
      values('할인','BANK_QA','fixed',100000,'all',1),('전액','ZERO_QA','fixed',2050000,'all',1);
  `);
  return db;
}
export const admin = '10000000-0000-4000-8000-000000000001',
  student = '10000000-0000-4000-8000-000000000002',
  staff = '10000000-0000-4000-8000-000000000003',
  course = '10000000-0000-4000-8000-000000000004',
  cohort = '10000000-0000-4000-8000-000000000005';
export const checkout = (db, bank, amount = 1950000, code = 'BANK_QA') =>
  db
    .query(
      `select public.edu_bank_checkout($1,$2,'홍길동','student@example.invalid','01000000000','v1','v1','v1',$3,'organic',$4,$5) as result`,
      [student, cohort, code, bank, amount],
    )
    .then((r) => r.rows[0].result);
export const manage = (db, actor, id, action, amount = null, date = null, expected = null) =>
  db.query('select public.edu_bank_manage($1,$2,$3,$4,$5,$6)', [actor, id, action, amount, date, expected]);
