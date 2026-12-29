import { questionContexts } from './helpers/question-learning-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { submissionReview } from './helpers/submission-review.mjs';
import { productVisibility } from './helpers/product-visibility.mjs';

function load(path, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('exports', 'require', code)(exports, name => {
    if (name === 'next/server') return dependencies[name] || { after: () => assert.fail('unexpected background job') };
    if (name === '@/lib/bank-evidence-notice') return dependencies[name] || load('lib/bank-evidence-notice.ts');
    if (name === '@/lib/bank-deposit') return load('lib/bank-deposit.ts');
    if (name === '@/lib/bank-deposit-server') return load('lib/bank-deposit-server.ts');

    if (name === '@/lib/question-learning-context-server') return questionContexts; if (name === '@/lib/question-deletion-server') return { questionDeletionReady: async () => false }; if (name === '@/lib/cohort-curriculum-server') return { isLessonVisibleToCohort: async () => true };
    if (name === '@/lib/cohort-curriculum-visibility') return { cohortLessonVisible: () => true, cohortWeekVisible: () => true };
    if (name === '@/lib/member-directory') return load('lib/member-directory.ts');
    if (name === '@/lib/submission-review') return submissionReview;
    if (name === '@/lib/admin-order-list') return load('lib/admin-order-list.ts'); if (name === '@/lib/crm-purchase-contact') return load('lib/crm-purchase-contact.ts'); if (name === '@/lib/coupon-rules') return load('lib/coupon-rules.ts'); if (name === '@/lib/product-visibility') return productVisibility;
    if (name === '@/lib/public-platform-data') return { getPublicPlatformData: async () => ({ data: {}, pagination: null }), getPublicSupport: async () => ({}) };
    if (name === '@/lib/public-platform-plan') return { PUBLIC_CACHE_TAG: 'test' };
    if (name === '@/lib/member-platform-data') return { readMemberPlatformData: async () => ({}) };
    if (name === '@/lib/alumni-access-server') return { assertParticipationOpen: async () => {} };
    if (name === 'next/cache') return { revalidateTag: () => {} };
    if (!(name in dependencies)) throw Error(name);
    return dependencies[name];
  });
  return exports;
}
const platform = load('lib/platform.ts');
const { isAdminRoute } = load('lib/admin-route.ts', { './platform': platform });
test('persistent admin workspace accepts registered routes only, including legacy redirect', () => {
  for (const section of platform.sections) assert.equal(isAdminRoute(['admin', section.key]), true);
  assert.equal(isAdminRoute(['admin']), true);
  assert.equal(isAdminRoute(['admin', 'product-editor']), true);
  assert.equal(isAdminRoute(['admin', 'learning-editor']), true);
  assert.equal(isAdminRoute(['admin', 'metrics']), true);
  for (const path of [['my'], ['admin', 'unknown'], ['admin', 'landing', 'extra']]) assert.equal(isAdminRoute(path), false);
});
const scopes = load('lib/operator-scopes.ts');
const admin = { id: '12345678-1234-1234-1234-123456789012', role: 'admin', status: 'active', email: 'admin@example.test' };

function authHarness({ authError = null, profileError = null, profile = admin, authUser = { id: admin.id, email: admin.email, user_metadata: { role: 'admin' } } } = {}) {
  let calls = 0;
  const query = { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: profile, error: profileError }; } };
  const auth = load('lib/server-auth.ts', {
    react: { cache: fn => fn },
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => { calls++; return { data: { user: authUser }, error: authError }; } }, from: () => query }) },
  });
  return { ...auth, calls: () => calls };
}

