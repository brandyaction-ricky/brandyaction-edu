import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
function load(file, mocks = {}) {
  const absolute = path.resolve(root, file), exports = {};
  const code = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  new Function('exports', 'require', code)(exports, name => {
    if (name === '@/lib/alumni-access-server') return { assertParticipationOpen: async () => {} };
    if (name === '@/lib/alumni-access') return { isGraduate: () => false };
    if (name === '@/lib/admin-order-list') return load('lib/admin-order-list.ts');
    if (name in mocks) return mocks[name];
    if (name === '@/lib/public-platform-data') return { getPublicPlatformData: async () => ({ data: {}, pagination: null }), getPublicSupport: async () => ({}) };
    if (name === '@/lib/public-platform-plan') return { PUBLIC_CACHE_TAG: 'test' };
    if (name === '@/lib/member-platform-data') return { readMemberPlatformData: async () => ({}) };
    if (name === 'next/headers') return { headers: async () => new Headers({ host: 'preview.vercel.app' }) };
    if (name === 'next/cache') return { revalidateTag: () => {} };
    if (name === 'server-only') return {};
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? path.resolve(root, name.slice(2)) : path.resolve(path.dirname(absolute), name);
      return load(['.ts', '.tsx'].map(extension => base + extension).find(fs.existsSync), mocks);
    }
    return require(name);
  });
  return exports;
}
const { sanitizeProductHtml, mergeProductMetadata, mergeProductResources, productResources } = load('lib/product-metadata.ts');
const { ProductDetailHtml } = load('app/ui/final/product-detail-html.tsx');
test('listing opt-out is explicit and partial edits preserve it', () => {
  const { isProductListed, listedProducts, isListedProductLink } = load('lib/product-visibility.ts');
  assert.equal(isProductListed(), true);
  for (const metadata of [{}, { is_listed: true }, { is_listed: null }, { is_listed: 'false' }]) assert.equal(isProductListed({ id: 'legacy', metadata }), true);
  const course = { id: 'hidden-id', slug: 'hidden-product', metadata: { is_listed: false, campaign: 'keep' } };
  assert.equal(isProductListed(course), false);
  assert.deepEqual(listedProducts([course, { id: 'legacy' }]), [{ id: 'legacy' }]);
  assert.deepEqual(mergeProductMetadata(course.metadata, { seo_title: 'new' }), { ...course.metadata, seo_title: 'new' });
  assert.equal(mergeProductMetadata(course.metadata, { is_listed: true }).is_listed, true);
  for (const value of ['false', null, 0]) assert.throws(() => mergeProductMetadata({}, { is_listed: value }), /노출/);
  for (const href of ['/classes/hidden-product', '/classes/hidden-id/?src=organic', 'https://edu.example/classes/hidden-product#apply']) assert.equal(isListedProductLink(href, [course], 'https://edu.example'), false);
  for (const href of ['', '/classes', '/articles/story', 'https://other.example/classes/hidden-product']) assert.equal(isListedProductLink(href, [course], 'https://edu.example'), true);
});
test('product HTML retains content structure while rejecting executable content and attributes', () => {
  const dirty = '<!doctype html><html><head><style>body{display:none}</style></head><body><h2 onclick="evil()">AI &amp; 실행</h2><p style="color:red">소개 <strong>강조</strong></p><script>alert(1)</script><iframe src="https://evil.test"></iframe><svg><a href="javascript:evil()">x</a></svg><img src="https://cdn.example/image.webp" onerror="evil()" alt="이미지"><a href="java&#x73;cript:evil()">금지 링크</a><a href="https://example.test/class">안전 링크</a></body></html>';
  const clean = sanitizeProductHtml(dirty);
  assert.match(clean, /<h2>AI &amp; 실행<\/h2>/);
  assert.match(clean, /<strong>강조<\/strong>/);
  assert.match(clean, /src="https:\/\/cdn.example\/image.webp"/);
  assert.doesNotMatch(clean, /script|iframe|svg|style|onclick|onerror|alert\(1\)|display:none/);
  assert.equal(sanitizeProductHtml(clean), clean);
  const rendered = renderToStaticMarkup(React.createElement(ProductDetailHtml, { html: dirty }));
  assert.match(rendered, /rel="noopener noreferrer"/);
  assert.doesNotMatch(rendered, /javascript:|onerror|onclick|<script|<iframe/);
});
test('malformed and encoded product HTML cannot create browser-controlled properties', () => {
  for (const dirty of [
    '<img src="data:image/svg+xml,<svg onload=evil()>">',
    '<a href="java&#9;script:evil()">link</a>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--><img src=x onerror=evil()>">',
    '<p><script src=x />&lt;img src=x onerror=evil()&gt;</p>',
    '<img src="https://example.test/a?q=>" style="position:fixed" onerror="evil()">',
  ]) {
    const rendered = renderToStaticMarkup(React.createElement(ProductDetailHtml, { html: dirty }));
    assert.doesNotMatch(rendered, /<(?:script|svg|math|iframe|style)\b|\s(?:style|onerror|onclick|srcdoc)="|href="javascript:/i);
  }
  assert.equal(sanitizeProductHtml('a'.repeat(200001)).length, 200001);
  assert.throws(() => sanitizeProductHtml('a'.repeat(3000001)), /너무 큽니다/);
});
test('partial product updates preserve existing metadata and validate price and SEO boundaries', () => {
  const previous = { thumbnail_url: 'existing.webp', campaign: { enabled: true }, seo_title: '검색 제목' };
  const merged = mergeProductMetadata(previous, { detail_html: '<h2>내용</h2><script>x</script>', regular_price: 100000, arbitrary: 'ignored' });
  assert.deepEqual(merged, { ...previous, detail_html: '<h2>내용</h2>', regular_price: 100000 });
  assert.equal(previous.detail_html, undefined);
  assert.throws(() => mergeProductMetadata(previous, { regular_price: -1 }), /정가/);
  assert.throws(() => mergeProductMetadata(previous, { seo_title: 'a'.repeat(201) }), /200자/);
  assert.deepEqual(mergeProductMetadata(previous, { seo_title: '' }), { ...previous, seo_title: '' });
});

