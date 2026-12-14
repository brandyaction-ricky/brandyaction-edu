import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as parse5 from 'parse5';

function load(path, modules = {}, env = {}) {
  const exports = {};
  new Function('exports', 'require', 'process', ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)
    (exports, name => { assert.ok(modules[name], name); return modules[name]; }, { env });
  return exports;
}
const SECRET = 'k'.repeat(40);
const lib = load('../lib/os-articles.ts', { 'node:crypto': crypto, parse5 }, { EDU_OS_ARTICLE_SECRET: SECRET });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body')]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpg-body')]);
const SOURCE = 'os-col-1a2b3c4d-5e6f-7a8b-9c0d-112233445566-c1';
const column = (extra = {}) => ({ slug: 'marketing-basics', title: '마케팅 기본기', excerpt: '요약 한 줄', category: '칼럼',
  html: '<div class="col-wrap"><article class="ba-article"><h1>마케팅 기본기</h1><figure><img src="myin-image:img-hero" alt="대표"></figure><p>본문</p></article></div>',
  jsonLd: [{ '@context': 'https://schema.org', '@type': 'Article', headline: '마케팅 기본기', image: 'myin-image:img-hero' }],
  images: [{ key: 'img-hero', mime: 'image/jpeg', base64: JPG.toString('base64') }], coverKey: 'img-hero', ...extra });

test('only the OS key is let in: 503 when EDU has no key, 403 from a browser, 401 for a wrong key', () => {
  const headers = (h) => new Headers(h);
  assert.throws(() => lib.checkOsArticleAuth(headers({ authorization: `Bearer ${SECRET}` }), ''), e => e.status === 503);
  assert.throws(() => lib.checkOsArticleAuth(headers({ authorization: `Bearer ${SECRET}` }), 'short'), e => e.status === 503);
  assert.throws(() => lib.checkOsArticleAuth(headers({ authorization: `Bearer ${SECRET}`, origin: 'https://evil.test' }), SECRET), e => e.status === 403);
  assert.throws(() => lib.checkOsArticleAuth(headers({ authorization: 'Bearer nope' }), SECRET), e => e.status === 401);
  assert.throws(() => lib.checkOsArticleAuth(headers({}), SECRET), e => e.status === 401);
  lib.checkOsArticleAuth(headers({ authorization: `Bearer ${SECRET}` }), SECRET);
  assert.equal(lib.parseSourceId(SOURCE), SOURCE);
  for (const bad of ['short', 'UPPER-case-id', '../etc/passwd', 'a'.repeat(81), undefined]) assert.throws(() => lib.parseSourceId(bad), e => e.status === 422);
});

test('the column body is checked like MYIN: slug, sizes, real image bytes, every myin-image key present', () => {
  const ok = lib.parseOsArticle(column());
  assert.equal(ok.slug, 'marketing-basics'); assert.equal(ok.images[0].ext, 'jpg'); assert.equal(ok.coverKey, 'img-hero');
  assert.deepEqual(lib.parseOsArticle(column({ jsonLd: { '@type': 'Article' } })).jsonLd, [{ '@type': 'Article' }], 'one object is taken as a list of one');
  const bad = [
    column({ slug: 'Bad Slug' }), column({ title: '' }), column({ html: '' }), column({ html: 'x'.repeat(201 * 1024) }), column({ category: undefined }),
    column({ images: [{ key: 'img-hero', mime: 'image/gif', base64: 'R0lG' }] }),
    column({ images: [{ key: 'img-hero', mime: 'image/png', base64: JPG.toString('base64') }] }),
    column({ images: [{ key: 'img-hero', mime: 'image/jpeg', base64: '!!!' }] }),
    column({ images: [{ key: 'a', mime: 'image/png', base64: PNG.toString('base64') }, { key: 'a', mime: 'image/png', base64: PNG.toString('base64') }] }),
    column({ coverKey: 'missing' }), column({ images: [], coverKey: null }), column({ jsonLd: ['x'] }), [], null,
  ];
  for (const body of bad) assert.throws(() => lib.parseOsArticle(body), e => e.status === 422, JSON.stringify(body)?.slice(0, 80));
});

test('a too large or broken request is refused before parsing', async () => {
  const req = (body, headers = {}) => new Request('https://edu.test/x', { method: 'PUT', body, headers });
  await assert.rejects(lib.readOsBody(req('x', { 'content-length': String(5 * 1024 * 1024) })), e => e.status === 413);
  await assert.rejects(lib.readOsBody(req('a'.repeat(4 * 1024 * 1024 + 1))), e => e.status === 413);
  await assert.rejects(lib.readOsBody(req('{nope')), e => e.status === 422);
  assert.deepEqual(await lib.readOsBody(req('{"published":true}')), { published: true });
});