test('purchase guidance can show verified account login methods without exposing them elsewhere', async () => {
  const authUser = { id: admin.id, email: admin.email };
  for (const [provider, label] of [['kakao', '카카오'], ['google', '구글'], ['email', '이메일']]) {
    const auth = authHarness({ authUser: { ...authUser, app_metadata: { provider } } });
    assert.equal((await auth.getAuthenticatedUser(true)).loginMethod, label);
    assert.equal((await auth.getAuthenticatedUser()).loginMethod, undefined);
  }
  const linked = authHarness({ authUser: { ...authUser, identities: ['kakao', 'google', 'google', 'unknown'].map(provider => ({ provider })) } });
  assert.equal((await linked.getAuthenticatedUser(true)).loginMethod, '카카오 · 구글');
  const unknown = authHarness({ authUser: { ...authUser, user_metadata: { provider: 'kakao' } } });
  assert.equal((await unknown.getAuthenticatedUser(true)).loginMethod, undefined);
});

test('missing/invalid sessions are unauthenticated, transient Auth and profile failures remain retryable', async () => {
  for (const authError of [{ name: 'AuthSessionMissingError' }, { status: 401 }]) assert.equal(await authHarness({ authError }).getAuthenticatedUser(), null);
  for (const options of [{ authError: { status: 503 } }, { authError: { status: 429 } }, { profileError: { code: 'PGRST000' } }]) {
    await assert.rejects(authHarness(options).getAuthenticatedUser(), error => error.status === 503);
  }
});

test('account status and database role remain authoritative over user-editable metadata', async () => {
  assert.equal(await authHarness({ profile: { ...admin, status: 'suspended' } }).getAuthenticatedUser(), null);
  assert.equal((await authHarness({ profile: { ...admin, role: 'member' } }).getAuthenticatedUser()).role, 'member');
});

test('withdrawn-account Data API guard rejects an otherwise valid session without treating it as an outage', async () => {
  const auth = authHarness({ profileError: { code: 'PT401', message: 'ACCOUNT_WITHDRAWN' } });
  assert.equal(await auth.getAuthenticatedUser(), null);
  assert.equal(await auth.getAdminUser(), null);
  for (const profileError of [
    { code: 'PT401', message: 'OTHER_AUTH_FAILURE' },
    { code: 'PGRST000', message: 'ACCOUNT_WITHDRAWN' },
    { code: '42501', message: 'permission denied' },
  ]) await assert.rejects(authHarness({ profileError }).getAuthenticatedUser(), error => error.status === 503);
});

test('operator checks reuse the already verified request user and preserve denied scopes', async () => {
  const auth = authHarness();
  const operators = load('lib/operator-permissions.ts', {
    '@/lib/server-auth': auth,
    '@/lib/operator-scopes': scopes,
    '@/lib/supabase/admin': { createAdminClient: () => { throw Error('admin needs no permission query'); } },
  });
  const user = await auth.getAuthenticatedUser();
  assert.equal((await operators.getOperatorUser('products', user)).role, 'admin');
  assert.equal(auth.calls(), 1);
  assert.equal(await operators.getOperatorUser('products', null), null);
  assert.equal(await operators.getOperatorUser('products', { ...user, role: 'member' }), null);
  assert.equal(auth.calls(), 1);
});