test('countdown toggle is strictly boolean, opt-in and preserved by partial saves', () => {
  assert.equal(mergeProductMetadata({}, {}).recruitment_countdown_enabled, undefined);
  const enabled = mergeProductMetadata({ campaign: true }, { recruitment_countdown_enabled: true });
  assert.equal(enabled.recruitment_countdown_enabled, true);
  assert.equal(mergeProductMetadata(enabled, { seo_title: 'title' }).recruitment_countdown_enabled, true);
  assert.equal(mergeProductMetadata(enabled, { recruitment_countdown_enabled: false }).recruitment_countdown_enabled, false);
  for (const value of ['true', 'false', 1, null, {}]) assert.throws(() => mergeProductMetadata({}, { recruitment_countdown_enabled: value }), /카운트다운/);
});

test('countdown uses explicit timezone, clamps expiry and does not invent missing deadlines', () => {
  const { recruitmentRemaining } = load('lib/product-countdown.ts');
  const now = Date.parse('2026-10-01T14:58:58Z');
  assert.deepEqual(recruitmentRemaining('2026-10-01T23:59:00+09:00', now), { expired: false, text: '00:00:02' });
  assert.deepEqual(recruitmentRemaining('2026-10-03T14:59:00Z', now), { expired: false, text: '2일 00:00:02' });
  assert.deepEqual(recruitmentRemaining('2026-10-01T14:59:00Z', now + 2000), { expired: true, text: '00:00:00' });
  assert.equal(recruitmentRemaining(undefined, now), null);
  assert.equal(recruitmentRemaining('2026-10-01T23:59', now), null);
  assert.equal(recruitmentRemaining('invalidZ', now), null);
});
test('detail image gallery keeps legacy images, validates entries and preserves display order', () => {
  const { productDetailImages } = load('lib/product-metadata.ts');
  assert.deepEqual(productDetailImages({ detail_image_url: 'edu/legacy.webp' }), [{ path: 'edu/legacy.webp', name: '기존 상세 이미지', alt: '' }]);
  const detail_images = [
    { path: 'edu/first.webp', name: '첫 장.webp', alt: '첫 장' },
    { path: 'https://cdn.example/second.jpg', name: '둘째 장.jpg', alt: '' },
  ];
  const merged = mergeProductMetadata({ detail_image_url: 'edu/legacy.webp' }, { detail_images });
  assert.deepEqual(merged.detail_images, detail_images);
  assert.equal(merged.detail_image_url, 'edu/first.webp');
  assert.deepEqual(productDetailImages(merged), detail_images);
  assert.throws(() => mergeProductMetadata({}, { detail_images: [{ path: 'javascript:alert(1)' }] }), /주소/);
  assert.throws(() => mergeProductMetadata({}, { detail_images: Array.from({ length: 31 }, () => ({ path: 'edu/a.webp' })) }), /30장/);
});
test('product resources preserve private storage paths and validate per-file access', () => {
  const resource = { id: '11111111-1111-4111-8111-111111111111', name: '무료 워크북.pdf', path: 'edu/11111111-1111-4111-8111-111111111111.pdf', scope: 'public' };
  const merged = mergeProductResources({ campaign: true }, [resource]);
  assert.deepEqual(productResources(merged), [resource]);
  assert.equal(merged.campaign, true);
  assert.throws(() => mergeProductResources({}, [{ ...resource, path: '../private.pdf' }]), /정보/);
  assert.throws(() => mergeProductResources({}, [{ ...resource, scope: 'admin' }]), /정보/);
});

