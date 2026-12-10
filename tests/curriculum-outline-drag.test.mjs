import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('a mixed outline commits together, preserves progress and archived slots, and rejects stale or cross-track drops',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema edu_private;
      create table courses(id uuid primary key,archived_at timestamptz);
      create table cohorts(id uuid primary key,course_id uuid,curriculum_track_id uuid,archived_at timestamptz);
      create table curriculum_weeks(id uuid primary key,course_id uuid,curriculum_track_id uuid,archived_at timestamptz);
      create table curriculum_lessons(id uuid primary key,week_id uuid,day_number int,display_order int,updated_at timestamptz,archived_at timestamptz,
        constraint curriculum_lessons_week_id_day_number_key unique(week_id,day_number) deferrable initially immediate);
      create table edu_curriculum_outline_notices(id uuid primary key,cohort_id uuid,lesson_id uuid,placement text,kind text constraint edu_curriculum_outline_notices_kind_check check(kind in ('notice','required')),title text,body text constraint edu_curriculum_outline_notices_body_check check(length(body)<=6000),published boolean,version int default 1,created_at timestamptz default now());
      create table enrollments(id uuid,user_id uuid,cohort_id uuid,course_id uuid,status text default 'active',revoked_at timestamptz,access_starts_at timestamptz,access_ends_at timestamptz);
      create table profiles(id uuid,status text);
      create function edu_private.edu_cohort_lesson_visible(uuid,uuid) returns boolean language sql as $$select true$$;
      create function edu_private.edu_cohort_week_visible(uuid,uuid) returns boolean language sql as $$select true$$;
      create table edu_lesson_author_heads(lesson_id uuid primary key,revision uuid,published_revision uuid,published_stamp text);
      create table edu_lesson_author_versions(id uuid primary key,lesson_id uuid,payload jsonb,base_stamp text,created_by uuid);
      create function edu_lesson_author_snapshot(uuid,uuid) returns jsonb language sql as $$select jsonb_build_object('stamp',week_id::text||day_number) from public.curriculum_lessons where id=$2$$;
      create table progress(lesson_id uuid references curriculum_lessons,completed boolean);
      create table audit_logs(actor_user_id uuid,action text,entity_type text,entity_id text,before_data jsonb,after_data jsonb);
      create function mission_operator_allowed(uuid,text) returns boolean language sql as $$select $1 is not null and $2='products'$$;
      create function edu_read_lesson_progression(uuid,uuid) returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('lessonId',id,'isUnlocked',true)) from public.curriculum_lessons where archived_at is null$$;
    `);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261207095500_curriculum_outline_drag.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../supabase/migrations/20261209030100_outline_weekend_appendix.sql',import.meta.url),'utf8'));
    await db.exec(`create table edu_curriculum_edition_lessons(edition_id uuid,lesson_id uuid,outline_notices jsonb);
      create function edu_read_curriculum_edition_outline(uuid,uuid,uuid,uuid)
      returns table(lesson_id uuid,title text,week_number int,day_number int,summary text,keep_work text,apply_steps text,course_id uuid)
      language sql as $$select l.lesson_id,'수업'::text,1,1,null::text,null::text,null::text,null::uuid
        from public.edu_curriculum_edition_lessons l where l.edition_id=$3 and l.lesson_id=$4$$;`);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261209101500_delete_outline_notice.sql',import.meta.url),'utf8'));
    await db.exec('create trigger notice_location before insert or update on edu_curriculum_outline_notices for each row execute function edu_private.edu_validate_outline_notice()');
    const [course,cohort,other,w,v,foreign,a,b,c,arch,n1,n2,n3,actor,enroll]=Array.from({length:15},()=>randomUUID());
    const q=(sql,args)=>db.query(sql,args);
    await q('insert into courses(id) values($1)',[course]);
    await q('insert into cohorts(id,course_id) values($1,$3),($2,$3)',[cohort,other,course]);
    await q('insert into curriculum_weeks(id,course_id,curriculum_track_id) values($1,$4,null),($2,$4,null),($3,$4,$3)',[w,v,foreign,course]);
    await q('insert into curriculum_lessons(id,week_id,day_number,display_order,archived_at) values($1,$5,1,1,null),($2,$5,2,2,null),($3,$6,1,1,null),($4,$6,2,2,now())',[a,b,c,arch,w,v]);
    await q("insert into edu_curriculum_outline_notices(id,cohort_id,lesson_id,placement,title,body,kind,published) values($1,$4,$6,'before','첫째','원본','required',true),($2,$4,$6,'after','둘째','본문','required',true),($3,$5,$6,'after','다른 기수','본문','required',true)",[n1,n2,n3,cohort,other,a]);
    await q('insert into enrollments(id,user_id,cohort_id,course_id) values($1,$2,$3,$4)',[enroll,actor,cohort,course]);
    await q("insert into profiles values($1,'active')",[actor]);
    await q('insert into progress values($1,true)',[a]);
    const draftId=randomUUID();
    const payload={form:{basic:{week_id:w,day_number:'1',title:'집필 중인 글'},bodyText:'아직 공개하지 않은 본문'}};
    await q('insert into edu_lesson_author_versions values($1,$2,$3,$4,$5)',[draftId,a,JSON.stringify(payload),w+'1',actor]);
    await q('insert into edu_lesson_author_heads values($1,$2,null,null)',[a,draftId]);
    const move=(before,after,user=actor)=>q('select edu_move_curriculum_outline($1,$2,$3,$4,$5)',[user,course,cohort,JSON.stringify(before),JSON.stringify(after)]);
    await q('update edu_curriculum_outline_notices set independent=true where cohort_id=$1',[cohort]);
    const orig={[w]:[n1,a,n2,b]}, reversed={[w]:[n2,n1,a,b]};
    await move(orig,reversed);
    const visible=()=>q('select id,lesson_id,placement,body from edu_read_outline_notices($1,$2)',[actor,enroll]);
    assert.deepEqual((await visible()).rows.map(x=>x.id),[n2,n1]);
    assert.ok((await visible()).rows.every(x=>x.placement==='before' && x.lesson_id===a));
    assert.deepEqual((await q('select day_number from curriculum_lessons where id=$1',[a])).rows,[{day_number:1}]);
    await assert.rejects(move(orig,reversed),/LAYOUT_CHANGED/);
    await assert.rejects(move(reversed,orig,null),/LAYOUT_FORBIDDEN/);
    await assert.rejects(move({...reversed,[foreign]:[]},{[w]:[n2,n1,a],[foreign]:[b]}),/LAYOUT_CHANGED/);
    await assert.rejects(move(reversed,{[w]:[n2,a,b]}),/LAYOUT_INVALID/);
    await move({...reversed,[v]:[c]},{[w]:[n2,n1,b],[v]:[c,a]});
    assert.deepEqual((await q('select week_id,day_number from curriculum_lessons where id=$1',[a])).rows,[{week_id:v,day_number:3}]);
    assert.deepEqual((await q('select * from progress')).rows,[{lesson_id:a,completed:true}]);
    assert.deepEqual((await q('select lesson_id from edu_curriculum_outline_notices where id=$1',[n3])).rows,[{lesson_id:a}]);
    const head=(await q('select v.* from edu_lesson_author_versions v join edu_lesson_author_heads h on h.revision=v.id where h.lesson_id=$1',[a])).rows[0];
    assert.deepEqual(head.payload,{form:{basic:{week_id:v,day_number:'3',title:'집필 중인 글'},bodyText:payload.form.bodyText}});
    assert.equal(head.base_stamp,v+'3');
    const noticeId=randomUUID();
    const publish=(key,revision)=>q("insert into edu_curriculum_outline_notices(id,lesson_id,cohort_id,source_lesson_id,source_revision,placement,kind,title,body,published) values($1,$2,$3,$4,$5,'before','required','안내',$6,true)",[key,c,cohort,a,revision,'edu-lesson:v1\n'+'x'.repeat(14000)]);
    await assert.rejects(publish(noticeId,draftId),/NOTICE_SOURCE_CHANGED/);
    await publish(noticeId,head.id);
    await assert.rejects(publish(randomUUID(),head.id),/unique constraint/);
    await q('delete from edu_curriculum_outline_notices where id=$1',[noticeId]);
    assert.deepEqual((await q('select payload from edu_lesson_author_versions where id=$1',[draftId])).rows[0].payload,payload);
    assert.equal((await visible()).rows.find(x=>x.id===n1).body,'원본');
    await move({[w]:[n2,n1,b],[v]:[c,a]},{[w]:[n2,n1],[v]:[c,a,b]});
    const readWeek=()=>q('select id,week_id from edu_read_curriculum_notices($1,$2) where lesson_id is null',[actor,enroll]);
    assert.deepEqual((await readWeek()).rows,[{id:n2,week_id:w},{id:n1,week_id:w}]);
    const standalone=randomUUID();
    const learningState = async () => ({
      days:(await q('select week_id,id,day_number from curriculum_lessons where archived_at is null order by week_id,day_number')).rows,
      completed:(await q('select * from progress order by lesson_id')).rows,
      gates:(await q('select edu_read_lesson_progression($1,$2) gates',[actor,enroll])).rows,
    });
    const withoutPages = await learningState();
    const appendix = randomUUID();
    await q("insert into edu_curriculum_outline_notices(id,cohort_id,week_id,kind,title,body,published,placement,independent) values($1,$2,$3,'appendix','주말 읽을거리','부록 본문',true,'before',true)",[appendix,cohort,w]);
    await q("insert into edu_curriculum_outline_notices(id,cohort_id,week_id,kind,title,body,published,placement,independent) values($1,$2,$3,'required','주차 준비','독립 본문',true,'before',true)",[standalone,cohort,w]);
    assert.ok((await readWeek()).rows.some(n=>n.id===standalone));
    const shown = (await q('select id,kind from edu_read_curriculum_notices($1,$2)',[actor,enroll])).rows;
    assert.ok(shown.some(n=>n.id===appendix && n.kind==='appendix'));
    assert.ok(shown.some(n=>n.id===standalone && n.kind==='required'));
    assert.deepEqual(await learningState(),withoutPages);
    const visibleFor=(user)=>q('select id from edu_read_curriculum_notices($1,$2)',[user,enroll]);
    assert.equal((await visibleFor(randomUUID())).rows.length,0);
    await db.exec("create or replace function edu_private.edu_cohort_week_visible(uuid,uuid) returns boolean language sql as $$select false$$");
    assert.equal((await readWeek()).rows.length,0);
    await db.exec("create or replace function edu_private.edu_cohort_week_visible(uuid,uuid) returns boolean language sql as $$select true$$");
    const edition=randomUUID();
    const snapshot=[{id:n1},{id:appendix},{id:n2}];
    await q('insert into edu_curriculum_edition_lessons values($1,$2,$3)',[edition,a,JSON.stringify(snapshot)]);
    const remove=(id,version=1,group=cohort,user=actor)=>q('select edu_delete_outline_notice($1,$2,$3,$4) as removed',[user,group,id,version]).then(r=>r.rows[0].removed);
    assert.equal(await remove(appendix,2),false);
    assert.equal(await remove(appendix,1,other),false);
    await assert.rejects(remove(appendix,1,cohort,null),/insufficient_privilege|insufficient privilege/i);
    assert.ok((await visibleFor(actor)).rows.some(row=>row.id===appendix));
    assert.equal(await remove(appendix),true);
    assert.equal(await remove(appendix),false);
    const privatePage=(await q('update edu_curriculum_outline_notices set published=false where id=$1 returning version',[standalone])).rows[0];
    assert.equal(await remove(standalone,privatePage.version),true);
    assert.deepEqual((await readWeek()).rows,[{id:n2,week_id:w},{id:n1,week_id:w}]);
    assert.equal((await q('select count(*)::int as n from edu_curriculum_outline_notices where id in ($1,$2)',[appendix,standalone])).rows[0].n,0);
    assert.equal((await q("select original->>'title' title from edu_private.deleted_outline_notices where id=$1",[appendix])).rows[0].title,'주말 읽을거리');
    assert.deepEqual((await q('select outline_notices from edu_read_curriculum_edition_outline_with_notices($1,$2,$3,$4)',[actor,enroll,edition,a])).rows[0].outline_notices,[{id:n1},{id:n2}]);
    assert.deepEqual((await q('select outline_notices from edu_curriculum_edition_lessons where edition_id=$1',[edition])).rows[0].outline_notices,snapshot);
    const otherEnrollment=randomUUID();
    await q('insert into enrollments(id,user_id,cohort_id,course_id) values($1,$2,$3,$4)',[otherEnrollment,actor,other,course]);
    assert.deepEqual((await q('select outline_notices from edu_read_curriculum_edition_outline_with_notices($1,$2,$3,$4)',[actor,otherEnrollment,edition,a])).rows[0].outline_notices,snapshot);
    await assert.rejects(q("insert into edu_curriculum_outline_notices(id,cohort_id,week_id,kind,title,body,published,placement,independent) values($1,$2,$3,'appendix','이전 재시도','본문',true,'before',true)",[appendix,cohort,w]),/NOTICE_ALREADY_DELETED/);
    assert.deepEqual(await learningState(),withoutPages);
    assert.equal((await q("select has_function_privilege('authenticated','edu_delete_outline_notice(uuid,uuid,uuid,integer)','execute') allowed")).rows[0].allowed,false);
    // Exercise draft and publication against the same student reader and progress records.
    await db.exec('alter table profiles add primary key(id), add column full_name text');
    await q('update profiles set full_name=$2 where id=$1',[actor,'검수 편집자']);
    const migration = name => readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
    await db.exec(migration('20261210081000_outline_notice_block_document.sql'));
    const original = (await q('select version,title,body,published from edu_curriculum_outline_notices where id=$1',[n1])).rows[0];
    await db.exec(migration('20261210101000_outline_notice_author_history.sql'));
    assert.deepEqual((await q('select version,title,body,published from edu_curriculum_outline_notices where id=$1',[n1])).rows[0],original);
    const authorDoc = {title:'편집 중인 제목',body:'작성자 원고',kind:'required',week_id:w,placement:'before',independent:true};
    const write = async (id,version,action,request=randomUUID(),note='',user=actor) =>
      (await q('select edu_save_outline_notice_version($1,$2,$3,$4,$5,$6,$7,$8,$9) saved',
        [user,cohort,id,version,request,action,note,JSON.stringify(authorDoc),JSON.stringify({body:'학생용 본문'})])).rows[0].saved;
    const request = randomUUID();
    const firstSave = await write(n1,original.version,'autosave',request);
    assert.deepEqual(await write(n1,original.version,'autosave',request),firstSave);
    await assert.rejects(write(n1,original.version,'manual'),/NOTICE_CHANGED/);
    const manual = await write(n1,firstSave.version,'manual',randomUUID(),'교정 완료');
    const student = async ()=>(await q('select title,body from edu_read_curriculum_notices($1,$2) where id=$3',[actor,enroll,n1])).rows[0];
    assert.deepEqual(await student(),{title:original.title,body:original.body});
    assert.deepEqual((await q('select source from edu_outline_notice_versions where notice_id=$1 order by version_number',[n1])).rows.map(r=>r.source),['baseline','autosave','manual']);
    assert.deepEqual((await q("select editor,note from edu_outline_notice_versions where notice_id=$1 and source='manual'",[n1])).rows,[{editor:'검수 편집자',note:'교정 완료'}]);
    await write(n1,manual.version,'publish');
    assert.deepEqual(await student(),{title:authorDoc.title,body:'학생용 본문'});
    const newId=randomUUID();
    await write(newId,0,'autosave');
    assert.equal((await visibleFor(actor)).rows.some(r=>r.id===newId),false);
    await assert.rejects(write(newId,1,'publish',randomUUID(),'',null),/insufficient_privilege|insufficient privilege/i);
    assert.equal(await remove(newId),true);
    assert.equal((await q("select original->'latest_edit'->>'body' body from edu_private.deleted_outline_notices where id=$1",[newId])).rows[0].body,authorDoc.body);
    assert.deepEqual(await learningState(),withoutPages);
    assert.equal((await q("select has_table_privilege('authenticated','edu_outline_notice_versions','select') allowed")).rows[0].allowed,false);
    await q("update enrollments set revoked_at=now() where id=$1",[enroll]);
    assert.equal((await readWeek()).rows.length,0);
  } finally {await db.close();}
});