function apiHarness(user, failure = null, fixtures = {}, staffPermissions = {}, rpcResult = { data: { archived: true }, error: null }, queryResult = async () => null) {
  const calls = { auth: 0, summaries: 0, tables: [], filters: [], rpcs: [], selects: [] };
  const db = {
    from(table) {
      calls.tables.push(table);
      let rows = table === 'site_settings' ? { value: staffPermissions } : fixtures[table] || [];
      const query = new Proxy({}, { get: (_, key) => {
        if (key === 'then') return resolve => Promise.resolve().then(async () => ({ data: rows, error: await queryResult(table), count: 3 })).then(resolve);
        if (key === 'select') return columns => { calls.selects.push([table, columns]); return query; };
        if (key === 'eq') return (field, value) => { calls.filters.push([table, 'eq', field, value]); if (Array.isArray(rows)) rows = rows.filter(row => row[field] === value); return query; };
        if (key === 'in') return (field, values) => { calls.filters.push([table, 'in', field, values]); if (Array.isArray(rows)) rows = rows.filter(row => values.includes(row[field])); return query; };
        return () => query;
      } });
      return query;
    },
    async rpc(name, args) {
      calls.rpcs.push([name, args]);
      if (name === 'edu_admin_summary') {
        calls.summaries++;
        return { data: { id: 'summary', pendingReviews: 3, openQuestions: 3, approvedRevenue: 50_058_000, refundedRevenue: 3_304_000, netRevenue: 46_754_000 }, error: null };
      }
      return ['edu_set_curriculum_archive', 'edu_restore_curriculum_week', 'edu_create_curriculum_week'].includes(name) ? rpcResult : { data: { id: 'summary', pendingReviews: 3 }, error: null };
    },
  };
  const auth = { async getAuthenticatedUser() { calls.auth++; if (failure) throw failure; return user; } };
  const operators = load('lib/operator-permissions.ts', { '@/lib/server-auth': auth, '@/lib/operator-scopes': scopes, '@/lib/supabase/admin': { createAdminClient: () => db } });
  const route = load('app/api/platform/route.ts', {
    '@/lib/server-auth': auth,
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/platform': platform,
    '@/lib/platform-rules': load('lib/platform-rules.ts'),
    '@/lib/qa-rules': load('lib/qa-rules.ts'),
    '@/lib/product-metadata': load('lib/product-metadata.ts', { './platform': platform, './product-conversion': load('lib/product-conversion.ts'), './product-html-document': load('lib/product-html-document.ts') }),
    '@/lib/edu-settings': { getEduSettings: async () => ({ operations: {} }) },
    '@/lib/mission-quiz': {}, '@/lib/legal-policies': { POLICY_VERSION: 'test' },
    '@/lib/operator-permissions': operators,
    '@/lib/crm-delivery': { crmDeliveryState: () => ({}) },
    '@/lib/crm-sms-settings': { loadSmsSettings: async () => ({}), registeredSmsNumbers: () => ({ senders: [], optouts: [] }) },
  });
  return {
    calls,
    read: section => route.GET(new Request('https://example.test/api/platform?admin=1&section=' + section)),
    write: (body, origin = 'https://example.test') => route.POST(new Request('https://example.test/api/platform', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) })),
  };
}

test('admin API distinguishes sign-in, permission and temporary connection errors before loading data', async () => {
  for (const [user, expected] of [[null, 401], [{ ...admin, role: 'member' }, 403]]) {
    const api = apiHarness(user);
    const response = await api.read('products');
    assert.equal(response.status, expected);
    assert.equal(api.calls.auth, 1);
    assert.deepEqual(api.calls.tables, []);
  }
  const api = apiHarness(null, Object.assign(Error('auth unavailable'), { status: 503 }));
  assert.equal((await api.read('products')).status, 503);
});

test('menu reads authenticate once and preserve review and unanswered-question badges without full dashboard aggregation', async () => {
  const api = apiHarness(admin);
  const response = await api.read('banners');
  assert.equal(response.status, 200);
  assert.equal(api.calls.auth, 1);
  assert.equal(api.calls.summaries, 0);
  const summary = (await response.json()).data.admin_summary[0];
  assert.equal(summary.pendingReviews, 3);
  assert.equal(summary.openQuestions, 3);
  assert.deepEqual(api.calls.tables.sort(), ['edu_questions', 'mission_submissions', 'site_banners']);
  assert.ok(api.calls.filters.some(filter => JSON.stringify(filter) === JSON.stringify(['edu_questions', 'eq', 'status', 'open'])));
  assert.ok(api.calls.filters.some(filter => JSON.stringify(filter) === JSON.stringify(['edu_questions', 'eq', 'is_archived', false])));
});