test('full HTML source preserves CSS separately from the safe legacy fallback', () => {
  const source = '<!doctype html><html><head><style>:root{--red:#e22400}.hero{display:grid}@media(max-width:600px){.hero{color:red}}</style></head><body class="landing"><section class="hero" style="padding:40px"><h1>디자인 유지</h1></section><script>parent.evil()</script></body></html>';
  const metadata = mergeProductMetadata({ campaign: { enabled: true } }, { detail_html_document: source });
  assert.equal(metadata.detail_html_document, source);
  assert.match(metadata.detail_html, /디자인 유지/);
  assert.doesNotMatch(metadata.detail_html, /script|style=|class=|<style/);
  const markup = renderToStaticMarkup(React.createElement(ProductDetailHtml, { html: metadata.detail_html, documentSource: source }));
  assert.match(markup, /sandbox="allow-same-origin"/);
  assert.doesNotMatch(markup, /sandbox="[^"]*allow-(scripts|forms|popups|top-navigation)/);
  assert.match(markup, /script-src &#x27;none&#x27;/);
  assert.match(markup, /referrerPolicy="no-referrer"/i);
  assert.match(markup, /@media\(max-width:600px\)/);
  assert.doesNotMatch(markup, /<script>/);
  assert.throws(() => mergeProductMetadata({}, { detail_html_document: 12 }), /형식/);
  assert.throws(() => mergeProductMetadata({}, { detail_html_document: 'x'.repeat(3000001) }), /3MB/);
});

test('free campaign HTML is identifiable before showing it on a paid product', () => {
  const { containsFreeClassCampaign } = load('lib/platform-rules.ts');
  assert.equal(containsFreeClassCampaign('<h1>무료 라이브 강의</h1><a href="https://open.kakao.com/o/room">무료강의 대기방 입장</a>'), true);
  assert.equal(containsFreeClassCampaign('<h1>유료 AI 클래스</h1><p>카카오 활용법을 배웁니다.</p>'), false);
});

test('CTA settings round-trip without clearing existing codes, metadata or resources', () => {
  const { productConversion, conversionUrl, ctaTextColor, productCtaPosition } = load('lib/product-conversion.ts');
  const previous = { seo_title: '검색 제목', product_resources: ['preserved'], campaign: { enabled: true } };
  const fields = { cta_price_label: '지금 무료', cta_label: '무료 웨비나 참여하기', cta_url: 'https://open.kakao.com/o/test', cta_color: '#E22400', meta_pixel_id: '123456789012345' };
  const merged = mergeProductMetadata(previous, fields);
  assert.deepEqual(merged, { ...previous, ...fields });
  assert.deepEqual(productConversion(merged), { priceLabel: fields.cta_price_label, label: fields.cta_label, url: fields.cta_url, color: fields.cta_color, pixelId: fields.meta_pixel_id });
  const legacy = { kakao_url: 'https://open.kakao.com/o/legacy', cta_label: '기존 참여', pixel_enabled: true, pixel_id: '12345' };
  assert.equal(productConversion({}, legacy).url, legacy.kakao_url);
  assert.equal(productConversion({ cta_url: '', meta_pixel_id: '' }, legacy).url, '');
  assert.equal(productConversion({ meta_pixel_id: '' }, legacy).pixelId, '');
  assert.equal(productConversion({}, legacy).priceLabel, '무료');
  for (const url of ['javascript:alert(1)', '//evil.test', '/\\evil.test', 'https://user:secret@example.test', 'data:text/html,x']) {
    assert.equal(conversionUrl(url), '');
    assert.throws(() => mergeProductMetadata({}, { cta_url: url }), /주소/);
  }
  assert.throws(() => mergeProductMetadata({}, { cta_color: '#FFF' }), /HEX/);
  assert.throws(() => mergeProductMetadata({}, { cta_price_label: '가'.repeat(41) }), /40자/);
  assert.throws(() => mergeProductMetadata({}, { meta_pixel_id: '<script>' }), /Pixel/);
  assert.equal(ctaTextColor('#FFFFFF'), '#111111');
  assert.equal(ctaTextColor('#000000'), '#ffffff');
  assert.equal(productCtaPosition('https://example.com/join', 'sticky_cta'), 'sticky_cta');
  assert.equal(productCtaPosition('/join/synthetic/organic', 'detail_cta'), 'detail_cta');
  assert.equal(productCtaPosition('https://open.kakao.com/o/testRoom'), 'detail_cta');
  assert.equal(productCtaPosition('https://open.kakao.com.attacker.example/o/testRoom'), '');
  assert.equal(productCtaPosition('javascript:alert(1)'), '');
});

