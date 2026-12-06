import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setup } from './helpers/interactive-curriculum-copy.mjs';

test('cohort editions pin native lessons and preserve progress while explicitly publishing selected draft revisions', async (t) => {
  const f = await setup(t);
  const migration = readFileSync(
    new URL('../supabase/migrations/20261201094000_cohort_curriculum_editions.sql', import.meta.url),
    'utf8',
  );
  await f.owner(`create schema if not exists edu_private;
    alter table cohorts add name text default '기수',add archived_at timestamptz;
    create table edu_lesson_author_versions(id uuid primary key,lesson_id uuid,payload jsonb);
    create table edu_lesson_author_heads(lesson_id uuid primary key,revision uuid);
    grant all on edu_lesson_author_versions,edu_lesson_author_heads to service_role;
    create table visible(cohort_id uuid,lesson_id uuid,primary key(cohort_id,lesson_id));
    grant all on visible to service_role;
    create function edu_private.edu_cohort_lesson_visible(uuid,uuid) returns boolean stable language sql as
    $$ select exists(select 1 from public.visible where cohort_id=$1 and lesson_id=$2) $$;
    grant usage on schema edu_private to service_role;`);
  const cohortVisibility = readFileSync(
    new URL('../supabase/migrations/20261001180000_cohort_curriculum_visibility.sql', import.meta.url),
    'utf8',
  );
  const progression = cohortVisibility.match(
    /create or replace function public\.edu_read_lesson_progression[\s\S]+?\$\$;/i,
  )[0];
  await f.owner(
    'create function public.edu_is_graduate_enrollment(uuid) returns boolean language sql as $$ select false $$;',
  );
  await f.owner(progression);
  await f.owner(migration);
  const fourth = f.cohort,
    fifth = randomUUID(),
    a = f.lessonId,
    revision = randomUUID(),
    ref = randomUUID();
  await f.db.query('insert into cohorts(id,course_id) values ($1,$2)', [fifth, f.course]);
  await f.db.query('insert into visible values ($1,$3),($2,$3)', [fourth, fifth, a]);
  await f.db.query('insert into edu_lesson_author_versions values ($1,$2,$3)', [
    revision,
    a,
    { form: { basic: { title: '바뀐 실습' } } },
  ]);
  await f.db.query('insert into edu_lesson_author_heads values ($1,$2)', [a, revision]);
  const publish = (id, notes, parent = null, actor = f.admin, audience = [fourth, fifth]) =>
    f.rpc('edu_publish_curriculum_edition', [
      actor,
      id,
      fifth,
      '참고판',
      audience,
      JSON.stringify(notes),
      false,
      parent,
    ]);
  const note = {
    lesson: a,
    summary: '질문 출처 구분',
    keep: '질문 목록',
    steps: '실제·예상으로 표시',
    authorRevision: revision,
  };
  await assert.rejects(() => publish(randomUUID(), [note], null, f.student), /FORBIDDEN/);
  await assert.rejects(
    () => publish(randomUUID(), [{ ...note, authorRevision: randomUUID() }]),
    /EDITION_CONFLICT/,
  );
  assert.equal((await f.db.query('select count(*)::int n from edu_curriculum_editions')).rows[0].n, 0);
  await f.draft();
  await publish(ref, [note]);
  await publish(ref, [note]);
  // Apply the upgrade after creating real legacy snapshots.
  await f.owner(readFileSync(new URL('../supabase/migrations/20261202043250_curriculum_edition_notice.sql', import.meta.url),'utf8'));
  await publish(ref,[note]);
  const editions = (await f.db.query('select baseline,title from edu_curriculum_editions')).rows;
  assert.equal(editions.filter((e) => e.baseline).length, 2);
  assert.equal(editions.filter((e) => !e.baseline).length, 1);
  const entries = (
    await f.db.query(
      'select e.baseline,l.* from edu_curriculum_edition_lessons l join edu_curriculum_editions e on e.id=l.edition_id',
    )
  ).rows;
  assert(
    entries.filter((e) => e.baseline).every((e) => e.author_revision === null && e.revision === f.revision),
  );
  assert.equal(entries.find((e) => !e.baseline).author_revision, revision);
  assert.equal(
    (await f.db.query('select revision from edu_lesson_block_heads where lesson_id=$1', [a])).rows[0]
      .revision,
    f.revision,
  );
  await f.draft(); // the same native enrollment and revision remain writable.
  await f.submit();
  const submission = (
    await f.db.query(
      'select lesson_id, enrollment_id, revision, values from edu_lesson_block_submissions where enrollment_id=$1',
      [f.enrollment],
    )
  ).rows;
  assert.equal(submission.length, 1);
  assert.equal(submission[0].lesson_id, a);
  assert.equal(submission[0].revision, f.revision);
  assert.equal(submission[0].values.blocks.q, '나의 답변');
  await assert.rejects(
    () => f.db.query("update curriculum_lessons set title='전체 변경' where id=$1", [a]),
    /EDITION_BASELINE_PINNED/,
  );
  await assert.rejects(() => publish(ref, [{ ...note, steps: '다른 요청' }]), /EDITION_CONFLICT/);
  const next = randomUUID();
  const guide = { ...note };
  delete guide.authorRevision;
  const announced = (title, body) => f.rpc('edu_publish_curriculum_edition_with_notice',
    [f.admin,next,fifth,'새 참고판',[fourth,fifth],JSON.stringify([{ ...guide, steps: '수정한 적용 순서' }]),false,ref,title,body]);
  await assert.rejects(() => announced('제목',''), /EDITION_INVALID/);
  await f.owner(readFileSync(new URL('../supabase/migrations/20261206013746_curriculum_outline_notices.sql',import.meta.url),'utf8'));
  const noticeId=randomUUID();
  const addNotice=(cohort,lesson,kind,published)=>f.db.query(
    'insert into edu_curriculum_outline_notices(id,cohort_id,lesson_id,kind,title,body,published) values($1,$2,$3,$4,$5,$6,$7)',
    [kind==='required' && cohort===fifth ? noticeId : randomUUID(),cohort,lesson,kind,'준비물','줄 하나\n줄 둘',published]);
  const progressionBefore = await f.rpc('edu_read_lesson_progression',[f.student,f.enrollment]);
  await addNotice(fifth,a,'required',true);
  await f.db.query("update edu_curriculum_outline_notices set placement='before' where id=$1",[noticeId]);
  await addNotice(fifth,a,'notice',false);
  await addNotice(fourth,a,'notice',true);
  assert.deepEqual(await f.rpc('edu_read_lesson_progression',[f.student,f.enrollment]),progressionBefore);
  const liveRead=()=>f.db.query('select * from edu_read_outline_notices($1,$2)',[f.student,f.enrollment]);
  assert.equal((await liveRead()).rows.length,1);
  assert.notEqual((await liveRead()).rows[0].id,noticeId);
  assert.deepEqual((await f.db.query('select outline_notices from edu_curriculum_edition_lessons where edition_id=$1',[ref])).rows[0].outline_notices,[]);
  await announced('제목','첫 문단\n둘째 문단');
  await announced('제목','첫 문단\n둘째 문단');
  await assert.rejects(() => announced('다른 제목','첫 문단\n둘째 문단'), /EDITION_CONFLICT/);
  assert.deepEqual((await f.db.query('select notice_title,notice_body from edu_curriculum_editions where id=$1',[next])).rows[0],
    {notice_title:'제목',notice_body:'첫 문단\n둘째 문단'});
  assert.equal(
    (
      await f.db.query('select author_revision from edu_curriculum_edition_lessons where edition_id=$1', [
        next,
      ])
    ).rows[0].author_revision,
    revision,
  );
  await assert.rejects(
    () => publish(randomUUID(), [{ ...note, lesson: randomUUID() }]),
    /EDITION_(CONFLICT|NOT_PUBLIC)/,
  );
  await f.db.query("update edu_curriculum_outline_notices set published=false,placement='after',body=$2 where id=$1",[noticeId,'편집됨']);
  const frozen=await f.db.query('select outline_notices from edu_read_curriculum_edition_outline_with_notices($1,$2,$3,$4)',[f.student,f.enrollment,next,a]);
  assert.deepEqual(frozen.rows[0].outline_notices,[{id:noticeId,placement:'before',kind:'required',title:'준비물',body:'줄 하나\n줄 둘'}]);
  await assert.rejects(()=>f.db.query('select * from edu_read_curriculum_edition_outline_with_notices($1,$2,$3,null)',[f.other,f.enrollment,next]),/FORBIDDEN/);
  const read = (actor, edition, lesson = null) =>
    f.db.query('select * from edu_read_curriculum_edition_outline($1,$2,$3,$4)', [
      actor,
      f.enrollment,
      edition,
      lesson,
    ]);
  assert.deepEqual(
    (await read(f.student, ref)).rows.map((l) => l.lesson_id),
    [a],
  );
  await assert.rejects(() => read(f.other, ref), /EDITION_FORBIDDEN/);
  await assert.rejects(() => read(f.student, randomUUID()), /EDITION_FORBIDDEN/);
  const newId = randomUUID(),
    unlisted = randomUUID(),
    withNew = randomUUID();
  for (const item of [newId, unlisted]) {
    await f.db.query(
      "insert into curriculum_lessons(id,week_id,title,day_number,is_published) values ($1,$2,'새 수업',4,true)",
      [item, f.week],
    );
    await f.db.query('insert into visible values ($1,$2)', [fifth, item]);
  }
  const currentNotice=(await liveRead()).rows[0];
  const locationBefore=(await f.db.query('select id,day_number from curriculum_lessons order by id')).rows;
  await f.db.query('update edu_curriculum_outline_notices set lesson_id=$2 where id=$1',[currentNotice.id,newId]);
  assert.equal((await liveRead()).rows.length,0); // The new anchor is hidden for this cohort.
  await f.db.query('update edu_curriculum_outline_notices set lesson_id=$2 where id=$1',[currentNotice.id,a]);
  assert.deepEqual((await liveRead()).rows,[currentNotice]);
  assert.deepEqual((await f.db.query('select id,day_number from curriculum_lessons order by id')).rows,locationBefore);
  assert.deepEqual(await f.rpc('edu_read_lesson_progression',[f.student,f.enrollment]),progressionBefore);
  await publish(withNew, [{ ...guide, lesson: newId }], next);
  assert.equal((await read(f.student, withNew, newId)).rows.length, 1);
  assert.equal((await read(f.student, withNew, unlisted)).rows.length, 0);
  await f.owner(`create table edu_questions(id uuid primary key default gen_random_uuid(),user_id uuid,course_id uuid,
    enrollment_id uuid,lesson_id uuid,learning_context text,title text,content text,category text,
    visibility text,sharing_requested boolean,created_at timestamptz default now());
    grant select,insert on edu_questions to service_role;`);
  await f.owner(readFileSync(new URL('../supabase/migrations/20261202044805_edition_lesson_question.sql',import.meta.url),'utf8'));
  const request = randomUUID();
  const ask = (actor, lesson, text = '연습 질문') => f.rpc('edu_create_edition_question',
    [actor,request,f.enrollment,withNew,lesson,text]);
  await assert.rejects(() => ask(f.other,newId), /EDITION_FORBIDDEN/);
  await assert.rejects(() => ask(f.student,unlisted), /EDITION_FORBIDDEN/);
  const saved = await ask(f.student,newId);
  assert.deepEqual(await ask(f.student,newId), saved);
  await assert.rejects(() => ask(f.student,newId,'다른 내용'), /QUESTION_REQUEST_REUSED/);
  const {rows:[question]} = await f.db.query('select * from edu_questions where id=$1',[saved.id]);
  assert.equal(question.edition_id,withNew);
  assert.equal(question.lesson_id,newId);
  assert.equal(question.visibility,'private');
  assert.ok(question.learning_context.includes('새 수업'));
  await f.db.query('delete from public.visible where cohort_id=$1 and lesson_id=$2', [fourth, a]);
  assert.equal((await read(f.student, withNew, a)).rows.length, 0);
  assert.equal((await liveRead()).rows.length,0);
  await f.db.query('update enrollments set revoked_at=now() where id=$1', [f.enrollment]);
  await assert.rejects(() => read(f.student, ref), /EDITION_FORBIDDEN/);
  await f.db.exec('reset role; set role authenticated;');
  await assert.rejects(() => f.db.query('select * from edu_curriculum_outline_notices'), /permission denied/);
  await assert.rejects(() => f.db.query('select * from edu_read_outline_notices($1,$2)',[f.student,f.enrollment]), /permission denied/);
  await assert.rejects(() => f.db.query('select * from edu_curriculum_edition_lessons'), /permission denied/);
});