test('order revenue summary covers every order page and keeps the navigation badge', async () => {
  const api = apiHarness(admin, null, { orders: [{ id: 'one', status: 'paid' }] });
  const first = await (await api.read('orders&page=1')).json();
  const third = await (await api.read('orders&page=3')).json();
  const total = { id: 'order-summary', approvedRevenue: 50_058_000, refundedRevenue: 3_304_000, netRevenue: 46_754_000, processingRefunds: 3 };
  assert.deepEqual(first.data.order_summary[0], total);
  assert.deepEqual(third.data.order_summary[0], total);
  assert.equal(third.pagination.page, 3);
  assert.equal(third.data.admin_summary[0].pendingReviews, 3);
  assert.equal(third.data.admin_summary[0].openQuestions, 3);
  assert.equal(api.calls.summaries, 2);
});

test('dated order API replaces global revenue with period summary and retains authorization', async () => {
  const api = apiHarness(admin);
  const response = await api.read('orders&from=2026-11-05&to=2026-11-05');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.order_summary[0], { id: 'order-summary', approvedRevenue: 0, refundedRevenue: 0, netRevenue: 0, processingRefunds: 3 });
  assert.ok(api.calls.selects.some(([table, columns]) => table === 'payments' && columns.includes('period_order:edu_analytics_orders!inner')));
  for (const user of [null, { ...admin, role: 'member' }]) {
    const denied = apiHarness(user);
    assert.notEqual((await denied.read('orders&from=2026-11-05')).status, 200);
    assert.ok(!denied.calls.tables.includes('payments'));
  }
});

test('order payment reads select only the nested card approval number within the visible order scope', async () => {
  const api = apiHarness(admin, null, {
    orders: [{ id: 'visible-order', status: 'paid' }],
    payments: [{ id: 'payment', order_id: 'visible-order', status: 'done', card_approval_number: '00123456' }],
  });
  const response = await api.read('orders');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.payments[0].card_approval_number, '00123456');
  const paymentSelect = api.calls.selects.find(([table]) => table === 'payments')[1];
  assert.ok(paymentSelect.split(',').includes('card_approval_number:provider_payload->card->>approveNo'));
  assert.ok(!paymentSelect.split(',').some(column => column === '*' || column === 'provider_payload' || column === 'provider_payment_key'));
  assert.ok(api.calls.filters.some(filter => JSON.stringify(filter) === JSON.stringify(['payments', 'in', 'order_id', ['visible-order']])));
  for (const user of [null, { ...admin, role: 'member' }, { ...admin, role: 'staff' }]) {
    const denied = apiHarness(user);
    assert.notEqual((await denied.read('orders')).status, 200);
    assert.ok(!denied.calls.tables.includes('payments'));
  }
});

test('product curriculum tab loads on demand behind product permission', async () => {
  const record = '12345678-1234-1234-1234-123456789012';
  const other = '22222222-2222-2222-2222-222222222222';
  const fixtures = {
    curriculum_weeks: [{ id: 'week-1', course_id: record }, { id: 'week-other', course_id: other }],
    curriculum_lessons: [{ id: 'lesson-1', week_id: 'week-1' }, { id: 'lesson-other', week_id: 'week-other' }],
    lesson_contents: [{ lesson_id: 'lesson-1', body_text: 'visible' }, { lesson_id: 'lesson-other', body_text: 'hidden' }],
  };
  const api = apiHarness(admin, null, fixtures);
  const response = await api.read(`products&record=${record}&part=curriculum`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    cohorts: [],
    curriculum_weeks: [fixtures.curriculum_weeks[0]],
    curriculum_lessons: [fixtures.curriculum_lessons[0]],
    edu_cohort_week_visibility: [],
    edu_cohort_lesson_visibility: [],
    lesson_contents: [fixtures.lesson_contents[0]],
  });
  assert.deepEqual(api.calls.tables, ['cohorts', 'curriculum_weeks', 'curriculum_lessons', 'lesson_contents']);
  assert.deepEqual(api.calls.filters, [
    ['cohorts', 'eq', 'course_id', record],
    ['curriculum_weeks', 'eq', 'course_id', record],
    ['curriculum_lessons', 'in', 'week_id', ['week-1']],
    ['lesson_contents', 'in', 'lesson_id', ['lesson-1']],
  ]);
  assert.equal(api.calls.auth, 1);
  const denied = apiHarness(null);
  assert.equal((await denied.read(`products&record=${record}&part=curriculum`)).status, 401);
  assert.deepEqual(denied.calls.tables, []);
});