test('deletion uses the audited archive transaction and never physically removes records', async () => {
  let allowed = true;
  const calls = [];
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => ({ async rpc(name, args) { calls.push([name, args]); return { data: args.p_ids.length, error: null }; } }) },
    '@/lib/supabase/server': {}, '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'operator' }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: allowed }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {}, '@/lib/crm-sms-settings': {},
  });
  const id = '11111111-1111-4111-8111-111111111111';
  const send = ids => route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'archive', section: 'products', ids }) }));
  const restore = ids => route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'restore-products', ids }) }));
  assert.equal((await send([id, id])).status, 200);
  assert.deepEqual(calls[0], ['edu_archive_records', { p_actor: 'operator', p_section: 'products', p_ids: [id] }]);
  assert.equal((await restore([id, id])).status, 200);
  assert.deepEqual(calls[1], ['edu_restore_products', { p_actor: 'operator', p_ids: [id] }]);
  assert.equal((await send(['bad'])).status, 400);
  assert.equal((await restore(['bad'])).status, 400);
  allowed = false;
  assert.equal((await send([id])).status, 403);
  assert.equal((await restore([id])).status, 403);
  assert.equal(calls.length, 2);
});

test('product restore migration reactivates archives as drafts through an audited service-role function', () => {
  const migration = fs.readFileSync(path.resolve(root, 'supabase/migrations/20260914053000_restore_archived_products.sql'), 'utf8');
  assert.match(migration, /create or replace function public\.edu_restore_products/);
  assert.match(migration, /set archived_at = null,[\s\S]*status = 'draft'/);
  assert.match(migration, /'course\.restored'/);
  assert.match(migration, /revoke all on function public\.edu_restore_products\(uuid, uuid\[\]\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.edu_restore_products\(uuid, uuid\[\]\) to service_role/);
});

test('new product identifiers are stable across retries of the same creation request', async () => {
  const writes = [];
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => ({ async rpc(name, args) { writes.push([name, args]); return { data: { id: 'new' }, error: null }; } }) },
    '@/lib/supabase/server': {}, '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'operator' }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: true }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {}, '@/lib/crm-sms-settings': {},
  });
  const requestId = '11111111-1111-4111-8111-111111111111';
  for (let i = 0; i < 2; i++) {
    const result = await route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'save', section: 'products', requestId, values: { title: '새 상품', category: 'free', status: 'draft' } }) }));
    assert.equal(result.status, 200);
  }
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0][1].p_values.slug, 'product-' + requestId);
  assert.equal(writes[0][1].p_values.course_code, 'PRD-' + requestId);
});

test('new product registration creates its default cohort with the submitted KST recruitment period', async () => {
  let cohortValues;
  const db = {
    async rpc() { return { data: { id: 'course-id', list_price: 45000 }, error: null }; },
    from(table) {
      assert.equal(table, 'cohorts');
      return {
        upsert(values, options) { cohortValues = values; assert.deepEqual(options, { onConflict: 'course_id,cohort_code' }); return this; },
        select() { return this; },
        async single() { return { data: { id: 'cohort-id', ...cohortValues }, error: null }; },
      };
    },
  };
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/supabase/server': {}, '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'operator' }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: true }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {}, '@/lib/crm-sms-settings': {},
  });
  const response = await route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({
    action: 'save', section: 'products', requestId: '11111111-1111-4111-8111-111111111111',
    recruitmentStartAt: '2099-09-20T01:00:00.000Z', recruitmentEndAt: '2099-09-30T09:00:00.000Z',
    values: { title: '기간 설정 상품', category: 'paid_class', list_price: 45000, status: 'draft' },
  }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(cohortValues, {
    course_id: 'course-id', cohort_code: 'DEFAULT', name: '기본 기수', note: '상품 등록 시 자동 생성', price: 45000, capacity: null,
    status: 'upcoming', recruitment_start_at: '2099-09-20T01:00:00.000Z', recruitment_end_at: '2099-09-30T09:00:00.000Z',
  });
});

