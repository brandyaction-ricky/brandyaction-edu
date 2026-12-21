import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createHash, randomUUID } from 'node:crypto';
function load(path, modules = {}, env = {}) {
  const exports = {};
  new Function(
    'exports',
    'require',
    'process',
    ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(
    exports,
    (name) => {
      assert.ok(modules[name], name);
      return modules[name];
    },
    { env },
  );
  return exports;
}
const server = load('../lib/conversion-review-server.ts', { 'node:crypto': { createHash } }),
  rules = load('../lib/recruitment-rooms.ts');
const actor = randomUUID();
function mock({ allowed = true, enabled = true, duplicate = false } = {}) {
  const rows = new Map(),
    calls = [];
  const route = load(
    '../app/api/conversion/announcements/route.ts',
    {
      '@/lib/conversion-review-server': server,
      '@/lib/recruitment-rooms': rules,
      '@/lib/operator-permissions': {
        getOperatorUser: async (scope) => {
          assert.equal(scope, 'marketing');
          return { id: actor, permissions: { products: allowed } };
        },
      },
      '@/lib/supabase/admin': {
        createAdminClient: () => ({
          from(table) {
            assert.equal(table, 'edu_recruitment_announcements');
            calls.push(table);
            return {
              select() {
                return this;
              },
              eq(k, v) {
                assert.equal(k, 'period_id');
                this.key = v;
                return this;
              },
              limit() {
                return this;
              },
              order() {
                return this;
              },
              maybeSingle() {
                return { data: rows.get(this.key) };
              },
              insert(row) {
                this.row = row;
                return this;
              },
              single() {
                if (duplicate) return { error: { code: '23505' } };
                rows.set(this.row.period_id, this.row);
                return { data: this.row };
              },
            };
          },
        }),
      },
    },
    enabled ? { EDU_CONVERSION_REVIEW_ENABLED: 'true' } : {},
  );
  const url = 'https://site.test/api/conversion/announcements';
  const post = (data = {}, origin = 'https://site.test') =>
    route.POST(
      new Request(url, {
        method: 'POST',
        headers: { origin },
        body: JSON.stringify({ period: 'sample-7', expected_version: 0, body: 'test', ...data }),
      }),
    );
  return { post, rows, calls, get: (period) => route.GET(new Request(url + '?period=' + period)) };
}
test('announcements require marketing and product access, correct origin and valid input', async () => {
  for (const [config, status] of [
    [{ allowed: false }, 403],
    [{ enabled: false }, 404],
  ]) {
    const h = mock(config);
    assert.equal((await h.get('sample-7')).status, status);
    assert.equal((await h.post()).status, status);
    assert.equal(h.calls.length, 0);
  }
  const h = mock();
  assert.equal((await h.post({}, 'https://else.test')).status, 403);
  for (const data of [{ period: '!' }, { body: ' ' }, { body: 'a'.repeat(6001) }])
    assert.equal((await h.post(data)).status, 400);
  assert.equal(h.calls.length, 0);
});
test('operator identity, exact period isolation, stale edits and concurrent insert conflicts', async () => {
  const h = mock();
  assert.equal((await h.post({ created_by: 'forged' })).status, 200);
  assert.equal(h.rows.get('sample-7').created_by, actor);
  assert.equal((await (await h.get('sample-6')).json()).draft, undefined);
  assert.equal((await h.post()).status, 409);
  assert.equal((await h.post({ expected_version: 1, body: 'edited' })).status, 200);
  const result = await h.get('sample-7');
  assert.match(result.headers.get('cache-control'), /no-store/);
  assert.equal((await result.json()).draft.body, 'edited');
  assert.equal((await mock({ duplicate: true }).post()).status, 409);
});
