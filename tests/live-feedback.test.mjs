import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { transformSync } from 'esbuild';

function load(file, imports = {}) {
  const mod = { exports: {} };
  const code = transformSync(readFileSync(file, 'utf8'), { loader: 'tsx', format: 'cjs', jsx: 'automatic' }).code;
  new Function('module', 'exports', 'require', code)(mod, mod.exports, id => {
    assert.ok(id in imports, id);
    return imports[id];
  });
  return mod.exports;
}
const rules = load('lib/live-feedback.ts');
const member = { id: randomUUID(), role: 'student' };
const platform = load('lib/platform-rules.ts');
const access = load('lib/live-feedback-access.ts', {
  './platform-rules': platform,
  './alumni-access': load('lib/alumni-access.ts', { './platform-rules': platform }),
});
const enrollment = {
  id: 'valid', user_id: member.id, status: 'active', course_id: 'paid', cohort_id: 'current',
  courses: { id: 'paid', category: 'paid_class' },
  cohorts: { id: 'current', course_id: 'paid', status: 'active' },
};
function enrollmentReader(rows) {
  return load('lib/live-feedback-server.ts', {
    'server-only': {}, './live-feedback-access': access,
    './supabase/admin': { createAdminClient: () => ({ from: table => {
      assert.equal(table, 'enrollments');
      return {
        select(columns) {
          assert.match(columns, /courses!enrollments_course_id_fkey!inner\(id,category\)/);
          assert.match(columns, /cohorts!enrollments_cohort_id_fkey!inner\(id,course_id,status,/);
          return this;
        },
        eq(key, value) { if (key === 'user_id') assert.equal(value, member.id); return this; },
        in(key, values) {
          assert.equal(key, 'status');
          assert.deepEqual(values, ['active', 'expired']);
          return this;
        },
        is(key, value) {
          assert.equal(key, 'revoked_at');
          assert.equal(value, null);
          return { data: rows, error: null };
        },
      };
    } }) },
  });
}
const form = {
  request_id: randomUUID(), funnel_status: '광고 → 상담', funnel_metrics: '광고 500 → 상담 모름',
  creative_urls: ['https://drive.google.com/file/d/demo/view?usp=sharing', 'https://drive.google.com/drive/folders/test'],
  product_package: '기본 3만원', question: '첫 문의를 늘리려면?', landing_url: 'https://example.test',
  show_channel: false, show_brand: true, show_profile: true, show_metrics: false,
  edit_consent: true, privacy_consent: true, consent_version: rules.feedbackConsentVersion,
};
function send(user, client, body = form, origin = 'https://edu.test', rows = [enrollment]) {
  const { POST } = load('app/api/live-feedback/route.ts', {
    '@/lib/server-auth': { getAuthenticatedUser: async () => user },
    '@/lib/supabase/admin': { createAdminClient: () => client },
    '@/lib/live-feedback': rules,
    '@/lib/live-feedback-server': enrollmentReader(rows),
  });
  return POST(new Request('https://edu.test/api/live-feedback', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

test('feedback rejects untrusted submissions before writing', async () => {
  assert.equal((await send(null)).status, 401);
  assert.equal((await send(member, null, form, 'https://elsewhere.test')).status, 403);
  for (const change of [
    { funnel_status: '  ' }, { funnel_metrics: '\n' }, { funnel_metrics: 'x'.repeat(1501) },
    { creative_urls: [] }, { creative_urls: ['   '] }, { creative_urls: ['없음', form.creative_urls[0]] },
    { landing_url: '   ' }, { product_package: ' ' }, { question: ' ' },
    { show_profile: undefined }, { show_profile: 'true' }, { show_face: true }, { allow_clips: false },
    { consent_version: '2026-12-15' }, { creative_urls: 'bad' }, { creative_urls: Array(11).fill(form.creative_urls[0]) },
    ...['https://drive.google.com.evil.test/file/d/abc', 'https://drive.google.com/', 'https://drive.google.com@evil.test/file/d/abc',
      'https://drive.google.com/drive/home','http://drive.google.com/file/d/demo/view', null].map(url => ({ creative_urls: [...form.creative_urls, url] })),
    { product_package: {} }, { product_package: 'x'.repeat(1501) }, { question: 'a'.repeat(1501) }, { landing_url: 'javascript:void(0)' },
    { landing_url: 'https://admin:secret@example.test' }, { landing_url: 'https:example.test' },
    { privacy_consent: false }, { edit_consent: false }, { allow_clips: 'true' }, { show_face: 1 },
    { consent_version: 'old' }, { request_id: 'fake' },
  ]) assert.equal((await send(member, null, { ...form, ...change })).status, 400);
  assert.equal(Object.hasOwn(rules.feedbackInput({ ...form, audience: 'graduate' }), 'audience'), false);
});

test('the server rechecks enrollment even when a client claims to be a student', async () => {
  const graduate = { ...enrollment, id: 'prior', cohort_id: 'prior', cohorts: { ...enrollment.cohorts, id: 'prior', status: 'completed' } };
  for (const rows of [[], ...[
    { courses: { id: 'paid', category: 'free' } }, { courses: { id: 'paid', category: 'digital' } },
    { status: 'refunded' }, { revoked_at: '2026-01-01' }, { status: 'expired' }, { user_id: randomUUID() },
    { access_starts_at: '2099-01-01' }, { access_ends_at: '2001-01-01' },
    { cohorts: { ...enrollment.cohorts, status: 'cancelled' } },
    { cohorts: { ...enrollment.cohorts, course_id: 'other' } },
  ].map(change => [{ ...enrollment, ...change }])]) {
    const result = await send(member, null, { ...form, audience: 'student' }, undefined, rows);
    assert.equal(result.status, 403);
  }
  assert.equal((await send({ ...member, role: 'staff' }, null)).status, 403);
  assert.equal(await enrollmentReader([graduate]).readFeedbackAudience(member), 'graduate');
  assert.equal(await enrollmentReader([graduate, enrollment]).readFeedbackAudience(member), 'student');
});

const expired = { ...enrollment, status: 'expired', cohorts: { ...enrollment.cohorts, status: 'completed' } };

test('expired graduates can apply without regaining learning access', async () => {
  for (const row of [expired,
    { ...expired, status: 'active', access_ends_at: '2020-01-01' },
    { ...expired, cohorts: { ...enrollment.cohorts, operation_end_at: '2020-01-01' } },
    { ...expired, cohorts: { ...enrollment.cohorts, alumni_access_on_enroll: true } },
  ]) {
    assert.equal(platform.hasLearningAccess(row), false);
    assert.equal(await enrollmentReader([row]).readFeedbackAudience(member), 'graduate');
  }
  for (const change of [
    { status: 'refunded' }, { status: 'revoked' }, { revoked_at: '2020-01-01' },
    { cohorts: { ...expired.cohorts, status: 'cancelled', operation_end_at: '2020-01-01' } },
    { cohorts: enrollment.cohorts }, { user_id: randomUUID() },
    { access_starts_at: '2099-01-01' }, { courses: { id: 'paid', category: 'free' } },
  ]) assert.equal((await send(member, null, form, undefined, [{ ...expired, ...change }])).status, 403);
});

test('preview is server-selected and staff cannot submit even with enrollment', async () => {
  for (const [role, expected] of [['admin','preview'],['staff','preview'],['student','graduate'],['other','denied']]) {
    const user = { ...member, role };
    const page = load('app/live-feedback/page.tsx', {
      'react/jsx-runtime': { jsx: (_, props) => props },
      './feedback-view': {},
      '@/lib/server-auth': { getAuthenticatedUser: async () => user },
      '@/lib/live-feedback-access': access,
      '@/lib/live-feedback-server': enrollmentReader([expired]),
    }).default;
    assert.equal((await page()).access, expected);
    if (role !== 'student') assert.equal((await send(user, null, { ...form, preview: false })).status, 403);
  }
});

test('only members operators can query the inbox', async () => {
  for (const allowed of [false, true]) {
    let reads = 0;
    const query = { select() { return this; }, eq() { return this; }, order() { return this; },
      range(start, end) { reads++; assert.deepEqual([start,end], [20,39]); return { data: [{ request_id: 'last' }] }; } };
    const page = load('app/admin/live-feedback/page.tsx', {
      'react/jsx-runtime': { jsx: (_, props) => props },
      'next/navigation': { notFound() { throw Error('not found'); } },
      './feedback-inbox': {},
      '@/lib/operator-permissions': { getOperatorUser: async (scope, account) => {
        assert.equal(scope, 'members'); assert.equal(account, member); return allowed;
      } },
      '@/lib/server-auth': { getAuthenticatedUser: async () => member },
      '@/lib/supabase/admin': { createAdminClient: () => ({ from: () => query, rpc: name => {
        assert.equal(name, 'edu_live_feedback_status_counts');
        return { single: () => ({ data: { total_count: 21, done_count: 4, total_people: 13 } }) };
      } }) },
    }).default;
    const result = page({ searchParams: Promise.resolve({ page: '2' }) });
    if (allowed) {
      const props = await result;
      assert.equal(props.people, 13);
      assert.equal(props.entries.length, 1);
      assert.deepEqual(props.counts, { all: 21, pending: 17, done: 4 });
    }
    else await assert.rejects(result, /not found/);
    assert.equal(reads, Number(allowed));
  }
});

test('migrating older consents never turns channel or face consent into nickname permission', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users (id uuid primary key);
      create table public.profiles (id uuid primary key);
      insert into auth.users values ('${member.id}'); insert into public.profiles values ('${member.id}');`);
    await db.exec(readFileSync('supabase/migrations/20261215112557_live_feedback_applications.sql', 'utf8'));
    const insert = `insert into edu_live_feedback_applications
      (user_id,request_id,audience,funnel_status,funnel_metrics,show_channel,show_face,allow_clips,
       edit_consent,privacy_consent,consent_version) values ($1,$2,'graduate','상담','모름',true,true,false,true,true,$3)`;
    await db.query(insert, [member.id, randomUUID(), '2026-12-15']);
    const select = 'select * from edu_live_feedback_applications';
    const original = (await db.query(select)).rows[0];
    await db.exec(readFileSync('supabase/migrations/20261218011800_live_feedback_profile_consent.sql', 'utf8'));
    assert.deepEqual((await db.query(select)).rows, [{...original, show_profile: false}]);
    await assert.rejects(db.query(insert, [member.id, randomUUID(), rules.feedbackConsentVersion]),
      /live_feedback_content_consent_check/);
  } finally { await db.close(); }
});

test('route saves choices once, rejects direct client reads and deletes on auth erasure', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users (id uuid primary key);
      create table public.profiles (id uuid primary key);
      insert into auth.users values ('${member.id}'); insert into public.profiles values ('${member.id}');`);
    await db.exec(readFileSync('supabase/migrations/20261215112557_live_feedback_applications.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261218011800_live_feedback_profile_consent.sql', 'utf8'));
    await db.exec('set role service_role');
    const client = { from(table) {
      assert.equal(table, 'edu_live_feedback_applications');
      return { async upsert(row, options) {
        assert.deepEqual(options, { onConflict: 'user_id,request_id', ignoreDuplicates: true });
        const keys = Object.keys(row);
        await db.query('insert into edu_live_feedback_applications (' + keys.join() + ') values (' +
          keys.map((_, i) => '$' + (i + 1)).join() + ') on conflict (user_id,request_id) do nothing', Object.values(row));
        return { error: null };
      } };
    } };
    assert.equal((await send(member, client, { ...form, audience: 'graduate', user_id: randomUUID() })).status, 200);
    assert.equal((await send(member, client, { ...form, show_profile: false })).status, 200);
    const sql = 'select * from edu_live_feedback_applications';
    const { rows } = await db.query(sql);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], { ...form, show_face: false, allow_clips: true, audience: 'student', user_id: member.id, created_at: rows[0].created_at });
    const minimal = { ...form, request_id: randomUUID(), question: '질문', product_package: '없음',
      creative_urls: [' 없음 '], landing_url: ' 없음 ', show_profile: false, show_channel: true };
    for (const key of ['funnel_status','funnel_metrics','question','product_package','creative_urls','landing_url']) {
      assert.equal((await send(member, client, { ...minimal, [key]: undefined })).status, 400);
    }
    assert.equal((await send(member, client, minimal)).status, 200);
    const minimalRow = (await db.query(sql + ' where request_id = $1', [minimal.request_id])).rows[0];
    assert.deepEqual(minimalRow.creative_urls, []);
    assert.equal(minimalRow.landing_url, '');
    assert.equal(minimalRow.product_package, '없음');
    assert.equal(minimalRow.show_profile, false);
    assert.equal(minimalRow.show_channel, true);
    const alumniForm = { ...form, request_id: randomUUID(), audience: 'student' };
    assert.equal((await send(member, client, alumniForm, undefined, [expired])).status, 200);
    const saved = await db.query(sql + ' where request_id = $1', [alumniForm.request_id]);
    assert.equal(saved.rows[0].audience, 'graduate');
    for (const role of ['anon','authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query(sql), /permission denied/);
      await assert.rejects(db.query('insert into edu_live_feedback_applications default values'), /permission denied/);
    }
    await db.exec('reset role; delete from auth.users');
    assert.equal((await db.query(sql)).rows.length, 0);
  } finally { await db.close(); }
});