test('product save API persists approved editor metadata and stops if existing metadata cannot be loaded', async () => {
  const previous = { metadata: { campaign: { enabled: true }, thumbnail_url: 'existing.webp' } };
  const writes = [];
  let readError = null;
  const db = { from(table) {
    assert.equal(table, 'courses');
    let isUpdate = false;
    return { select() { return this; }, eq() { return this; }, update(values) { isUpdate = true; writes.push(values); return this; }, async single() { return isUpdate ? { data: { id: 'product' }, error: null } : { data: previous, error: readError }; } };
  } };
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/supabase/server': {},
    '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'operator' }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: true }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {}, '@/lib/crm-sms-settings': {},
  });
  const send = values => route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'save', section: 'products', id: 'product', values }) }));
  assert.equal((await send({ title: '새 상품명', detail_html: '<h2>본문</h2><script>evil()</script>', seo_title: '검색 제목', metadata: { campaign: null } })).status, 200);
  assert.equal(writes[0].title, '새 상품명');
  assert.equal(writes[0].detail_html, undefined);
  assert.deepEqual(writes[0].metadata, { ...previous.metadata, detail_html: '<h2>본문</h2>', seo_title: '검색 제목' });
  readError = { code: 'temporary' };
  assert.equal((await send({ seo_title: '덮어쓰기' })).status, 409);
  assert.equal(writes.length, 1);
});

test('listing save uses product permission, persists boolean metadata and leaves sale state untouched', async () => {
  let allowed = true;
  const writes = [];
  const db = { from() { let update = false; return { select() { return this; }, eq() { return this; }, update(value) { update = true; writes.push(value); return this; }, async single() { return { data: update ? { id: 'product' } : { metadata: { campaign: 'keep' } }, error: null }; } }; } };
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db }, '@/lib/supabase/server': {},
    '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'staff' }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: allowed }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {},
  });
  const send = value => route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'save', section: 'products', id: 'product', values: { is_listed: value } }) }));
  for (const value of [false, true]) assert.equal((await send(value)).status, 200);
  assert.deepEqual(writes.map(value => value.metadata), [{ campaign: 'keep', is_listed: false }, { campaign: 'keep', is_listed: true }]);
  assert.ok(writes.every(value => !('status' in value) && !('is_listed' in value)));
  assert.equal((await send('false')).status, 400);
  allowed = false;
  assert.equal((await send(false)).status, 403);
  assert.equal(writes.length, 2);
});

test('unlisted detail remains available but is excluded from search indexing', async () => {
  const previousEnv = process.env.NEXT_PUBLIC_APP_ENV;
  process.env.NEXT_PUBLIC_APP_ENV = 'production';
  try {
    let isListed = false;
    const query = { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { title: '링크 전용', is_listed: isListed } }; } };
    const page = load('app/[[...path]]/page.tsx', { '@/lib/edu-settings': { getEduSettings: async () => ({ seo: {} }) }, '@/lib/supabase/server': { createClient: async () => ({ from: () => query }) }, '@/app/ui/platform': {}, 'next/navigation': {} });
    const get = () => page.generateMetadata({ params: Promise.resolve({ path: ['classes', 'unlisted'] }) });
    assert.deepEqual((await get()).robots, { index: false, follow: false });
    assert.match((await get()).title, /링크 전용/);
    isListed = undefined;
    assert.equal((await get()).robots, undefined);
    isListed = 'false';
    assert.equal((await get()).robots, undefined);
  } finally { if (previousEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV; else process.env.NEXT_PUBLIC_APP_ENV = previousEnv; }
});

test('public API keeps direct-link data and removes only home banners pointing to unlisted products', async () => {
  const courses = [{ id: 'hidden', slug: 'hidden', status: 'published', list_price: 100, metadata: { is_listed: false } }, { id: 'visible', slug: 'visible', status: 'published', list_price: 100 }];
  const banners = [{ id: 'hidden-banner', link_url: '/classes/hidden?src=organic' }, { id: 'visible-banner', link_url: '/classes/visible' }];
  const route = load('app/api/platform/route.ts', {
    '@/lib/public-platform-data': { getPublicPlatformData: async () => ({ data: { courses, site_banners: banners }, pagination: null, unlistedBannerCourses: [courses[0]] }), getPublicSupport: async () => ({}) },
    '@/lib/server-auth': { getAuthenticatedUser: async () => null }, '@/lib/edu-settings': { getEduSettings: async () => ({ operations: {} }) },
  });
  const response = await route.GET(new Request('https://edu.example/api/platform'));
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.courses.map(row => row.id), ['hidden', 'visible']);
  assert.deepEqual(data.site_banners.map(row => row.id), ['visible-banner']);
});

