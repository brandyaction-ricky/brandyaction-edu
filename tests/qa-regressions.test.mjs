import { questionContexts } from './helpers/question-learning-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { submissionReview } from './helpers/submission-review.mjs';
import { productVisibility } from './helpers/product-visibility.mjs';

function load(path, dependencies = {}) {
  const source = fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('exports', 'require', compiled)(exports, name => {
    if (name === 'next/server') return dependencies[name] || { after: () => assert.fail('unexpected background job') };
    if (name === '@/lib/bank-evidence-notice') return dependencies[name] || load('lib/bank-evidence-notice.ts');
    if (name === '@/lib/bank-deposit') return load('lib/bank-deposit.ts');
    if (name === '@/lib/bank-deposit-server') return load('lib/bank-deposit-server.ts');
    if (name === '@/lib/question-learning-context-server') return questionContexts; if (name === '@/lib/question-deletion-server') return { questionDeletionReady: async () => false }; if (name === '@/lib/cohort-curriculum-server') return { isLessonVisibleToCohort: async () => true }; if (name === '@/lib/cohort-curriculum-visibility') return { cohortLessonVisible: () => true, cohortWeekVisible: () => true }; if (name === '@/lib/alumni-access-server') return { assertParticipationOpen: async () => {} }; if (name === '@/lib/admin-order-list') return load('lib/admin-order-list.ts'); if (name === '@/lib/crm-purchase-contact') return load('lib/crm-purchase-contact.ts'); if (name === '@/lib/coupon-rules') return load('lib/coupon-rules.ts'); if (name === '@/lib/product-visibility') return productVisibility; if (name === '@/lib/member-directory') return load('lib/member-directory.ts'); if (name === '@/lib/submission-review') return submissionReview; if (name === '@/lib/public-platform-data') return { getPublicPlatformData: async () => ({ data: {}, pagination: null }), getPublicSupport: async () => ({}) }; if (name === '@/lib/public-platform-plan') return { PUBLIC_CACHE_TAG: 'test' }; if (name === '@/lib/member-platform-data') return { readMemberPlatformData: async () => ({}) }; if (name === 'next/cache') return { revalidateTag: () => {} }; if (!(name in dependencies)) throw Error(name); return dependencies[name]; });
  return exports;
}
const rules = load('lib/qa-rules.ts');
const platform = load('lib/platform.ts');
const { createMutationGate } = load('lib/mutation-gate.ts');

