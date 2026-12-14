import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { communityFixture, read } from './helpers/question-community.mjs';
import { loadTs } from './helpers/question-ai.mjs';

test('cohort setting gates real AI admission, keeps limits and never grants student or staff access', async t => {
  const h = await communityFixture(t);
  await h.owner(`alter table cohorts add column if not exists archived_at timestamptz;
    alter table cohorts add column if not exists created_at timestamptz default now();
    alter table audit_logs alter column entity_id type text using entity_id::text;
    alter table curriculum_lessons add column description text;`);
  for (const file of ['20261003054513_admin_sent_message_delete.sql','20261030064453_edu_curriculum_ai_and_usage.sql',
    '20261103112031_edu_ai_remove_student_daily_limits.sql',
    '20261104084253_edu_mentor_reply_notifications_ai_burst.sql','20261214060000_admin_ai_cohort_settings.sql']) await h.owner(read(file));
  const other = randomUUID();
  await h.owner("insert into cohorts(id, course_id, name) values ($1,$2,'5기')",[other,h.course]);
  await h.owner("insert into edu_ai_cohort_settings(cohort_id,enabled) values ($1,true)",[other]);
  await h.owner("update profiles set role='staff' where id=$1",[h.other]);
  const list = (user=h.admin) => h.rpc('edu_admin_ai_cohorts',[user]);
  const set = (on,version,user=h.admin,cohort=h.cohort) => h.rpc('edu_admin_set_cohort_ai',[user,cohort,on,version]);
  const begin = () => h.rpc('edu_ai_begin',[h.student,randomUUID(),'student',h.enrollment,h.lesson,null,'a'.repeat(64)]);
  const before = await list();
  assert.equal(before.length,2);
  assert.equal(before.find(item=>item.id===h.cohort).enabled,false);
  assert.equal(before.find(item=>item.id===h.cohort).version,null);
  for (const actor of [h.student,h.other]) {
    await assert.rejects(list(actor),/AI_ADMIN_REQUIRED/);
    await assert.rejects(set(true,null,actor),/AI_ADMIN_REQUIRED/);
  }
  await assert.rejects(begin(),/AI_DISABLED/);
  const active = await set(true,null);
  assert.equal(active.enabled,true);
  assert.equal((await begin()).cohortId,h.cohort);
  await assert.rejects(set(false,null),/AI_SETTING_CHANGED/);
  await h.owner('update edu_ai_cohort_settings set daily_limit=123,student_daily_limit=17 where cohort_id=$1',[h.cohort]);
  const off = await set(false,active.version);
  await assert.rejects(begin(),/AI_DISABLED/);
  await assert.rejects(set(true,active.version),/AI_SETTING_CHANGED/);
  const on = await set(true,off.version);
  assert.equal(on.enabled,true);
  assert.deepEqual((await list()).find(item=>item.id===other),before.find(item=>item.id===other));
  assert.deepEqual((await h.db.query('select daily_limit,student_daily_limit from edu_ai_cohort_settings where cohort_id=$1',[h.cohort])).rows,[{daily_limit:123,student_daily_limit:17}]);
  assert.equal((await h.db.query("select * from audit_logs where action='cohort.ai_changed' and actor_user_id=$1 and entity_id=$2",[h.admin,h.cohort])).rows.length,3);
  await h.owner('update cohorts set archived_at=now() where id=$1',[h.cohort]);
  assert.equal((await list()).length,1);
  await assert.rejects(set(false,on.version),/AI_COHORT_UNAVAILABLE/);
  await h.owner("update profiles set status='inactive' where id=$1",[h.admin]);
  await assert.rejects(list(),/AI_ADMIN_REQUIRED/);
  for (const role of ['anon','authenticated']) {
    await h.db.exec('set role '+role);
    await assert.rejects(list(),/permission denied/);
    await assert.rejects(set(true,null),/permission denied/);
  }
});

test('settings API checks site, role, origin, version and boolean, ignores spoofed actor and limits',async t=>{
  const id=randomUUID(), actor=randomUUID(), calls=[];
  const env=process.env.EDU_CURRICULUM_AI_ENABLED;
  t.after(()=>{ if(env===undefined) delete process.env.EDU_CURRICULUM_AI_ENABLED; else process.env.EDU_CURRICULUM_AI_ENABLED=env; });
  process.env.EDU_CURRICULUM_AI_ENABLED='true';
  let role='staff', error=null;
  const route=loadTs('app/api/admin/ai-cohorts/route.ts',{
    '@/lib/operator-permissions':{getOperatorUser:async()=>({id:actor,role})},
    '@/lib/supabase/admin':{createAdminClient:()=>({rpc:(name,args)=>{calls.push({name,args});return {abortSignal:async()=>({data:[],error})};}})},
  });
  const patch=(body,origin='https://edu.test')=>route.PATCH(new Request('https://edu.test/api/admin/ai-cohorts',{method:'PATCH',headers:{origin},body:JSON.stringify(body)}));
  const valid={id,enabled:true,version:null};
  assert.equal((await route.GET()).status,403);
  assert.equal((await patch(valid)).status,403);
  role='admin';
  assert.equal((await patch(valid,'https://other.test')).status,403);
  for(const invalid of [{id,enabled:true},{...valid,id:'bad'},{...valid,version:'bad'},{...valid,enabled:'false'}]) assert.equal((await patch(invalid)).status,400);
  assert.equal(calls.length,0);
  assert.equal((await route.GET()).headers.get('cache-control'),'private, no-store');
  assert.equal((await patch({...valid,p_actor:id,daily_limit:5000})).status,200);
  assert.deepEqual(calls[1],{name:'edu_admin_set_cohort_ai',args:{p_actor:actor,p_cohort:id,p_enabled:true,p_version:null}});
  error={message:'AI_SETTING_CHANGED'};
  assert.equal((await patch(valid)).status,409);
  process.env.EDU_CURRICULUM_AI_ENABLED='false';
  assert.equal((await patch(valid)).status,409);
  assert.equal(calls.length,3);
});