test('sitemap excludes hidden and non-public products, paginates, and stays empty in DEV', async () => {
  const previousEnv = process.env.NEXT_PUBLIC_APP_ENV;
  const calls = [];
  let failed = false;
  const db = { from(table) { const call = { table, filters: [] }; calls.push(call); return { select() { return this; }, eq(key, value) { call.filters.push([key, value]); return this; }, is(key, value) { call.filters.push([key, value]); return this; }, order() { return this; }, async range(start) { call.start = start; return { error: failed ? {} : null, data: table === 'articles' ? [{ id: 'article', slug: 'article' }] : start === 0 ? Array.from({ length: 500 }, (_, i) => ({ id: String(i), slug: 'hidden-' + i, metadata: { is_listed: false } })) : [{ id: 'visible', slug: 'visible' }] }; } }; } };
  const route = load('app/sitemap.xml/route.ts', { '@/lib/supabase/server': { createClient: async () => db } });
  try {
    process.env.NEXT_PUBLIC_APP_ENV = 'development';
    assert.doesNotMatch(await (await route.GET(new Request('https://dev.example/sitemap.xml'))).text(), /<url>/);
    assert.equal(calls.length, 0);
    process.env.NEXT_PUBLIC_APP_ENV = 'production';
    const xml = await (await route.GET(new Request('https://edu.example/sitemap.xml'))).text();
    assert.match(xml, /https:\/\/edu.example\/classes\/visible/);
    assert.match(xml, /\/articles\/article/);
    assert.doesNotMatch(xml, /hidden-/);
    assert.deepEqual(calls.map(call => call.start), [0, 500, 0]);
    assert.ok(calls.every(call => JSON.stringify(call.filters) === JSON.stringify([['status', 'published'], ['archived_at', null]])));
    failed = true;
    assert.equal((await route.GET(new Request('https://edu.example/sitemap.xml'))).status, 503);
  } finally { if (previousEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV; else process.env.NEXT_PUBLIC_APP_ENV = previousEnv; }
});

test('published product metadata drives search and sharing titles while an empty override falls back', async () => {
  let product = { title: '상품 이름', summary: '상품 소개', seo_title: '검색용 제목', seo_description: '검색용 설명' };
  const filters = [];
  let columns = '';
  const query = { select(value) { columns = value; return this; }, eq(key, value) { filters.push([key, value]); return this; }, async maybeSingle() { return { data: product }; } };
  const page = load('app/[[...path]]/page.tsx', {
    '@/lib/edu-settings': { getEduSettings: async () => ({ seo: {} }) },
    '@/lib/supabase/server': { createClient: async () => ({ from: () => query }) },
    '@/app/ui/platform': {}, '@/lib/server-auth': {}, 'next/navigation': {},
  });
  const params = Promise.resolve({ path: ['classes', 'my-class'] });
  let metadata = await page.generateMetadata({ params });
  assert.equal(metadata.title, '검색용 제목 | 브랜디에듀');
  assert.equal(metadata.description, '검색용 설명');
  assert.equal(metadata.openGraph.title, metadata.title);
  assert.equal(metadata.openGraph.images[0].url, 'https://preview.vercel.app/moonshot-challenge-share.jpg');
  assert.equal(metadata.twitter.card, 'summary_large_image');
  assert.match(columns, /thumbnail_url:metadata->>thumbnail_url/);
  assert.match(columns, /seo_title:metadata->>seo_title/);
  assert.doesNotMatch(columns, /(?:^|,)metadata(?:,|$)/);
  assert.ok(filters.some(([key, value]) => key === 'status' && value === 'published'));
  product = { ...product, seo_title: '', seo_description: '' };
  metadata = await page.generateMetadata({ params });
  assert.equal(metadata.title, '상품 이름 | 브랜디에듀');
  assert.equal(metadata.description, '상품 소개');
  product.thumbnail_url = 'https://cdn.example/cover.jpg';
  metadata = await page.generateMetadata({ params });
  assert.deepEqual(metadata.openGraph.images, [{url:'https://cdn.example/cover.jpg',alt:metadata.title}]);
  assert.deepEqual(metadata.twitter.images, ['https://cdn.example/cover.jpg']);
  product = null;
  metadata = await page.generateMetadata({ params });
  assert.equal(metadata.openGraph.images[0].url, 'https://preview.vercel.app/moonshot-challenge-share.jpg');
  assert.deepEqual(await page.generateMetadata({params:Promise.resolve({path:['admin','products']})}), {title:'운영 관리 | BrandyAction EDU',robots:{index:false,follow:false}});
});


test('cohortless free webinar saves do not create a phantom cohort; explicit and paid schedules still persist', async () => {
  for (const scenario of [
    { category: 'free', existing: false, expected: 0 },
    { category: 'free', existing: true, expected: 0 },
    { category: 'free', existing: true, cohortId: '11111111-1111-4111-8111-111111111111', expected: 1 },
    { category: 'free', existing: true, end: '2099-09-30T09:00:00.000Z', expected: 1 },
    { category: 'paid_class', existing: true, expected: 1 },
  ]) {
    const course = { id: 'course-id', category: scenario.category, metadata: {}, list_price: 0, status: 'draft' };
    const schedules = [];
    const db = {
      async rpc() { return { data: course, error: null }; },
      from(table) {
        assert.ok(['courses','cohorts'].includes(table));
        return {
          select() { return this; }, eq() { return this; },
          update(values) { if(table==='cohorts') schedules.push(values); return this; },
          upsert(values) { schedules.push(values); return this; },
          async single() { return { data: table==='courses'?course:{id:'cohort-id'},error:null }; },
        };
      },
    };
    const route = load('app/api/platform/route.ts', {
      '@/lib/supabase/admin': { createAdminClient: () => db }, '@/lib/supabase/server': {},
      '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: 'operator' }) },
      '@/lib/operator-permissions': { permissionsFor: async () => ({ products: true }), sectionScopes: { products: 'products' } },
      '@/lib/edu-settings': {}, '@/lib/crm-delivery': {},
    });
    const response=await route.POST(new Request('https://edu.example/api/platform',{method:'POST',headers:{origin:'https://edu.example'},body:JSON.stringify({
      action:'save',section:'products',id:scenario.existing?'course-id':undefined,requestId:'22222222-2222-4222-8222-222222222222',
      cohortId:scenario.cohortId,recruitmentStartAt:null,recruitmentEndAt:scenario.end||null,
      values:{title:'합성 무료 웨비나',category:scenario.category,status:'draft'},
    })}));
    assert.equal(response.status,200,JSON.stringify(scenario));
    assert.equal(schedules.length,scenario.expected,JSON.stringify(scenario));
    if(scenario.cohortId)assert.deepEqual(schedules[0],{recruitment_start_at:null,recruitment_end_at:null});
  }
});


test('sharing thumbnails resolve public storage and legacy paths; invalid images use the site fallback', () => {
  const { productShareImage, sharingOrigin } = load('lib/product-sharing.ts');
  const origin = sharingOrigin('brandyaction-edu-dev.vercel.app');
  const db = 'https://synthetic.supabase.co';
  assert.equal(origin, 'https://brandyaction-edu-dev.vercel.app');
  assert.equal(sharingOrigin('127.0.0.1:4192'), 'http://127.0.0.1:4192');
  for (const host of [null, 'bad/host', 'a@evil.test', 'host:99999']) assert.equal(sharingOrigin(host), 'https://brandyaction-edu.com');
  assert.equal(productShareImage({thumbnail_url:'edu/cover.webp'},origin,db),db+'/storage/v1/object/public/course-assets/edu/cover.webp');
  assert.equal(productShareImage({thumbnailUrl:'/images/cover.jpg'},origin,db),origin+'/images/cover.jpg');
  for (const value of ['', 'javascript:alert(1)', '//evil.test/image.jpg', 'https://user:secret@example.com/image.jpg', '../secret.png', '/api/private']) {
    assert.equal(productShareImage({thumbnail_url:value},origin,db),origin+'/moonshot-challenge-share.jpg');
  }
  assert.equal(productShareImage({thumbnail_url:'edu/cover.webp'},origin,''),origin+'/moonshot-challenge-share.jpg');
});


test('product save verifies stored HTML before writing the compact reference and server fallback', async () => {
  const actor = '11111111-1111-4111-8111-111111111111';
  const file = `edu/product-html/${actor}/22222222-2222-4222-8222-222222222222.txt`;
  const blob = new Blob(['<h1>서버에서 확인한 HTML</h1><!--' + 'x'.repeat(4_000_000) + '-->']);
  const writes = []; let missing = false;
  const db = { storage: { from: () => ({ info: async () => ({ data: missing ? null : { size: blob.size, contentType: 'text/plain' } }), download: async () => ({ data: blob }) }) }, from(table) {
    assert.equal(table, 'courses'); let update = false;
    return { select() { return this; }, eq() { return this; }, update(values) { update = true; writes.push(values); return this; }, async single() { return { data: update ? { id: 'product' } : { metadata: { campaign: 'preserved' } }, error: null }; } };
  } };
  const route = load('app/api/platform/route.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => db }, '@/lib/supabase/server': {},
    '@/lib/server-auth': { getAuthenticatedUser: async () => ({ id: actor }) },
    '@/lib/operator-permissions': { permissionsFor: async () => ({ products: true }), sectionScopes: { products: 'products' } },
    '@/lib/edu-settings': {}, '@/lib/crm-delivery': {}, '@/lib/crm-sms-settings': {},
  });
  const send = () => route.POST(new Request('https://edu.example/api/platform', { method: 'POST', headers: { origin: 'https://edu.example' }, body: JSON.stringify({ action: 'save', section: 'products', id: 'product', values: { detail_html_document: null, detail_html_file: file, detail_html: 'untrusted' } }) }));
  assert.equal((await send()).status, 200);
  assert.equal(writes[0].metadata.detail_html_file, file);
  assert.equal(writes[0].metadata.detail_html_document, '');
  assert.match(writes[0].metadata.detail_html, /서버에서 확인한 HTML/);
  assert.equal(writes[0].metadata.campaign, 'preserved');
  assert.ok(JSON.stringify(writes[0]).length < 1000);
  missing = true; assert.equal((await send()).status, 400); assert.equal(writes.length, 1);
});

