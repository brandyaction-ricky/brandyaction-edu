import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { transformSync } from 'esbuild';

function load(file, imports = {}) {
  const mod = {exports:{}};
  const {code} = transformSync(readFileSync(file,'utf8'), {loader:'ts',format:'cjs'});
  new Function('module','exports','require', code)(mod, mod.exports, id => {
    assert.ok(id in imports, id);
    return imports[id];
  });
  return mod.exports;
}
const rules = load('lib/purchase-onboarding.ts');
const cohort = randomUUID();
const user = randomUUID();
const origin = 'https://example.test';
const sample = {category:'운동·건강', detail:'헬스장'};
const url = origin + '/api/moonshot-industry?cohort=' + cohort;
function post(data, source = origin) {
  return new Request(url, {method:'POST', headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(data)});
}

test('17 choices, short non-empty details and a repeatable message', () => {
  assert.equal(new Set(rules.industryOptions).size, 17);
  for (const category of rules.industryOptions) assert.equal(rules.readIndustry({category,detail:' 반려동물 '}).detail, '반려동물');
  for (const detail of [null,42,'  ','x'.repeat(41),'hello\nthere']) assert.equal(rules.readIndustry({...sample,detail}),null);
  assert.equal(rules.readIndustry({...sample,category:'test'}),null);
  assert.equal(rules.repeatableGuide('(필독) 해당 페이지 공지는 1회만 확인하실 수 있습니다.\n다음 안내'), '마이페이지의 시작 안내에서 다시 확인할 수 있습니다.\n다음 안내');
});

test('real migration on isolated PostgreSQL: active paid and admin grants only, private answers and constraints',async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table profiles(id uuid primary key, full_name text, role text, status text, is_internal boolean, deleted_at timestamptz);
    create table courses(id uuid primary key, title text, list_price int, category text);
    create table cohorts(id uuid primary key, course_id uuid, status text, archived_at timestamptz, name text);
    create table orders(id uuid primary key, user_id uuid, status text, total_amount int, is_test_order boolean, subtotal int, discount_amount int);
    create table order_items(id uuid primary key, cohort_id uuid, order_id uuid);
    create table enrollments(user_id uuid, cohort_id uuid, course_id uuid, source text, status text, order_item_id uuid, access_starts_at timestamptz, access_ends_at timestamptz, revoked_at timestamptz);
    grant select on all tables in schema public to service_role;
    insert into profiles values ('${user}','학생','student','active',false,null);
    insert into courses values ('${cohort}','AI 문샷 챌린지',1000,'paid_class');
    insert into cohorts values ('${cohort}','${cohort}','active',null,'6기');
    insert into orders values ('${cohort}','${user}','paid',1000,false,1000,0);
    insert into order_items values ('${cohort}','${cohort}','${cohort}');
    insert into enrollments values ('${user}','${cohort}','${cohort}','purchase','active','${cohort}',now(),null,null);
  `);
  await db.exec(readFileSync('supabase/migrations/20261221004500_moonshot_industries.sql','utf8'));
  const roster = async () => (await db.query('select * from edu_moonshot_industry_roster')).rows;
  for (const role of ['anon','authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(roster, /permission denied/);
    await assert.rejects(db.query('select * from edu_moonshot_industries'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  assert.equal((await roster())[0].category,null);
  const insert = (category,detail) => db.query('insert into edu_moonshot_industries(user_id,category,detail) values ($1,$2,$3)',[user,category,detail]);
  await assert.rejects(insert('unknown','test'),/check constraint/);
  await assert.rejects(insert(sample.category,' '),/check constraint/);
  await insert(sample.category,sample.detail);
  assert.equal((await roster())[0].detail,sample.detail);
  await db.exec('reset role');
  for(const [change, expected] of [
    ["orders set status='partially_refunded'",1],["orders set status='refunded'",0],
    ["orders set total_amount=0,discount_amount=1000",1],["orders set is_test_order=true",0],
    ["orders set total_amount=0,subtotal=0",0],["courses set category='free'",0],
    ["courses set title='다른 과정'",0],["profiles set is_internal=true",0],
    ["cohorts set status='cancelled'",0],["cohorts set archived_at=now()",0],
    ["enrollments set source='admin_grant', order_item_id=null",1],
    ["enrollments set revoked_at=now()",0],["enrollments set access_ends_at=now()",0],
    ["enrollments set status='expired'",0],["orders set user_id=gen_random_uuid()",0],
  ]){
    await db.exec('begin; update ' + change);
    assert.equal((await roster()).length, expected, change);
    await db.exec('rollback');
  }
});

test('only a same-origin, authenticated cohort member can save, supplied user IDs are ignored',async()=>{
  let loggedIn = false, eligible = false, written;
  const db = { from(table) {
    const filters = {};
    return {
      select(){ return this; },
      eq(k,v){ filters[k]=v; return this; },
      maybeSingle(){
        if (table === 'site_settings') return {data:null};
        assert.equal(table,'edu_moonshot_industry_roster');
        assert.deepEqual(filters,{user_id:user,cohort_id:cohort});
        return {data:eligible ? sample : null};
      },
      upsert(value){ assert.equal(table,'edu_moonshot_industries'); written=value; return this; },
      single(){ return {data:sample}; },
    };
  }};
  const route=load('app/api/moonshot-industry/route.ts',{
    '@/lib/purchase-onboarding':rules, '@/lib/server-auth':{getAuthenticatedUser:async()=>loggedIn?{id:user}:null},
    '@/lib/supabase/admin':{createAdminClient:()=>db},
  });
  assert.equal((await route.GET(new Request(url))).status,401);
  loggedIn=true;
  assert.equal((await route.POST(post(sample))).status,403);
  assert.equal((await route.GET(new Request(url))).status,403);
  eligible=true;
  assert.equal((await route.POST(post(sample,'https://outside.example'))).status,403);
  assert.equal((await route.POST(post({...sample,detail:''}))).status,400);
  assert.equal(written,undefined);
  assert.equal((await route.POST(post({...sample,user_id:randomUUID()}))).status,200);
  assert.equal(written.user_id,user);
  assert.deepEqual((await (await route.GET(new Request(url))).json()).industry,sample);
});

test('operator needs both permissions and sees only counts plus missing names across pages',async()=>{
  let allow=false;
  const route=load('app/api/admin/moonshot-industry/route.ts',{
    '@/lib/purchase-onboarding':rules,
    '@/lib/operator-permissions':{getOperatorUser:async p=>{assert.equal(p,'products');return {permissions:{orders:allow}};}},
    '@/lib/supabase/admin':{createAdminClient:()=>({from:()=>({
      select(fields){assert.equal(fields,'category,full_name');return this;},
      eq(k,v){assert.equal(k,'cohort_id');assert.equal(v,cohort);return this;},
      order(){return this;},range(from){return {data:from===0 ? Array(500).fill({...sample,full_name:'숨김'}) : [{full_name:'미작성'}]};},
    })})},
  });
  assert.equal((await route.GET(new Request(url))).status,403);
  allow=true;
  assert.equal((await route.GET(new Request(origin))).status,400);
  assert.deepEqual(await (await route.GET(new Request(url))).json(), {counts:[[sample.category,500]],missing:['미작성']});
});