const replayRules = load('lib/feedback-replays.ts');
const clip = {
  action: 'create', title: '첫 화면', live_date: '2026-12-20', topic: '전환',
  video_url: 'https://youtu.be/M7lc1UVf-VE', minutes: null, reviewed: true, published: true,
};
function replayClient(user, rows, db, manage = false) {
  const api = load('app/api/live-feedback/replays/route.ts', {
    '@/lib/server-auth': { getAuthenticatedUser: async () => user },
    '@/lib/operator-permissions': { getOperatorUser: async (scope, account) =>
      scope === 'members' && account === user && manage ? user : null },
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/live-feedback-server': enrollmentReader(rows),
    '@/lib/feedback-replays': replayRules,
  });
  const endpoint = 'https://edu.test/api/live-feedback/replays';
  return {
    get: (mode = 'list') => api.GET(new Request(endpoint + '?mode=' + mode)),
    post: (body, origin = 'https://edu.test') => api.POST(new Request(endpoint, {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })),
  };
}

test('replays preserve private video identifiers and reject unrelated embeds or invalid metadata', () => {
  const { replayVideo, replayFields } = replayRules;
  for (const path of ['youtu.be/M7lc1UVf-VE?si=test', 'www.youtube.com/watch?v=M7lc1UVf-VE', 'youtube.com/live/M7lc1UVf-VE']) {
    assert.match(replayVideo('https://' + path).src, /youtube-nocookie\.com\/embed\/M7lc1UVf-VE\?autoplay=1/);
  }
  for (const path of ['vimeo.com/1234/abc123', 'player.vimeo.com/video/1234?h=abc123'])
    assert.match(replayVideo('https://' + path).src, /video\/1234\?h=abc123&autoplay=1/);
  const zoom = 'https://us02web.zoom.us/rec/play/demo?pwd=example';
  assert.deepEqual(replayVideo(zoom), { provider: '줌', src: zoom });
  for (const link of ['http://youtu.be/M7lc1UVf-VE', 'https:youtu.be/M7lc1UVf-VE', 'https://youtu.be.other.test/M7lc1UVf-VE',
    'https://user@vimeo.com/123', 'https://zoom.us/j/123', 'https://vimeo.com/channels', 'https://youtu.be/short'])
    assert.equal(replayVideo(link), null);
  for (const bad of [{ live_date: '2026-02-29' }, { title: ' ' }, { topic: 'a'.repeat(201) }, { minutes: 0 },
    { minutes: 6000 }, { minutes: 0.1 }, { published: 'true' }, { reviewed: 'true' }])
    assert.equal(typeof replayFields({ ...clip, ...bad }), 'string');
});