test('search basics (CEO 11-09): brand titles per section, plain canonical, structured data for the site and listed classes', async () => {
  const { seoText, EDU_SEO_DEFAULT } = load('lib/edu-seo.ts');
  assert.equal(seoText({ title: 'BrandyAction EDU | 배운 것을, 내 일의 성과로.' }, 'title'), EDU_SEO_DEFAULT.title);
  assert.equal(seoText({ title: ' 직접 고른 제목 ' }, 'title'), '직접 고른 제목');
  assert.match(EDU_SEO_DEFAULT.title + EDU_SEO_DEFAULT.description, /브랜디에듀.*AI 마케팅.*AI 자동화/);
  let product = { title: 'AI 직원 생성하기', summary: 'AI 자동화 입문', is_listed: true };
  const query = { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: product }; } };
  const page = load('app/[[...path]]/page.tsx', {
    '@/lib/edu-settings': { getEduSettings: async () => ({ seo: {} }) },
    '@/lib/supabase/server': { createClient: async () => ({ from: () => query }) },
    '@/app/ui/platform': { Platform: ({ preview }) => React.createElement('main', null, preview ? preview.title : '') }, '@/lib/server-auth': {}, 'next/navigation': { notFound() { throw new Error('404'); }, redirect() {} },
  });
  const meta = path => page.generateMetadata({ params: Promise.resolve({ path }) });
  const render = async path => renderToStaticMarkup(await page.default({ params: Promise.resolve({ path }), searchParams: Promise.resolve({}) }));
  const home = await meta([]);
  assert.equal(home.title, EDU_SEO_DEFAULT.title);
  assert.deepEqual(home.alternates, { canonical: '/' });
  assert.equal(home.openGraph.images[0].url, 'https://preview.vercel.app/moonshot-challenge-share.jpg');
  assert.deepEqual(home.twitter.images, [home.openGraph.images[0].url]);
  assert.equal(home.openGraph.siteName, '브랜디에듀');
  assert.equal((await meta(['classes'])).title, 'AI 마케팅·AI 자동화 클래스 | 브랜디에듀');
  assert.equal((await meta(['stories'])).title, '고객 이야기 | 브랜디에듀');
  assert.deepEqual((await meta(['classes', 'ai-staff'])).alternates, { canonical: '/classes/ai-staff' });
  assert.equal((await meta(['my', 'classes'])).alternates, undefined);
  const homeHtml = await render([]);
  assert.match(homeHtml, /"@type":"WebSite","name":"브랜디에듀","alternateName":\["BrandyAction EDU","브랜디액션 에듀"\]/);
  const classHtml = await render(['classes', 'ai-staff']);
  assert.match(classHtml, /"@type":"Course","name":"AI 직원 생성하기","description":"AI 자동화 입문","url":"https:\/\/brandyaction-edu.com\/classes\/ai-staff"/);
  assert.match(classHtml, /<main>AI 직원 생성하기<\/main>/);
  product = { ...product, title: '</script><b>x' };
  assert.match(await render(['classes', 'ai-staff']), /"name":"\\u003c\/script>\\u003cb>x"/);
  product = { ...product, is_listed: false };
  const hidden = await render(['classes', 'ai-staff']);
  assert.doesNotMatch(hidden, /ld\+json/);
  assert.doesNotMatch(hidden, /<b>x/);
});
