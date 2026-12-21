import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('member boards on isolated PostgreSQL · access, moderation, expiry and private photos', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const [admin, mentor, student, guest, sponsor, other] = Array.from({ length: 6 }, () => randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,created_at timestamptz default now());
    create table profiles(id uuid primary key,email text,role text,status text default 'active',deleted_at timestamptz);
    create table site_settings(key text,value jsonb);
    create table enrollments(user_id uuid,course_id int,cohort_id int,order_item_id int,source text,status text,revoked_at timestamptz,access_starts_at timestamptz);
    create table courses(id int,category text,list_price int);
    create table cohorts(id int,course_id int,status text);
    create table order_items(id int,cohort_id int,order_id int);
    create table orders(id int,user_id uuid,status text,total_amount int,subtotal int,discount_amount int,is_test_order bool);
    insert into profiles(id,email,role) values ('${admin}','admin','admin'),('${mentor}','mentor','staff'),('${guest}','free','student'),
      ('${student}','learner','student'),('${sponsor}','partner','student'),('${other}','other','student');
    insert into site_settings values('edu_staff_permissions_${mentor}','{"members":true}');
    insert into courses values(1,'paid_class',50000);
    insert into cohorts values(2,1,'completed');
    insert into enrollments values('${student}',1,2,3,'purchase','expired',null,now()-interval '1 year');
    insert into order_items values(3,2,4);
    insert into orders values(4,'${student}','partially_refunded',50000,50000,0,false);
    grant usage on schema storage to service_role;
    grant select on all tables in schema public,storage to service_role;
  `);
  await db.exec(readFileSync('supabase/migrations/20261221080000_edu_community_boards.sql', 'utf8'));
  const query = async (fn, user, data) =>
    (await db.query('select public.edu_forum_' + fn + '($1,$2) as result', [user, JSON.stringify(data)]))
      .rows[0].result;
  const menu = async (user) => query('read', user, { mode: 'menu' });
  const feed = async (user, board, values = {}) => query('read', user, { mode: 'feed', board, ...values });
  const manage = (data, user = admin) => query('manage', user, data);
  const write = (user, board, data) => query('write', user, { board, ...data });
  const photo = async (user, post) =>
    (await db.query('select edu_forum_photo($1,$2,0,1) as name', [user, post])).rows[0].name;
  const create = { action: 'create', title: '모임에서 배운 것', body: '고객 관점에서 살펴봤어요.' };
  await db.exec('set role authenticated');
  await assert.rejects(menu(student), /permission denied/);
  await assert.rejects(db.query('select * from edu_forum_posts'), /permission denied/);
  await db.exec('set role service_role');
  await assert.rejects(menu(randomUUID()), /FORUM_DENIED/);
  assert.deepEqual(
    (await menu(guest)).boards.map((b) => b.id),
    ['notice', 'meetup', 'sponsor'],
  );
  assert.equal((await menu(mentor)).grade, 'mentor');
  assert.equal((await menu(student)).grade, 'paid');
  await assert.rejects(feed(guest, 'questions'), /DENIED/);
  await assert.rejects(manage({ action: 'add', name: '테스트', sort_order: 1 }, mentor), /DENIED/);
  await assert.rejects(write(admin, 'meetup', create), /DENIED/);
  await assert.rejects(write(student, 'meetup', { ...create, meeting: '12월' }), /MEETING/);
  await manage({ action: 'attend', email: 'learner', meeting: '12월' });
  const file = randomUUID();
  await db.exec(
    `reset role;insert into storage.objects values('edu-board-photos','${student}/${file}.webp');set role service_role;`,
  );
  await assert.rejects(
    write(student, 'meetup', { ...create, meeting: '12월', photos: [randomUUID()] }),
    /INVALID/,
  );
  await assert.rejects(
    write(student, 'meetup', { ...create, meeting: '12월', photos: Array(11).fill(file) }),
    /INVALID/,
  );
  const post = (
    await write(student, 'meetup', { ...create, meeting: '12월', photos: [file], showcase: true })
  ).id;
  assert.equal(await photo(guest, post), student + '/' + file + '.webp');
  await assert.rejects(write(guest, 'meetup', { action: 'comment', post, body: 'hi' }), /DENIED/);
  await write(mentor, 'meetup', { action: 'comment', post, body: '좋아요' });
  const detail = (await feed(guest, 'meetup', { post })).posts[0];
  assert.equal(detail.comments.length, 1);
  assert.equal(detail.showcase, false);
  assert.equal((await feed(student, 'meetup', { post })).posts[0].showcase, true);
  assert.equal((await feed(guest, 'meetup', { q: '없는 검색어' })).posts.length, 0);
  assert.ok(!JSON.stringify(detail).includes(student));
  await write(mentor, 'meetup', { action: 'report', post, body: '확인 요청' });
  const report = (await query('read', admin, { mode: 'admin' })).reports[0];
  await manage({ action: 'resolve', report: report.id });
  await write(admin, 'meetup', { action: 'hide', post, revision: 1 });
  assert.equal((await feed(guest, 'meetup', { post })).posts.length, 0);
  assert.equal(await photo(student, post), null);
  await manage({
    action: 'sponsor',
    email: 'partner',
    brand: '브랜드',
    starts: '2020-01-01',
    ends: '2099-12-31',
  });
  assert.equal((await menu(sponsor)).grade, 'sponsor');
  const ad = (await write(sponsor, 'sponsor', { ...create, brand: '가짜', state: 'published' })).id;
  assert.equal((await feed(guest, 'sponsor')).posts.length, 0);
  await write(admin, 'sponsor', { action: 'publish', post: ad, revision: 1 });
  assert.equal((await feed(guest, 'sponsor')).posts[0].brand, '브랜드');
  await write(sponsor, 'sponsor', { action: 'comment', post: ad, body: '안내' });
  await write(sponsor, 'sponsor', { ...create, action: 'edit', post: ad, revision: 2 });
  assert.equal((await feed(guest, 'sponsor')).posts.length, 0);
  await assert.rejects(write(admin, 'sponsor', { action: 'publish', post: ad, revision: 1 }), /STALE/);
  await manage({
    action: 'sponsor',
    email: 'partner',
    brand: '브랜드',
    starts: '2020-01-01',
    ends: '2021-12-31',
  });
  assert.equal((await menu(sponsor)).grade, 'free');
  await assert.rejects(write(sponsor, 'sponsor', create), /DENIED/);
  await assert.rejects(write(admin, 'sponsor', { action: 'publish', post: ad, revision: 3 }), /INVALID/);
  await manage({ action: 'add', name: '자료', sort_order: 5 });
  const first = (await query('read', admin, { mode: 'admin' })).boards[0];
  const notice = (await write(admin, 'notice', create)).id;
  await write(admin, 'notice', { action: 'pin', post: notice, revision: 1 });
  assert.equal((await feed(guest, 'notice')).posts[0].pinned, true);
  await write(admin, 'notice', { action: 'move', destination: first.id, post: notice, revision: 2 });
  assert.equal((await feed(student, first.id)).posts[0].pinned, false);
  await assert.rejects(
    write(admin, first.id, { action: 'move', destination: 'notice', post: notice, revision: 3 }),
    /INVALID/,
  );
  await write(admin, first.id, { action: 'delete', post: notice, revision: 3 });
  assert.equal((await feed(student, first.id)).posts.length, 0);
  await manage({ ...first, action: 'settings', board: first.id, hidden: true });
  await assert.rejects(feed(student, first.id), /DENIED/);
  assert.ok(
    (await query('read', admin, { mode: 'admin' })).recent.some(
      (x) => x.actor === admin && x.action === 'settings',
    ),
  );
  await db.exec(
    `reset role;insert into storage.objects(bucket_id,name) select 'edu-board-photos','${student}/'||n from generate_series(1,99) n;set role service_role;`,
  );
  await assert.rejects(query('read', student, { mode: 'upload', board: 'meetup' }), /FORUM_LIMIT/);
  await db.exec("reset role;update orders set status='refunded'");
  assert.equal((await menu(student)).grade, 'free');
  await assert.rejects(write(student, 'meetup', { ...create, meeting: '12월' }), /DENIED/);
});