test('F-01 same-tick double submit executes once and shares the result', async () => {
  const gate = createMutationGate(); let calls = 0; let finish;
  const send = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  const first = gate({ action: 'save' }, send);
  const second = gate({ action: 'save' }, send);
  assert.equal(calls, 1); assert.equal(first, second);
  finish({ ok: true }); assert.deepEqual(await second, { ok: true });
});
test('F-01 failed intent reuses request ID; completed intent gets a new ID', async () => {
  const gate = createMutationGate(); const ids = [];
  await assert.rejects(gate({ action: 'question' }, async body => { ids.push(body.requestId); throw Error('network'); }));
  await gate({ action: 'question' }, async body => { ids.push(body.requestId); return 'ok'; });
  await gate({ action: 'question' }, async body => { ids.push(body.requestId); return 'ok'; });
  assert.equal(ids[0], ids[1]); assert.notEqual(ids[1], ids[2]);
});
test('F-01 a different simultaneous mutation is not reported as saved', async () => {
  const gate = createMutationGate(); let finish;
  const first = gate({ action: 'question' }, () => new Promise(resolve => { finish = resolve; }));
  await assert.rejects(gate({ action: 'profile' }, async () => 'wrong action'), /진행 중인 저장/);
  finish('ok'); await first;
});
test('F-02 reconciliation preserves an existing refund request ID', async () => {
  const id = crypto.randomUUID();
  const result = await createMutationGate()({ action: 'refund', requestId: id }, async body => body);
  assert.equal(result.requestId, id);
});
test('F-03 no admin screen downloads raw journey events', () => {
  for (const tables of Object.values(rules.adminTables)) assert.equal(tables.includes('customer_journey_events'), false);
  assert.deepEqual(rules.adminTables.analytics, []);
  assert.deepEqual(rules.adminTables.banners, ['site_banners']);
  assert.deepEqual(rules.adminTables.articles, ['articles', 'article_categories', 'site_settings']);
});
test('admin list APIs only load screen dependencies and lightweight relation fields', () => {
  assert.deepEqual(rules.adminTables.questions, ['edu_questions']);
  assert.equal(rules.adminSelectColumns('questions', 'edu_questions'), 'id,user_id,course_id,lesson_id,learning_context,title,content,answer,status,is_archived,created_at,updated_at,profiles(id,full_name,email),courses(id,title)');
  process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED='true';
  try { assert.match(rules.adminSelectColumns('questions', 'edu_questions'), /,image_id$/); } finally { delete process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED; }
  assert.equal(rules.adminSelectColumns('orders', 'courses'), 'id,title,status,category,list_price,archived_at,display_order,created_at,updated_at');
  assert.equal(rules.adminSelectColumns('orders', 'orders'), 'id,order_number,user_id,status,subtotal,discount_amount,total_amount,entry_src,is_test_order,customer_name,customer_email,customer_phone,created_at');
  assert.equal(rules.adminSelectColumns('orders', 'order_items'), 'id,order_id,course_id,cohort_id,item_name,unit_price');
  assert.equal(rules.adminSelectColumns('orders', 'enrollments'), 'id,order_item_id,course_id,status,created_at,access_ends_at,revoked_at');
  assert.equal(rules.adminSelectColumns('products', 'courses'), '*');
});
test('F-04 status reflects expired recruitment, ended operation, scheduled start and override', () => {
  const now = Date.parse('2026-09-11T00:00:00Z');
  assert.equal(rules.cohortStatus({ status: 'recruiting', recruitment_end_at: '2026-09-03' }, now), 'closed');
  assert.equal(rules.cohortStatus({ status: 'in_progress', operation_end_at: '2026-08-23' }, now), 'completed');
  assert.equal(rules.cohortStatus({ status: 'recruiting', recruitment_start_at: '2026-10-01' }, now), 'upcoming');
  assert.equal(rules.cohortStatus({ status: 'cancelled', operation_start_at: '2026-09-01' }, now), 'cancelled');
});
test('F-06 database errors distinguish duplicate, constraint and reference failures', () => {
  assert.match(rules.databaseMessage('23505'), /이미 사용/);
  assert.match(rules.databaseMessage('23514'), /허용 범위/);
  assert.match(rules.databaseMessage('23503'), /연결된/);
});
test('F-07 cohort dates supply an explicit learning period fallback', () => {
  assert.match(rules.cohortPeriod({ operation_start_at: '2026-10-01', operation_end_at: '2026-10-31' }), /2026/);
  assert.equal(rules.cohortPeriod(), '일정 추후 안내');
});
test('F-08 absent URLs never become /undefined or /null requests', () => {
  for (const value of [undefined, null, '', 'undefined', 'null', 'QA text', '//evil.example']) assert.equal(platform.safeUrl(value), '');
  assert.equal(platform.safeUrl('/classes'), '/classes');
});
test('F-09 phone validation rejects alphabetic input instead of erasing it', () => {
  for (const value of ['abc', '010abc12345678', '123', '+1 1234567890']) assert.throws(() => rules.phoneNumber(value));
  assert.equal(rules.phoneNumber('010-1234-5678'), '01012345678');
  assert.equal(rules.phoneNumber('02-123-4567'), '021234567');
  assert.equal(rules.phoneNumber(''), null);
  assert.throws(() => rules.phoneNumber('', true));
});
test('F-10 all reported status and discount codes are translated', () => {
  for (const value of ['suspended', 'open', 'answered', 'fixed', 'percentage', 'hidden']) assert.notEqual(platform.labels[value], value);
});
test('F-12 only our bucket URLs normalize to portable storage keys', () => {
  assert.equal(rules.assetPath('https://db.example/storage/v1/object/public/course-assets/edu/test.png', 'https://db.example'), 'edu/test.png');
  assert.equal(rules.assetPath('https://other.example/test.png', 'https://db.example'), 'https://other.example/test.png');
});
test('F-15 image validation rejects text, traversal and script URLs', () => {
  for (const value of ['QA-테스트 후기', 'javascript:alert(1)', 'site/../../secret.png', 'https://user:pass@host/x']) assert.equal(rules.validImage(value), false);
  for (const value of ['edu/test.png', 'site/banners/test.webp', 'https://cdn.example/image']) assert.equal(rules.validImage(value), true);
});