test('readers get allow-listed markup: no script, handlers, styles, js links or foreign frames; diagrams and 목차 stay', () => {
  const out = lib.sanitizeColumnHtml(`<nav class="col-toc"><a href="#s1">목차</a></nav><h2 id="s1" onclick="x()" style="color:red">제목</h2>
    <script>alert(1)</script><style>p{}</style><p>a &lt; b <a href="javascript:alert(1)">bad</a> <a href="https://myin.test/x">ok</a></p>
    <img src="http://insecure.test/a.png"><img src="https://cdn.test/a.png" onerror="x()" alt='a"b'>
    <iframe src="https://www.youtube.com/embed/abc123" allowfullscreen></iframe><iframe src="https://evil.test/embed/x"></iframe>
    <svg viewBox="0 0 640 200" role="img" aria-label="도식"><rect x="1" y="1" width="10" height="10" fill="#0D1531"/><text x="5" y="5">글자</text><foreignObject><p>x</p></foreignObject></svg>
    <font color="red">감싼 글</font><textarea>숨김</textarea><!-- comment -->`);
  for (const gone of ['<script', 'alert(1)', '<style', 'onclick', 'onerror', 'style=', 'javascript:', 'insecure.test', 'evil.test', '<font', '숨김', 'comment', 'foreignObject'])
    assert.ok(!out.includes(gone), gone);
  for (const kept of ['<a href="#s1">목차</a>', '<h2 id="s1">제목</h2>', 'a &lt; b', '<a>bad</a>', '<a href="https://myin.test/x" target="_blank" rel="noopener noreferrer">ok</a>',
    '<img src="https://cdn.test/a.png" alt="a&quot;b">', '<iframe src="https://www.youtube.com/embed/abc123" allowfullscreen=""></iframe>',
    '<svg viewBox="0 0 640 200" role="img" aria-label="도식">', '<rect x="1" y="1" width="10" height="10" fill="#0D1531"></rect>', '<text x="5" y="5">글자</text>', '감싼 글'])
    assert.ok(out.includes(kept), `${kept}\n${out}`);
  assert.deepEqual(lib.columnTree('<table>\n <tr> <td>a</td> </tr></table><p onclick="x">t</p>'),
    [['table', {}, [['tbody', {}, [['tr', {}, [['td', {}, ['a']]]]]]]], ['p', {}, ['t']]], 'the page gets plain data; table whitespace is dropped');
});

// In-memory articles table + bucket behind the few supabase-js calls lib/os-articles-server.ts makes.
function fakeDb(rows = [], categories = [{ id: 'cat-1', name: '칼럼' }]) {
  const stored = {};
  let n = 0;
  return { rows, stored,
    storage: { from: bucket => ({ upload: async (path, data, opts) => { stored[`${bucket}/${path}`] = { data, opts }; return { error: null }; },
      getPublicUrl: path => ({ data: { publicUrl: `https://sb.test/storage/v1/object/public/${bucket}/${path}` } }) }) },
    from(table) {
      let op = 'select', payload; const filters = [];
      const pick = r => ({ id: r.id, slug: r.slug, status: r.status, published_at: r.published_at, os_source_id: r.os_source_id ?? null });
      const run = () => {
        if (table === 'article_categories') return { data: categories.find(c => filters.every(([k, v]) => c[k] === v)) ?? null, error: null };
        if (op === 'insert') {
          if (rows.some(r => r.slug === payload.slug)) return { data: null, error: { code: '23505' } };
          const row = { id: `art-${++n}`, published_at: null, ...payload }; rows.push(row); return { data: pick(row), error: null };
        }
        const hit = rows.filter(r => filters.every(([k, v]) => r[k] === v));
        if (op === 'update') {
          if (payload.slug && rows.some(r => r.slug === payload.slug && !hit.includes(r))) return { data: null, error: { code: '23505' } };
          hit.forEach(r => Object.assign(r, payload));
        }
        return { data: hit[0] ? pick(hit[0]) : null, error: null };
      };
      const b = { select: () => b, limit: () => b, eq: (k, v) => (filters.push([k, v]), b), insert: p => (op = 'insert', payload = p, b),
        update: p => (op = 'update', payload = p, b), single: async () => run(), maybeSingle: async () => run() };
      return b;
    } };
}
function routes(db, secret = SECRET) {
  const libWithKey = load('../lib/os-articles.ts', { 'node:crypto': crypto, parse5 }, { EDU_OS_ARTICLE_SECRET: secret });
  const server = load('../lib/os-articles-server.ts', { '@/lib/supabase/admin': { createAdminClient: () => db }, '@/lib/os-articles': libWithKey }, {});
  const mods = { '@/lib/os-articles': libWithKey, '@/lib/os-articles-server': server };
  return { put: load('../app/api/integrations/brandy-os/articles/[sourceId]/route.ts', mods).PUT,
    publish: load('../app/api/integrations/brandy-os/articles/[sourceId]/publish/route.ts', mods).POST };
}
const call = async (handler, body, { source = SOURCE, key = SECRET } = {}) => {
  const response = await handler(new Request(`https://brandyaction-edu.com/api/integrations/brandy-os/articles/${source}`, { method: 'PUT',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ sourceId: source }) });
  assert.match(response.headers.get('cache-control'), /no-store/);
  return { status: response.status, json: await response.json() };
};

