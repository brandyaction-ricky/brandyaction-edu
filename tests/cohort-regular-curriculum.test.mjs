import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setup } from './helpers/interactive-curriculum-copy.mjs';
import { answers } from './helpers/lesson-block-review.mjs';

const migration = (name) =>
  readFileSync(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
test('one product, independent regular lessons and progress, per-cohort scheduled reference access', async (t) => {
  const f = await setup(t);
  const visibility = migration('20261001180000_cohort_curriculum_visibility');
  await f.owner(`create schema if not exists edu_private; grant usage on schema edu_private to service_role;
    alter table cohorts add name text default '기수', add archived_at timestamptz;
    create unique index curriculum_weeks_active_course_week_number_key on curriculum_weeks(course_id,week_number) where archived_at is null;
    alter table curriculum_weeks alter id set default gen_random_uuid();
    create table edu_lesson_author_versions(id uuid primary key,lesson_id uuid,payload jsonb);
    create table edu_lesson_author_heads(lesson_id uuid primary key,revision uuid);
    grant all on edu_lesson_author_versions,edu_lesson_author_heads to service_role;
    create function public.edu_is_graduate_enrollment(uuid) returns boolean language sql as $$ select false $$;`);
  await f.owner(migration('20260928181955_lesson_curriculum_import_batches'));
  await f.owner(
    visibility
      .slice(
        visibility.indexOf('create table'),
        visibility.indexOf('create function edu_private.edu_member_week_visible'),
      )
      .split('create function edu_private.edu_member_lesson_visible')[0],
  );
  await f.owner(
    visibility.match(/create or replace function public\.edu_read_lesson_progression[\s\S]+?\$\$;/i)[0],
  );
  await f.owner(
    visibility.match(/create or replace function public\.edu_assert_block_access[\s\S]+?\$\$;/i)[0],
  );
  await f.owner(migration('20261112123400_preserve_open_lessons'));
  for (const name of [
    '20261201094000_cohort_curriculum_editions',
    '20261202043250_curriculum_edition_notice',
    '20261206013746_curriculum_outline_notices',
    '20261207010000_cohort_reference_schedule',
    '20261207011000_regular_curriculum_tracks',
  ]) {
    await f.db.exec('reset role');
    try {
      await f.db.exec(migration(name));
    } catch (error) {
      await f.db.exec('rollback');
      throw error;
    } finally {
      await f.db.exec('set role service_role');
    }
  }
  const sixth = id(),
    fifth = id(),
    track = id(),
    reference = id(),
    edition = id();
  const execute = (sql, args) => f.db.query(sql, args);
  await execute('insert into cohorts(id,course_id) values ($1,$3),($2,$3)', [sixth, fifth, f.course]);
  await execute(
    'insert into edu_cohort_week_visibility(cohort_id,week_id,is_published) values ($1,$2,true)',
    [fifth, f.week],
  );
  await execute(
    'insert into edu_cohort_lesson_visibility(cohort_id,lesson_id,is_published) values ($1,$2,true)',
    [fifth, f.lessonId],
  );
  const midway = id();
  await execute(
    "insert into curriculum_lessons(id,week_id,title,day_number,is_published) values($1,$2,'기존 이어보기 수업',2,true)",
    [midway, f.week],
  );
  await execute(
    'insert into edu_cohort_lesson_visibility(cohort_id,lesson_id,is_published) values ($1,$2,true),($3,$2,true)',
    [f.cohort, midway, fifth],
  );
  await execute("insert into lesson_contents(lesson_id,body_text) values ($1,'기존 본문')", [midway]);
  const mission = id();
  await execute(
    "insert into curriculum_missions(id,lesson_id,title,instructions,submission_type,is_published) values ($1,$2,'실습','실습 안내','quiz',true)",
    [mission, f.lessonId],
  );
  await execute(
    'insert into mission_quizzes(mission_id,revision,questions,pass_percent) values($1,$2,$3,100)',
    [
      mission,
      id(),
      JSON.stringify([{ id: 'q', prompt: '문항', options: ['가', '나'], correctIndex: 0 }]),
    ],
  );
  const native = () => f.rpc('edu_read_lesson_progression', [f.student, f.enrollment]);
  await f.draft();
  const originalSubmission = await f.submit();
  await f.rpc('edu_decide_lesson_blocks', [
    f.admin,
    originalSubmission.id,
    originalSubmission.stateId,
    id(),
    'approved',
    '',
  ]);
  const originalProgress = await native();
  const nextOpen = async () => {
    const progress = await execute(
      'select lesson_id from lesson_progress where enrollment_id=$1 and completed_at is not null',
      [f.enrollment],
    );
    const done = new Set(progress.rows.map((p) => p.lesson_id));
    return (await native()).filter((g) => g.isUnlocked && !done.has(g.lessonId)).map((g) => g.lessonId);
  };
  assert.deepEqual(await nextOpen(), [midway]);
  const note = {
    lesson: f.lessonId,
    summary: '새 실습',
    keep: '기존 답변',
    steps: '새 실습만 따라하세요',
  };
  const version = id();
  const document = { ...(await f.docs())[0].document };
  document.blocks[0] = {
    ...document.blocks[0],
    question: { ...document.blocks[0].question, label: '새 정규판 질문' },
  };
  await execute('insert into edu_lesson_author_versions values ($1,$2,$3)', [
    version,
    f.lessonId,
    { form: { basic: { title: '신규 수업' }, format: 'text' }, blocks: { active: true, document } },
  ]);
  await execute('insert into edu_lesson_author_heads values ($1,$2)', [f.lessonId, version]);
  await f.rpc('edu_publish_curriculum_edition_with_notice', [
    f.admin,
    edition,
    f.cohort,
    '검수한 원고',
    [f.cohort],
    JSON.stringify([{ ...note, authorRevision: version }]),
    false,
    null,
    '',
    '',
  ]);
  const copy = () =>
    f.rpc('edu_copy_curriculum_track', [f.admin, f.course, track, '6기 정규', null, edition]);
  assert.equal(await copy(), track);
  assert.equal(await copy(), track);
  const lessons = (
    await execute(
      'select l.id,l.title,v.document from curriculum_lessons l join curriculum_weeks w on w.id=l.week_id join edu_lesson_block_heads h on h.lesson_id=l.id join edu_lesson_block_versions v on v.id=h.revision where w.curriculum_track_id=$1',
      [track],
    )
  ).rows;
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].title, '신규 수업');
  assert.deepEqual(lessons[0].document, document);
  const lesson = lessons[0].id;
  const copiedQuiz = await execute(
    'select m.id,m.is_published,q.questions from curriculum_missions m join mission_quizzes q on q.mission_id=m.id where m.lesson_id=$1',
    [lesson],
  );
  assert.notEqual(copiedQuiz.rows[0].id, mission);
  assert.equal(copiedQuiz.rows[0].is_published, true);
  assert.equal(copiedQuiz.rows[0].questions[0].prompt, '문항');
  assert.notEqual(lesson, f.lessonId);
  const assign = (cohort) => f.rpc('edu_assign_curriculum_track', [f.admin, cohort, null, track]);
  await assert.rejects(() => assign(f.cohort), /TRACK_IN_USE/);
  await assign(sixth);
  await assign(sixth);
  await assert.rejects(
    () =>
      execute(
        'insert into edu_cohort_lesson_visibility(cohort_id,lesson_id,is_published) values ($1,$2,true)',
        [f.cohort, lesson],
      ),
    /TRACK_MISMATCH/,
  );
  const enrollment = id(),
    enrollment5 = id();
  const enroll = (eid, c) =>
    execute(
      "insert into enrollments(id,user_id,course_id,status,cohort_id,access_starts_at) values($1,$2,$3,'active',$4,now()-interval '1 day')",
      [eid, f.other, f.course, c],
    );
  await enroll(enrollment, sixth);
  await enroll(enrollment5, fifth);
  const newOutline = await f.rpc('edu_read_lesson_progression', [f.other, enrollment]);
  assert.equal(newOutline.length, 2);
  assert.ok(newOutline.some((l) => l.lessonId === lesson && l.isUnlocked));
  assert.ok(!newOutline.some((l) => l.lessonId === midway));
  const head = (
    await execute('select revision from edu_lesson_block_heads where lesson_id=$1', [lesson])
  ).rows[0].revision;
  const write = id();
  await f.rpc('edu_save_block_draft', [f.other, lesson, enrollment, head, null, write, answers]);
  await f.rpc('edu_submit_lesson_blocks', [f.other, lesson, enrollment, head, write, id(), answers]);
  assert.deepEqual(await native(), originalProgress);
  assert.deepEqual(await nextOpen(), [midway]);
  const times = { [fifth]: '2099-01-05T00:00:00.000Z' };
  const publish = (schedule) =>
    f.rpc('edu_publish_scheduled_curriculum_edition', [
      f.admin,
      reference,
      sixth,
      '새 참고판',
      [f.cohort, fifth],
      JSON.stringify([{ ...note, lesson }]),
      false,
      null,
      '',
      '',
      JSON.stringify(schedule),
    ]);
  await publish(times);
  await publish(times);
  await assert.rejects(() => publish({}), /EDITION_CONFLICT/);
  const read = (actor, enrollmentId) =>
    execute('select * from edu_read_curriculum_edition_outline_with_notices($1,$2,$3,$4)', [
      actor,
      enrollmentId,
      reference,
      lesson,
    ]);
  assert.equal((await read(f.student, f.enrollment)).rows[0].title, '신규 수업');
  await assert.rejects(() => read(f.other, enrollment5), /EDITION_FORBIDDEN/);
  const listed = () =>
    execute('select id from edu_list_open_curriculum_editions($1,$2)', [f.other, enrollment5]);
  assert.ok(!(await listed()).rows.some((e) => e.id === reference));
  const opens = (expected, when) =>
    f.rpc('edu_set_reference_opening', [f.admin, reference, fifth, true, expected, when]);
  await assert.rejects(() => opens(null, '2020-01-01T00:00:00Z'), /EDITION_CONFLICT/);
  await opens(times[fifth], '2020-01-01T00:00:00Z');
  await opens(times[fifth], '2020-01-01T00:00:00Z');
  await publish(times); // Retrying the original request must not roll back a later schedule change.
  assert.ok((await listed()).rows.some((e) => e.id === reference));
  assert.equal((await read(f.other, enrollment5)).rows.length, 1);
  assert.deepEqual(await native(), originalProgress);
  assert.deepEqual(await nextOpen(), [midway]);
});

