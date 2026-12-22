import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as parse5 from 'parse5';

// 전체 공개 수업 질문 → BrandyAction OS (2026-12-22): private questions, people and contacts must never be in the answer.
function load(path, modules = {}, env = {}) {
  const exports = {};
  new Function('exports', 'require', 'process', ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)
    (exports, name => { assert.ok(modules[name], name); return modules[name]; }, { env });
  return exports;
}
const lib = load('../lib/question-export.ts');
const articles = load('../lib/os-articles.ts', { 'node:crypto': crypto, parse5 });
const SECRET = 's'.repeat(40);
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function fakeDb(tables) {
  return { from(table) {
    let rows = tables[table]; const seen = [];
    const run = () => ({ data: rows, error: null });
    const b = { select: () => b, order: () => b, eq: (k, v) => (seen.push(k), rows = rows.filter(r => r[k] === v), b), is: (k, v) => (rows = rows.filter(r => (r[k] ?? null) === v), b),
      not: (k, _op, v) => (rows = rows.filter(r => (r[k] ?? null) !== v), b), in: (k, vs) => (rows = rows.filter(r => vs.includes(r[k])), b),
      range: (from, to) => (rows = rows.slice(from, to + 1), b), then: (ok, no) => Promise.resolve(run()).then(ok, no) };
    return b;
  } };
}
const q = (n, extra = {}) => ({ id: id(n), user_id: 'u1', title: '첫 고객이 안 와요', content: '홍길동입니다. 010-1234-5678로 연락 주세요', answer: '답', learning_context: '3주차 · 상세페이지', image_id: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', visibility: 'cohort', category: 'learning', is_archived: false, deleted_at: null, cohort: { name: '7기' }, ...extra });
const tables = { edu_questions: [q(1), q(2, { visibility: 'private' }), q(3, { is_archived: true }), q(4, { deleted_at: 'x' }), q(5, { answer: null }), q(6, { category: 'payment' })],
  edu_question_answers: [{ question_id: id(1), actor_id: 'm1', author_name: '김멘토', source: 'operator', content: '길동님, https://smartstore.naver.com/myshop 를 보면' },
    { question_id: id(1), actor_id: 'u1', author_name: '홍길동', source: 'learner', content: '김멘토님 감사합니다' }],
  profiles: [{ id: 'u1', full_name: '홍길동' }, { id: 'm1', full_name: '김멘토' }] };
const route = load('../app/api/integrations/brandy-os/questions/route.ts', { '@/lib/os-articles': articles, '@/lib/question-export': lib,
  '@/lib/supabase/admin': { createAdminClient: () => fakeDb(tables) } }, { EDU_OS_LINKS_SECRET: SECRET });
const get = (query = '', headers = { authorization: `Bearer ${SECRET}` }) => route.GET(new Request(`https://edu.test/api/integrations/brandy-os/questions${query}`, { headers }));

test('contacts, links, accounts and the thread people are taken out; dates and everyday words stay', () => {
  const out = lib.maskPersonal('홍길동이에요. hong@shop.co.kr / 02-123-4567 / @my_shop / instagram.com/my.shop 에 2026-12-22 올렸고 사업자 123-45-67890. 길동님께도 길동무처럼', ['홍길동']);
  assert.equal(out, '수강생이에요. (이메일) / (전화번호) / (계정) / (링크) 에 2026-12-22 올렸고 사업자 (번호). 수강생님께도 길동무처럼');
});

test('only 전체 공개 · 수업 · answered · live questions leave, listed and one by one', async () => {
  assert.deepEqual((await (await get()).json()).data.items, [{ id: id(1), updatedAt: '2026-12-02T00:00:00Z' }]);
  const response = await get(`?ids=${[1, 2, 3, 4, 5, 6].map(id).join(',')}`), { data } = await response.json();
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(data.items.length, 1);
  assert.deepEqual(data.items[0].thread.map(t => t.from), ['mentor', 'learner']);
  assert.equal(data.items[0].cohort, '7기');
  assert.doesNotMatch(JSON.stringify(data), /길동|김멘토|1234|smartstore|"u1"|"m1"|user_id/);
});

test('server to server only, with the key; a malformed list is refused', async () => {
  assert.equal((await get('', {})).status, 401);
  assert.equal((await get('', { authorization: `Bearer ${'x'.repeat(40)}` })).status, 401);
  assert.equal((await get('', { authorization: `Bearer ${SECRET}`, origin: 'https://evil.test' })).status, 403);
  assert.equal((await get('?ids=1;drop')).status, 422);
  assert.equal((await get(`?ids=${Array.from({ length: 21 }, (_, n) => id(n)).join(',')}`)).status, 422);
});
