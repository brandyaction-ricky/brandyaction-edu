import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('4·5기 설치 안내는 두 다운로드를 포함하고, 반복 적용해도 기존 일차·공개 범위를 유지한다', async () => {
 const db=new PGlite();
 try {
  const sql=await readFile(new URL('../supabase/operations/edu_moonshot_local_office_guides.sql',import.meta.url),'utf8');
  await db.exec(`
   create table cohorts(id uuid primary key,course_id uuid,name text,curriculum_track_id uuid,archived_at timestamptz);
   create table curriculum_weeks(id uuid,course_id uuid,curriculum_track_id uuid,archived_at timestamptz,is_published boolean,week_number int);
   create table curriculum_lessons(id uuid,week_id uuid,title text,archived_at timestamptz,is_published boolean,day_number int);
   create table edu_lesson_block_heads(lesson_id uuid,revision uuid);
   create table edu_lesson_block_versions(id uuid,document jsonb);
   create table edu_cohort_week_visibility(cohort_id uuid,week_id uuid,is_published boolean);
   create table edu_cohort_lesson_visibility(cohort_id uuid,lesson_id uuid,is_published boolean);
   create table edu_curriculum_outline_notices(id uuid primary key,cohort_id uuid,lesson_id uuid,placement text,kind text,title text,body text,published boolean,independent boolean);
   insert into cohorts select md5(n)::uuid,'c73c9629-7e5e-478c-b337-8f044cfdf55f',n,case when n='6기' then '629b65f0-ab7e-4dd3-9608-5a060695333a'::uuid end,null from unnest(array['4기','5기','6기']) n;
   insert into curriculum_weeks select distinct coalesce(curriculum_track_id,md5('week')::uuid),course_id,curriculum_track_id,null::timestamptz,true,0 from cohorts;
   insert into curriculum_lessons select id,id,case when curriculum_track_id is null then '기본 수업' else '기본 AI 툴 세팅하고 나의 AI 사무실 열기' end,null,true,1 from curriculum_weeks;
   insert into edu_lesson_block_heads select id,id from curriculum_lessons;
   insert into edu_lesson_block_versions select id,'{"blocks":[{"type":"link","content":"맥 사용자 다운 링크","url":"https://www.dropbox.com/mac-test"},{"type":"link","content":"윈도우 사용자 다운 링크","url":"https://www.dropbox.com/win-test"}]}' from curriculum_lessons;
   insert into edu_cohort_week_visibility select id,md5('week')::uuid,true from cohorts;
   insert into edu_cohort_lesson_visibility select * from edu_cohort_week_visibility;
  `);
  await db.exec(sql); await db.exec(sql);
  const {rows}=await db.query('select name,body from edu_curriculum_outline_notices n join cohorts c on n.cohort_id=c.id order by name');
  assert.deepEqual(rows.map(row=>row.name),['4기','5기']);
  for(const {body} of rows){
   const links=JSON.parse(body.split('\n')[1]).content.flatMap(p=>p.content).filter(n=>n.marks);
   assert.deepEqual(links.map(n=>[n.text,n.marks[0].attrs.href]),[['Windows 설치 파일 받기','https://www.dropbox.com/win-test'],['Mac 설치 파일 받기','https://www.dropbox.com/mac-test']]);
  }
  assert.deepEqual((await db.query('select day_number from curriculum_lessons')).rows,[{day_number:1},{day_number:1}]);
  await db.exec("delete from edu_curriculum_outline_notices; update edu_lesson_block_versions set document='{}'");
  await assert.rejects(db.exec(sql));
  await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int as n from edu_curriculum_outline_notices')).rows[0].n,0);
 } finally {await db.close();}
});