test('replay endpoints never return recordings to guests, free, refunded or revoked members', async () => {
  for (const mode of ['list', 'latest', 'manage']) {
    assert.equal((await replayClient(null, []).get(mode)).status, 401);
    for (const change of [{ courses: { id: 'paid', category: 'free' } }, { status: 'refunded' },
      { revoked_at: '2026-01-01' }, { cohorts: { ...enrollment.cohorts, status: 'cancelled' } }]) {
      const result = await replayClient(member, [{ ...enrollment, ...change }]).get(mode);
      assert.equal(result.status, 403);
      assert.deepEqual(Object.keys(await result.json()), ['error']);
    }
  }
  for (const user of [member, { ...member, role: 'staff' }]) {
    const api = replayClient(user, [enrollment]);
    assert.equal((await api.get('manage')).status, 403);
    assert.equal((await api.post(clip)).status, 403);
  }
});

// Minimal PostgREST adapter for exercising the actual route against local PostgreSQL.
function replayDb(pg) {
  return { from(table) {
    assert.equal(table, 'edu_live_feedback_replays');
    const params = [], filters = [], order = [];
    const param = value => '$' + params.push(value);
    let columns, mutation;
    return {
      select(value) { columns = value; return this; },
      eq(key, value) { filters.push(key + '=' + param(value)); return this; },
      order(key, { ascending }) { order.push(key + (ascending ? ' asc' : ' desc')); return this; },
      async range(start, end) {
        const sql = 'select ' + columns + ' from ' + table + (filters.length ? ' where ' + filters.join(' and ') : '')
          + ' order by ' + order.join(',') + ' limit ' + (end - start + 1) + ' offset ' + start;
        return { data: (await pg.query(sql, params)).rows };
      },
      insert(row) {
        mutation = 'insert into ' + table + '(' + Object.keys(row).join(',') + ') values (' + Object.values(row).map(param).join(',') + ')';
        return this;
      },
      update(row) {
        mutation = 'update ' + table + ' set ' + Object.entries(row).map(([key,value]) => key + '=' + param(value)).join(',');
        return this;
      },
      delete() { mutation = 'delete from ' + table; return this; },
      async maybeSingle() {
        const sql = mutation + (filters.length ? ' where ' + filters.join(' and ') : '') + ' returning ' + columns;
        return { data: (await pg.query(sql, params)).rows[0] };
      },
    };
  } };
}