test('PUT stores a draft with its images, re-sends update the same article, and publish answers the contract', async () => {
  const db = fakeDb(), { put, publish } = routes(db);
  const first = await call(put, column());
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.data, { id: 'art-1', slug: 'marketing-basics', status: 'draft', url: 'https://brandyaction-edu.com/articles/marketing-basics', publishedAt: null });
  const row = db.rows[0], path = Object.keys(db.stored)[0];
  assert.match(path, new RegExp(`^article-assets/os/${SOURCE}/[0-9a-f]{32}\\.jpg$`));
  assert.equal(db.stored[path].opts.contentType, 'image/jpeg');
  const url = `https://sb.test/storage/v1/object/public/${path}`;
  assert.equal(row.os_source_id, SOURCE); assert.equal(row.category_id, 'cat-1'); assert.equal(row.content_type, 'column'); assert.equal(row.cover_image_path, url);
  assert.equal(row.summary, '요약 한 줄');
  assert.equal(row.content_blocks.length, 1); assert.equal(row.content_blocks[0].type, 'html');
  assert.ok(row.content_blocks[0].html.includes(`<img src="${url}" alt="대표">`)); assert.ok(!row.content_blocks[0].html.includes('myin-image:'));
  assert.equal(row.content_blocks[0].jsonLd[0].image, url);

  assert.equal((await call(publish, { published: 'yes' })).status, 422);
  const live = await call(publish, { published: true });
  assert.equal(live.json.data.status, 'published'); assert.ok(live.json.data.publishedAt);
  const date = row.published_at;
  assert.equal((await call(publish, { published: true })).json.data.publishedAt, date, 'publishing again keeps the first date');

  const again = await call(put, column({ title: '마케팅 기본기 (고침)', html: '<p>새 본문</p>', images: [], coverKey: null, jsonLd: [] }));
  assert.equal(again.json.data.id, 'art-1'); assert.equal(again.json.data.status, 'published', 'a re-send leaves a published column published');
  assert.equal(db.rows.length, 1); assert.equal(row.title, '마케팅 기본기 (고침)'); assert.equal(row.cover_image_path, null); assert.equal(row.content_blocks[0].html, '<p>새 본문</p>');

  const off = await call(publish, { published: false });
  assert.deepEqual([off.json.data.status, off.json.data.publishedAt], ['draft', null]);
});

test('errors follow the contract: 401 key, 404 not sent, 409 slug taken, 422 body, 503 not configured or database down', async () => {
  const db = fakeDb([{ id: 'own-1', slug: 'taken-slug', status: 'published', published_at: 'p', os_source_id: null }]);
  const { put, publish } = routes(db);
  assert.equal((await call(put, column(), { key: 'w'.repeat(40) })).status, 401);
  assert.equal((await call(publish, { published: true })).status, 404);
  const taken = await call(put, column({ slug: 'taken-slug' }));
  assert.equal(taken.status, 409); assert.match(taken.json.message, /slug/);
  assert.equal((await call(put, column({ slug: 'x' }))).status, 422);
  assert.equal((await call(put, column(), { source: 'BAD' })).status, 422);
  assert.equal((await call(routes(db, '').put, column())).status, 503);
  const broken = { ...fakeDb(), from: () => { throw Object.assign(new Error('relation missing'), { code: '42703' }); } };
  const down = await call(routes(broken).put, column());
  assert.equal(down.status, 503); assert.ok(!down.json.message.includes('42703'), 'database detail stays out of the reply');
});