test('product mission tab reads only the selected course lessons and missions', async () => {
  const record = '12345678-1234-1234-1234-123456789012';
  const other = '22222222-2222-2222-2222-222222222222';
  const fixtures = {
    curriculum_weeks: [{ id: 'week-1', course_id: record }, { id: 'week-other', course_id: other }],
    curriculum_lessons: [{ id: 'lesson-1', week_id: 'week-1' }, { id: 'lesson-other', week_id: 'week-other' }],
    curriculum_missions: [{ id: 'mission-1', lesson_id: 'lesson-1' }, { id: 'mission-other', lesson_id: 'lesson-other' }],
  };
  const api = apiHarness(admin, null, fixtures);
  const response = await api.read(`products&record=${record}&part=missions`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    cohorts: [],
    curriculum_weeks: [fixtures.curriculum_weeks[0]],
    curriculum_lessons: [fixtures.curriculum_lessons[0]],
    edu_cohort_week_visibility: [],
    edu_cohort_lesson_visibility: [],
    curriculum_missions: [fixtures.curriculum_missions[0]],
  });
  assert.deepEqual(api.calls.filters, [
    ['cohorts', 'eq', 'course_id', record],
    ['curriculum_weeks', 'eq', 'course_id', record],
    ['curriculum_lessons', 'in', 'week_id', ['week-1']],
    ['curriculum_missions', 'in', 'lesson_id', ['lesson-1']],
  ]);
  assert.equal(api.calls.auth, 1);
  const denied = apiHarness({ ...admin, role: 'member' });
  assert.equal((await denied.read(`products&record=${record}&part=missions`)).status, 403);
  assert.deepEqual(denied.calls.tables, []);
});

test('curriculum picker omits unrelated lesson bodies and quizzes while direct lesson editing still loads its dependencies', async () => {
  const picker = apiHarness(admin);
  const response = await picker.read('learning&part=picker');
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys((await response.json()).data).sort(), ['admin_summary', 'courses']);
  assert.deepEqual(picker.calls.tables.sort(), ['courses', 'edu_questions', 'mission_submissions']);
  for (const section of ['learning', 'learning&record=' + admin.id]) {
    const direct = apiHarness(admin);
    assert.equal((await direct.read(section)).status, 200);
    for (const table of ['curriculum_weeks', 'curriculum_lessons', 'lesson_contents', 'curriculum_missions', 'mission_quizzes']) assert.ok(direct.calls.tables.includes(table));
  }
  for (const user of [null, { ...admin, role: 'member' }, { ...admin, role: 'staff' }]) {
    const denied = apiHarness(user);
    assert.notEqual((await denied.read('learning&part=picker')).status, 200);
    assert.ok(!denied.calls.tables.includes('courses'));
  }
});