test('replay migration and API protect publication, ordering, visibility and concurrent edits', async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await pg.exec(readFileSync('supabase/migrations/20261222062207_live_feedback_replays.sql', 'utf8'));
  for (const role of ['anon','authenticated']) {
    await pg.exec('set role ' + role);
    await assert.rejects(pg.query('select * from edu_live_feedback_replays'), { code: '42501' });
    await pg.exec('reset role');
  }
  await pg.exec('set role service_role');
  await assert.rejects(pg.query("insert into edu_live_feedback_replays(title, live_date, video_url, published) values ('x',current_date,'https://example.test',true)"), { code: '23514' });
  const db = replayDb(pg);
  const manager = replayClient({ id: randomUUID(), role: 'staff' }, [], db, true);
  const student = replayClient(member, [enrollment], db);
  const graduate = replayClient(member, [expired], db);
  const items = async (client, mode) => {
    const result = await client.get(mode);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control'), /no-store/);
    return (await result.json()).items;
  };
  assert.equal((await manager.post(clip, 'https://elsewhere.test')).status, 403);
  assert.equal((await manager.post({ ...clip, reviewed: false })).status, 400);
  assert.equal((await manager.post({ ...clip, video_url: 'https://other.test' })).status, 400);
  assert.equal((await manager.post({ ...clip, published: false, reviewed: false })).status, 200);
  assert.deepEqual(await items(student), []);
  const [draft] = await items(manager, 'manage');
  const publish = { ...clip, id: draft.id, revision: draft.revision, action: 'update' };
  assert.equal((await manager.post({ ...publish, reviewed: false })).status, 400);
  assert.equal((await manager.post(publish)).status, 200);
  assert.equal((await manager.post(publish)).status, 409);
  assert.equal((await manager.post({ ...clip, live_date: '2026-09-01', title: '과거 영상' })).status, 200);
  for (const user of [student, graduate]) {
    const latest = await items(user, 'latest');
    assert.equal(latest.length, 1);
    assert.equal(latest[0].title, clip.title);
    assert.equal('video_url' in latest[0], false);
    const rows = await items(user);
    assert.deepEqual(rows.map(row => row.title), [clip.title, '과거 영상']);
    assert.equal(rows[0].video_url, clip.video_url);
    assert.equal('reviewed_by' in rows[0] || 'revision' in rows[0], false);
  }
  const [live] = await items(manager, 'manage');
  assert.equal((await manager.post({ ...live, action: 'hide' })).status, 200);
  assert.equal((await manager.post({ ...live, action: 'delete' })).status, 409);
  assert.equal((await items(student, 'latest'))[0].title, '과거 영상');
  const [, older] = await items(manager, 'manage');
  assert.equal((await manager.post({ ...older, action: 'delete' })).status, 200);
  assert.deepEqual(await items(graduate), []);
});