function handler(user, database, overrides = {}) {
  return load('app/api/platform/route.ts', {
    ...overrides,
    '@/lib/server-auth': { getAuthenticatedUser: async () => user },
    '@/lib/supabase/admin': { createAdminClient: () => database },
    '@/lib/supabase/server': { createClient: async () => database },
    '@/lib/platform': platform, '@/lib/platform-rules': load('lib/platform-rules.ts'), '@/lib/qa-rules': rules,
    '@/lib/product-metadata': load('lib/product-metadata.ts', { './platform': platform, './product-conversion': load('lib/product-conversion.ts'), './product-html-document': load('lib/product-html-document.ts') }),
    '@/lib/edu-settings': { getEduSettings: async () => ({ operations: {} }) },
    '@/lib/mission-quiz': {}, '@/lib/legal-policies': { POLICY_VERSION: 'test' },
    '@/lib/operator-permissions': { getOperatorUser: async () => user?.role === 'admin' ? user : null, permissionsFor: async value => ({ products: value?.role === 'admin', members: value?.role === 'admin', orders: value?.role === 'admin', content: value?.role === 'admin', marketing: value?.role === 'admin' }), sectionScopes: { cohorts: 'products', testimonials: 'content', products: 'products', reviews: 'members', weeks: 'products', learning: 'products' } },
    '@/lib/crm-delivery': { crmDeliveryState: () => ({ enabled: false, configured: false }) },
    '@/lib/crm-sms-settings': { loadSmsSettings: async () => ({}), registeredSmsNumbers: () => ({ senders: [], optouts: [] }) },
  });
}
const request = body => new Request('https://example.com/api/platform', { method: 'POST', headers: { origin: 'https://example.com', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const admin = { id: crypto.randomUUID(), role: 'admin' };
test('generic review save shares the checklist contract and preserves conflict codes', async () => {
  const calls = [];
  const h = handler(admin, { rpc: async (name, params) => { calls.push({ name, params }); return { error: { code: 'PT409' } }; } });
  const response = await h.POST(request({ action: 'save', section: 'reviews', id: crypto.randomUUID(), values: { status: 'approved', reviewer_feedback: '검토' }, reviewMode: 'single', reviewChecks: submissionReview.emptyReviewChecks() }));
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'REVIEW_CONFLICT');
  assert.equal(calls.length, 1); assert.equal(calls[0].name, 'review_mission_submissions_with_checks'); assert.equal(calls[0].params.p_actor, admin.id);
});
test('F-06/F-09/F-15 invalid capacity, phone and image are rejected before DB writes', async () => {
  const h = handler(admin, { from: () => { throw Error('must not write'); } });
  for (const body of [
    { action: 'save', section: 'cohorts', id: crypto.randomUUID(), values: { capacity: 0 } },
    { action: 'save', section: 'testimonials', values: { title: 'QA', reviewer_name: 'QA', video_url: 'https://example.com/v', thumbnail_url: 'QA title' } },
    { action: 'profile', name: 'QA', phone: 'abc' },
  ]) assert.equal((await h.POST(request(body))).status, 400);
});
test('F-02 archive cannot be invoked by a member', async () => {
  const h = handler({ ...admin, role: 'student' }, {});
  assert.equal((await h.POST(request({ action: 'archive', section: 'banners', ids: [crypto.randomUUID()] }))).status, 403);
});
test('member administration exposes explicit roles and protects deletion', async () => {
  const customer = platform.sections.find(section => section.key === 'customers');
  assert.deepEqual(customer.fields.find(field => field.key === 'role').options, ['student', 'staff', 'admin']);
  const memberId = crypto.randomUUID();
  const calls = [];
  const db = { async rpc(name, values) { calls.push([name, values]); return { data: true, error: null }; } };
  assert.equal((await handler({ ...admin, role: 'student' }, db).POST(request({ action: 'delete-member', id: memberId }))).status, 403);
  assert.equal((await handler(admin, db).POST(request({ action: 'delete-member', id: admin.id }))).status, 400);
  assert.equal((await handler(admin, db).POST(request({ action: 'delete-member', id: memberId }))).status, 200);
  assert.deepEqual(calls[0], ['edu_request_member_erasure', { p_actor: admin.id, p_member: memberId, p_environment: process.env.NEXT_PUBLIC_APP_ENV === 'production' ? 'production' : 'dev' }]);
});
test('customer catalog removes unrelated lower management panels', () => {
  const source = fs.readFileSync(new URL('../app/ui/final/admin-catalog.tsx', import.meta.url), 'utf8');
  assert.match(source, /\["products", "banners", "customers", "tags", "coupons", "questions"\]/);
  assert.match(source, /tools && s\.key !== "customers"/);
  assert.doesNotMatch(source, /s\.key === "customers" && <div className="row mt24"><Link className="btn" href="\/admin\/members"/);
});
test('article banner rejects deceptive non-YouTube URLs before writing', async () => {
  const h = handler(admin, { from: () => { throw Error('must not write'); } });
  const response = await h.POST(request({ action: 'article-banner', value: { title: '무료 영상', videos: [{ title: '위장 주소', url: 'https://evil.example/?next=youtube.com' }] } }));
  assert.equal(response.status, 400);
});
test('article category fields and server actions use the shared category table', () => {
  const article = platform.sections.find(section => section.key === 'articles');
  assert.equal(article.fields.find(field => field.key === 'category_id').type, 'article-category');
  const source = fs.readFileSync(new URL('../app/api/platform/route.ts', import.meta.url), 'utf8');
  assert.match(source, /article-category-save/);
  assert.match(source, /사용 중인 카테고리는 삭제할 수 없습니다/);
});
test('F-14 public product review projection excludes member and order identifiers', () => {
  const source = fs.readFileSync(new URL('../lib/public-platform-data.ts', import.meta.url), 'utf8');
  assert.ok(!source.includes("from('reviews')"));
  const api = fs.readFileSync(new URL('../lib/product-reviews-server.ts', import.meta.url), 'utf8');
  const projection = api.match(/const publicColumns = '([^']+)'/)?.[1];
  assert.ok(api.includes('maskReviewContacts(String(review.body'));
  assert.ok(projection?.includes('author_name'));
  for (const key of ['user_id', 'order_id', 'cohort_id', '*']) assert.equal(projection.includes(key), false);
});

test('curriculum visibility update matches the observed revision and cannot restore deleted rows', async () => {
 const id=crypto.randomUUID(),timestamp='2026-09-30T01:00:00.123Z',calls=[];
 const query={update(values){calls.push(['values',values]);return this;},eq(...args){calls.push(['eq',...args]);return this;},is(...args){calls.push(['is',...args]);return this;},select(){return this;},single:async()=>({error:{code:'PGRST116'}})};
 for(const section of ['weeks','learning']){
  const response=await handler(admin,{from:()=>query}).POST(request({action:'save',section,id,expectedUpdatedAt:timestamp,values:{is_published:true}}));
  assert.equal(response.status,409);assert.match((await response.json()).error,/최신 공개 범위/);
 }
 assert.ok(calls.some(row=>row[0]==='eq' && row[1]==='updated_at' && row[2]===timestamp));
 assert.ok(calls.some(row=>row[0]==='is' && row[1]==='archived_at' && row[2]===null));
});
test('guarded publication validates input and retains operator permissions',async()=>{
 const h=handler(admin,{from:()=>{throw Error('must not query');}});
 const base={action:'save',section:'learning',id:crypto.randomUUID(),expectedUpdatedAt:'2026-09-30T01:00:00Z',values:{is_published:true}};
 for(const body of [{...base,expectedUpdatedAt:''},{...base,values:{is_published:true,day_number:8}},{...base,section:'products'}])assert.equal((await h.POST(request(body))).status,400);
 assert.equal((await handler({...admin,role:'student'},{}).POST(request(base))).status,403);
});

test('bank API validates evidence, drops hidden fields and binds the operation to the signed-in operator', async () => {
  const member = {id: crypto.randomUUID(),role:'member',email:'student@example.invalid'};
  const orderId=crypto.randomUUID(), cohortId=crypto.randomUUID(), calls=[];
  const db={
    from(table){
      assert.equal(table,'cohorts');
      return {select(){return this;},eq(){return this;},async single(){return {data:{
        id:cohortId,price:1950000,recruitment_end_at:'2099-12-31T00:00:00Z',course_id:'course',
        courses:{id:'course',category:'paid_class',status:'published',description:'상품 상세',duration_label:'6주',schedule_label:'월요일'},
      }};}};
    },
    async rpc(name,args){calls.push({name,args});return {data:{bank:true,orderId}};},
  };
  const {POST}=handler(member,db);
  const order={action:'order',cohortId,agreed:true,name:'가상',phone:'01000000000',amount:1950000};
  const apply=(kind,evidence)=>POST(request({...order,bank:{depositor:'입금자',kind,evidence}}));
  for(const [kind,data] of [['personal',{phone:'000'}],['business',{registration:'1234567890'}],['invoice',{}],['toString',{}]]){
    assert.equal((await apply(kind,data)).status,400);
  }
  const confirm={action:'bank-manage',operation:'confirm',orderId,amount:order.amount,actor:admin.id};
  assert.equal((await POST(request(confirm))).status,403);
  assert.equal(calls.length,0);
  assert.equal((await apply('personal',{phone:'010-0000-0000',registration:'1234567891'})).status,200);
  assert.equal(calls[0].name,'edu_bank_checkout');
  assert.equal(calls[0].args.p_user_id,member.id);
  assert.deepEqual(calls[0].args.p_bank.evidence,{phone:'01000000000'});
  const deferred = [], notified = [];
  const operator = handler(admin,db,{
    'next/server': {after: fn => deferred.push(fn)},
    '@/lib/bank-evidence-notice': {notifyBankEvidence: (client,id) => { assert.equal(client,db); notified.push(id); }},
  });
  assert.equal((await operator.POST(request({...confirm,actor:member.id}))).status,200);
  assert.equal(deferred.length,1);
  assert.deepEqual(notified,[]);
  await deferred[0]();
  assert.deepEqual(notified,[orderId]);
  assert.equal((await operator.POST(request({...confirm,operation:'issue'}))).status,200);
  assert.equal(deferred.length,1);
  assert.equal(calls[1].name,'edu_bank_manage');
  assert.equal(calls[1].args.p_actor,admin.id);
});

test('bank evidence read never requests another student or legacy order', async () => {
  const {attachBankDetails}=load('lib/bank-deposit-server.ts');
  const orders=['a','b','c'].map((id,i)=>({id,user_id:i===1?'other':'self',order_number:i===2?'BAE-1':'BAE-BANK-'+id}));
  const db={from(table){
    assert.equal(table,'edu_bank_deposits');
    return {select(){return this;},in(key,ids){assert.deepEqual(ids,['a']);return {data:[{order_id:'a',kind:'personal'}]};}};
  }};
  await attachBankDetails(db,orders,'self');
  assert.deepEqual(orders.map(o=>!!o.bank),[true,false,false]);
});
