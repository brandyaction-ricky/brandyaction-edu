import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { transformSync } from 'esbuild';

function load(file, imports={}) {
  const mod={exports:{}};
  const {code}=transformSync(readFileSync(file,'utf8'),{loader:'ts',format:'cjs'});
  new Function('module','exports','require',code)(mod,mod.exports,id=>{
    assert.ok(id in imports,id);
    return imports[id];
  });
  return mod.exports;
}
const rules=load('lib/next-cohort.ts',{
  './platform-rules':load('lib/platform-rules.ts'),
  './product-conversion':load('lib/product-conversion.ts'),
});
const id=randomUUID();
const paid={id,status:'published',category:'paid_class',list_price:1000};
const info={course:id,phone:'010-0000-0000',fullName:'검수 회원',privacy:true,kakao:true,version:rules.nextConsentVersion};
const open={course_id:id,status:'recruiting'};
const closed={...open,status:'closed'};

test('only unavailable classes accept a waitlist, preserving sellable upcoming cohorts and external pages',()=>{
  assert.ok(rules.canRequestNext(paid,[closed]));
  assert.ok(rules.canRequestNext(paid,[]));
  assert.ok(rules.canRequestNext(paid,[{...open,status:'upcoming'}]));
  for(const c of [open,{...open,status:'upcoming',recruitment_end_at:'2099-06-01'}])
    assert.equal(rules.canRequestNext(paid,[closed,c]),false);
  for(const change of [{status:'draft'},{archived_at:'yesterday'},{category:'digital'},{list_price:0},{metadata:{productType:'digital'}},{metadata:{cta_url:'/custom'}}])
    assert.equal(rules.canRequestNext({...paid,...change},[closed]),false);
});

function submit(body,{offer=closed,origin='https://edu.test',course=paid,fail=false}={}) {
  const writes=[];
  const db={from(table) {
    const result={
      select(){return this},eq(){return this},is(){return this},
      maybeSingle(){return {data:course}},in(){return {data:[offer]}},
      upsert(row,opts){writes.push({table,row,opts});return {error:fail}},
    };
    return result;
  }};
  const {POST}=load('app/api/next-cohort/route.ts',{'@/lib/next-cohort':rules,'@/lib/supabase/admin':{createAdminClient:()=>db}});
  return POST(new Request('https://edu.test/api/next-cohort',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}))
    .then(response=>({response,writes}));
}

test('anonymous endpoint validates consent, origin, phone, active offer and stale version before intake',async()=>{
  for(const bad of [{privacy:false},{kakao:false},{kakao:'true'},{phone:'1001'},{phone:'+01000000000'},{fullName:' '},{course:'bad'},{version:'old'}]){
    const {response,writes}=await submit({...info,...bad});
    assert.equal(response.status,400);
    assert.equal(writes.length,0);
  }
  for(const [opt,status] of [[{offer:open},409],[{origin:'https://elsewhere.test'},403],[{course:null},409],[{course:{...paid,cta:'/start'}},409]]){
    const {response,writes}=await submit(info,opt);
    assert.equal(response.status,status);
    assert.equal(writes.length,0);
  }
  assert.equal((await submit(info,{fail:true})).response.status,503);
  const {response,writes}=await submit({...info,user_id:'spoof',marketing_consent:true});
  assert.deepEqual(await response.json(),{received:true});
  assert.deepEqual(writes,[{table:'edu_next_cohort_requests',row:{course_id:id,full_name:'검수 회원',phone:'01000000000',
    privacy_agreed:true,kakao_agreed:true,consent_version:'2026-12-18'},opts:{onConflict:'course_id,phone',ignoreDuplicates:true}}]);
});

test('database enforces per-class deduplication, mandatory opt-in and private contacts',async()=>{
  const db=new PGlite();
  try {
    const other=randomUUID();
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create table public.courses(id uuid primary key);
      insert into public.courses values ('${id}'), ('${other}');`);
    await db.exec(readFileSync('supabase/migrations/20261218111500_next_cohort_requests.sql','utf8'));
    const table='public.edu_next_cohort_requests';
    const insert=`insert into ${table}(course_id,phone,full_name,privacy_agreed,kakao_agreed,consent_version)
      values ($1,$2,$3,$4,$5,'2026-12-18') on conflict(course_id,phone) do nothing`;
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(db.query('select * from '+table),/permission denied/);
      await assert.rejects(db.query(insert,[id,'01000000000','신청',true,true]),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    for(const [privacy,kakao] of [[false,true],[true,false]]){
      await assert.rejects(db.query(insert,[id,'01000000000','거부',privacy,kakao]),/check constraint/);
    }
    for(const [course,name] of [[id,'처음'],[id,'중복'],[other,'다른 과정']]){
      await db.query(insert,[course,'01000000000',name,true,true]);
    }
    assert.deepEqual((await db.query('select full_name from '+table)).rows.map(r=>r.full_name).sort(),['처음','다른 과정'].sort());
    await assert.rejects(db.query('delete from '+table),/permission denied/);
    await assert.rejects(db.query("update "+table+" set full_name='교체'"),/permission denied/);
  } finally {await db.close()}
});

test('CSV requires members permission, filters course, handles pagination and spreadsheet formulas',async()=>{
  const all=Array.from({length:512},(_,i)=>({full_name:i?'검수':' =1+2,"x"',phone:'010'+String(i).padStart(8,'0'),created_at:'2026-12-18T00:00:00Z'}));
  let allow=false;
  const db={from(table){
    assert.equal(table,'edu_next_cohort_requests');
    return {
      select(){return this},eq(field,value){assert.deepEqual([field,value],['course_id',id]);return this},
      lte(){return this},order(){return this},
      limit(n){return {...this,count:all.length,data:all.slice(0,n)}},
      gt(key,value){assert.equal(key,'phone');return {data:all.filter(r=>r.phone>value)}},
    };
  }};
  const {GET}=load('app/api/next-cohort/export/route.ts',{
    '@/lib/next-cohort':rules,'@/lib/supabase/admin':{createAdminClient:()=>db},
    '@/lib/operator-permissions':{getOperatorUser:async scope=>allow && scope==='members'},
  });
  const request=new Request('https://edu.test/api/next-cohort/export?course='+id);
  assert.equal((await GET(request)).status,403);
  allow=true;
  const res=await GET(request);
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const lines=(await res.text()).split('\r\n');
  assert.equal(lines.length,513);
  assert.ok(lines[1].startsWith(`"' =1+2,""x""","010-0000-0000","2026-12-18 09:00"`));
});