test('product curriculum reads run in three dependency stages instead of waiting for independent queries', async () => {
  const record = admin.id;
  const gates = new Map(), started = new Set();
  const fixtures = {
    cohorts: [{ id: 'cohort', course_id: record }],
    curriculum_weeks: [{ id: 'week', course_id: record }],
    curriculum_lessons: [{ id: 'lesson', week_id: 'week' }],
    edu_lesson_block_heads: [{ lesson_id: 'lesson' }],
  };
  const previous = process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED;
  process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED = 'true';
  const queryResult = table => { started.add(table); return new Promise(resolve => gates.set(table, () => resolve(null))); };
  const api = apiHarness(admin, null, fixtures, {}, undefined, queryResult);
  const read = api.read(`products&record=${record}&part=curriculum`);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  try {
    await tick();
    assert.deepEqual([...started].sort(), ['cohorts', 'curriculum_weeks']);
    gates.get('cohorts')(); gates.get('curriculum_weeks')(); await tick();
    assert.ok(started.has('edu_cohort_week_visibility'));
    assert.ok(started.has('curriculum_lessons'));
    assert.ok(!started.has('lesson_contents'));
    gates.get('edu_cohort_week_visibility')(); gates.get('curriculum_lessons')(); await tick();
    for (const table of ['edu_cohort_lesson_visibility', 'lesson_contents', 'edu_lesson_block_heads']) assert.ok(started.has(table), table);
    for (const release of gates.values()) release();
    const response = await read;
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.curriculum_lessons[0].has_blocks, true);
    assert.ok(api.calls.filters.some(filter => JSON.stringify(filter) === JSON.stringify(['edu_cohort_lesson_visibility', 'in', 'cohort_id', ['cohort']])));
    assert.ok(api.calls.filters.some(filter => JSON.stringify(filter) === JSON.stringify(['edu_lesson_block_heads', 'in', 'lesson_id', ['lesson']])));
  } finally {
    for (const release of gates.values()) release();
    await read;
    if (previous === undefined) delete process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED;
    else process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED = previous;
  }
});

test('parallel curriculum reads fail closed if a scoped dependency is unavailable', async () => {
  const fixtures = { cohorts: [{ id: 'cohort', course_id: admin.id }], curriculum_weeks: [{ id: 'week', course_id: admin.id }], curriculum_lessons: [{ id: 'lesson', week_id: 'week' }] };
  for (const part of ['curriculum', 'missions']) {
    for (const table of ['cohorts', 'curriculum_weeks', 'edu_cohort_week_visibility', 'curriculum_lessons', 'edu_cohort_lesson_visibility', part === 'missions' ? 'curriculum_missions' : 'lesson_contents']) {
      const api = apiHarness(admin, null, fixtures, {}, undefined, async current => current === table ? { message: 'synthetic query failure' } : null);
      const response = await api.read(`products&record=${admin.id}&part=${part}`);
      assert.equal(response.status, 500, table);
      assert.equal((await response.json()).data, undefined);
    }
  }
});

test('staff product reads enforce their product permission before querying product records', async () => {
  const staff = { ...admin, role: 'staff' };
  for (const permissions of [{}, { products: false }, { learning: true }]) {
    const api = apiHarness(staff, null, {}, permissions);
    assert.equal((await api.read('products')).status, 403);
    assert.deepEqual(api.calls.tables, ['site_settings']);
  }
  const allowed = apiHarness(staff, null, {}, { products: true });
  assert.equal((await allowed.read('products')).status, 200);
  assert.ok(allowed.calls.tables.includes('courses'));
});

test('curriculum archive API requires product permission, validates IDs and calls the reversible archive RPC', async () => {
  const courseId = '12345678-1234-1234-1234-123456789012';
  const itemId = '22222222-2222-2222-2222-222222222222';
  const body = { action: 'set-curriculum-archive', courseId, kind: 'lesson', id: itemId, archived: true };
  const allowed = apiHarness(admin);
  const response = await allowed.write(body);
  assert.equal(response.status, 200);
  assert.deepEqual(allowed.calls.rpcs, [['edu_set_curriculum_archive', { p_actor: admin.id, p_course: courseId, p_kind: 'lesson', p_id: itemId, p_archived: true, p_reassign_on_conflict: false }]]);

  const confirmedRestore = apiHarness(admin);
  const restoreResponse = await confirmedRestore.write({ ...body, kind: 'week', archived: false, reassignOnConflict: true });
  assert.equal(restoreResponse.status, 200);
  assert.equal(confirmedRestore.calls.rpcs[0][1].p_reassign_on_conflict, true);
  const invalidRestore = apiHarness(admin);
  assert.equal((await invalidRestore.write({ ...body, kind: 'week', archived: false, reassignOnConflict: 'yes' })).status, 400);
  assert.deepEqual(invalidRestore.calls.rpcs, []);

  const denied = apiHarness({ ...admin, role: 'staff' }, null, {}, { products: false });
  assert.equal((await denied.write(body)).status, 403);
  assert.deepEqual(denied.calls.rpcs, []);
  const invalid = apiHarness(admin);
  assert.equal((await invalid.write({ ...body, id: 'not-a-uuid' })).status, 400);
  assert.deepEqual(invalid.calls.rpcs, []);
  const foreignOrigin = apiHarness(admin);
  assert.equal((await foreignOrigin.write(body, 'https://attacker.example')).status, 403);
  assert.deepEqual(foreignOrigin.calls.rpcs, []);
});