test('regular track migration preserves a pre-existing staff review gate', async (t) => {
  const f = await setup(t);
  const original = migration('20261112123400_preserve_open_lessons')
    .match(/create or replace function public\.edu_lesson_progression_gate\([\s\S]+?\$\$;/i)[0];
  await f.owner(original);
  await f.owner(`alter function public.edu_lesson_progression_gate(uuid,uuid) rename to edu_lesson_progression_gate_base;
    create function public.edu_lesson_progression_gate(p_enrollment uuid,p_lesson uuid)
    returns jsonb language sql stable as $$
      select public.edu_lesson_progression_gate_base(p_enrollment,p_lesson) || '{"review":true}'::jsonb
    $$;`);
  const source = () => f.db.query(`select prosrc from pg_proc
    where oid='public.edu_lesson_progression_gate(uuid,uuid)'::regprocedure`);
  const before = (await source()).rows[0].prosrc;
  const patch = migration('20261207011000_regular_curriculum_tracks').match(/do \$track_gate\$[\s\S]+?\$track_gate\$;/)[0];
  await f.owner(patch);
  assert.equal((await source()).rows[0].prosrc, before);
  const base = await f.db.query(`select prosrc from pg_proc
    where oid='public.edu_lesson_progression_gate_base(uuid,uuid)'::regprocedure`);
  assert.match(base.rows[0].prosrc, /w.curriculum_track_id is not distinct from/);
});
