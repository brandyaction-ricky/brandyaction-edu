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
      range(start, end) { reads++; assert.deepEqual([start,end], [20,40]); return { data: [] }; } };
    const page = load('app/admin/live-feedback/page.tsx', {
      'react/jsx-runtime': { jsx: (_, props) => props },
      'next/navigation': { notFound() { throw Error('not found'); } },
      './feedback-inbox': {},
      '@/lib/operator-permissions': { getOperatorUser: async (scope, account) => {
        assert.equal(scope, 'members'); assert.equal(account, member); return allowed;
      } },
      '@/lib/server-auth': { getAuthenticatedUser: async () => member },
      '@/lib/supabase/admin': { createAdminClient: () => ({ from: () => query }) },
    }).default;
    const result = page({ searchParams: Promise.resolve({ page: '2' }) });
    if (allowed) assert.deepEqual((await result).entries, []);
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