test('curriculum archive API surfaces stale, parent-archived and missing-item conflicts safely', async () => {
  const body = { action: 'set-curriculum-archive', courseId: '12345678-1234-1234-1234-123456789012', kind: 'lesson', id: '22222222-2222-2222-2222-222222222222', archived: false };
  for (const [message, expected] of [['CURRICULUM_NOT_FOUND', 409], ['CURRICULUM_PARENT_ARCHIVED', 409], ['CURRICULUM_WEEK_NUMBER_IN_USE', 409], ['CURRICULUM_FORBIDDEN', 403]]) {
    const api = apiHarness(admin, null, {}, {}, { data: null, error: { message } });
    assert.equal((await api.write(body)).status, expected);
  }
});

test('the operating home still returns the full dashboard aggregate', async () => {
  const api = apiHarness(admin);
  assert.equal((await api.read('home')).status, 200);
  assert.equal(api.calls.summaries, 1);
  assert.equal(api.calls.auth, 1);
});

test('automatic week creation checks scope and request identity before assigning a number in the DB',async()=>{
 const body={action:'create-curriculum-week',courseId:admin.id,requestId:'22222222-2222-4222-8222-222222222222',title:' 새로운 주차 '};
 const api=apiHarness(admin);assert.equal((await api.write(body)).status,200);
 assert.deepEqual(api.calls.rpcs,[['edu_create_curriculum_week',{p_actor:admin.id,p_course:admin.id,p_request:body.requestId,p_title:'새로운 주차',p_goal:null}]]);
 const denied=apiHarness({...admin,role:'staff'});assert.equal((await denied.write(body)).status,403);assert.deepEqual(denied.calls.rpcs,[]);
 const invalid=apiHarness(admin);assert.equal((await invalid.write({...body,requestId:undefined})).status,400);assert.deepEqual(invalid.calls.rpcs,[]);
});

test('week restore only reassigns after explicit confirmation and exposes number collisions as conflicts',async()=>{
 const body={action:'set-curriculum-archive',courseId:admin.id,kind:'week',id:'22222222-2222-4222-8222-222222222222',archived:false};
 const api=apiHarness(admin);assert.equal((await api.write(body)).status,200);
 assert.deepEqual(api.calls.rpcs,[['edu_set_curriculum_archive',{p_actor:admin.id,p_course:admin.id,p_kind:'week',p_id:body.id,p_archived:false,p_reassign_on_conflict:false}]]);
 const confirmed=apiHarness(admin);assert.equal((await confirmed.write({...body,reassignOnConflict:true})).status,200);
 assert.equal(confirmed.calls.rpcs[0][1].p_reassign_on_conflict,true);
 const collision=apiHarness(admin,null,{}, {}, {data:null,error:{message:'CURRICULUM_WEEK_NUMBER_IN_USE'}});
 const response=await collision.write(body);assert.equal(response.status,409);assert.match((await response.json()).error,/주차 번호가 이미 사용 중/);
 assert.equal(collision.calls.rpcs[0][1].p_reassign_on_conflict,false);
 const invalid=apiHarness(admin);assert.equal((await invalid.write({...body,reassignOnConflict:'yes'})).status,400);assert.deepEqual(invalid.calls.rpcs,[]);
});