test('completion migration keeps old applications pending and restricts writes to the service timestamp', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users (id uuid primary key);
      create table public.profiles (id uuid primary key);
      insert into auth.users values ('${member.id}'); insert into public.profiles values ('${member.id}');`);
    for (const file of ['20261215112557_live_feedback_applications', '20261218011800_live_feedback_profile_consent'])
      await db.exec(readFileSync('supabase/migrations/' + file + '.sql', 'utf8'));
    const prefix = 'update edu_live_feedback_applications set ';
    const insert = `insert into edu_live_feedback_applications
      (user_id,request_id,audience,funnel_status,funnel_metrics,edit_consent,privacy_consent,consent_version)
      values ($1,$2,'graduate','상담','모름',true,true,'2026-12-15')`;
    await db.query(insert, [member.id, randomUUID()]);
    await db.exec(readFileSync('supabase/migrations/20261223060208_live_feedback_completion.sql', 'utf8'));
    await db.exec("alter table profiles add column status text default 'active'; grant select on profiles to service_role;");
    await db.exec(readFileSync('supabase/migrations/20261223060605_live_feedback_status_counts.sql', 'utf8'));
    await db.exec('set role service_role');
    await db.query(insert, [member.id, randomUUID()]);
    assert.equal((await db.query('select * from edu_live_feedback_applications where completed_at is null')).rows.length, 2);
    const summary = 'select * from public.edu_live_feedback_status_counts()';
    await db.query(prefix + 'completed_at=now() where request_id=(select request_id from edu_live_feedback_applications limit 1)');
    assert.deepEqual((await db.query(summary)).rows[0], {
      total_count: 2, done_count: 1, total_people: 1, pending_people: 1, done_people: 1,
    });
    await db.exec("reset role; update profiles set status='withdrawn'; set role service_role");
    assert.equal((await db.query(summary)).rows[0].total_count, 0);
    await assert.rejects(db.query(prefix + "question='edited'"), /permission denied/);
    for (const role of ['anon', 'authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query(prefix + 'completed_at=null'), /permission denied/);
      await assert.rejects(db.query(summary), /permission denied/);
    }
  } finally { await db.close(); }
});

test('completion requires members permission, matches the full key and rejects stale changes', async () => {
  const origin = 'https://edu.test';
  const input = { userId: member.id, requestId: randomUUID(), completed: true, previous: null };
  let saved = null;
  let changes = 0;
  async function patch(role, body = input, from = origin) {
    const { PATCH } = load('app/api/live-feedback/completion/route.ts', {
      '@/lib/server-auth': { getAuthenticatedUser: async () => role && { role } },
      '@/lib/operator-permissions': { getOperatorUser: async (scope, user) => {
        assert.equal(scope, 'members'); return user.role === 'admin';
      } },
      '@/lib/supabase/admin': { createAdminClient() {
        assert.equal(role, 'admin');
        return { from(table) {
          assert.equal(table, 'edu_live_feedback_applications');
          const where = {};
          return { update(values) {
            assert.deepEqual(Object.keys(values), ['completed_at']);
            return {
              eq(key, value) { where[key] = value; return this; },
              is(key, value) { assert.equal(value, null); where[key] = value; return this; },
              select() { return this; },
              maybeSingle() {
                assert.equal(where.user_id, input.userId);
                assert.equal(where.request_id, input.requestId);
                if (where.completed_at !== saved) return { data: null };
                saved = values.completed_at;
                changes++;
                return { data: { request_id: input.requestId } };
              },
            };
          } };
        } };
      } },
    });
    return (await PATCH(new Request(origin + '/api/live-feedback/completion', {
      method: 'PATCH', body: JSON.stringify(body), headers: { origin: from, 'content-type': 'application/json' },
    }))).status;
  }
  assert.equal(await patch(null), 401);
  assert.equal(await patch('student'), 403);
  assert.equal(await patch('admin', input, 'https://other.test'), 403);
  assert.equal(await patch('admin', { ...input, completed: 'yes' }), 400);
  assert.equal(await patch('admin', { ...input, requestId: 'bad' }), 400);
  assert.equal(await patch('admin', { ...input, question: 'edited' }), 200);
  assert.ok(Number.isFinite(Date.parse(saved)));
  assert.equal(await patch('admin'), 409);
  assert.equal(await patch('admin', { ...input, completed: false, previous: '2000-01-01T00:00:00Z' }), 409);
  assert.equal(await patch('admin', { ...input, completed: false, previous: saved }), 200);
  assert.equal(saved, null);
  assert.equal(changes, 2);
});
