import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import ts from 'typescript';

const pageSource = await readFile('app/experience/moonshot/preview/page.tsx', 'utf8');
const calendarSource = await readFile('app/experience/moonshot/live.ics/route.ts', 'utf8');
const compileOptions = {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX};
function loadModule(source, mocks) {
  const exports = {};
  const compiled = ts.transpileModule(source, {compilerOptions: compileOptions}).outputText;
  new Function('exports', 'require', 'process', compiled)(exports, name => {
    assert.ok(name in mocks, name);
    return mocks[name];
  }, {cwd: process.cwd});
  return exports;
}

const files = {'node:fs/promises': {readFile}, 'node:path': {join}};

test('anonymous applicants see the approved page with no operator, member or publication reads', async () => {
  const visitor = loadModule(await readFile('app/experience/moonshot/route.ts', 'utf8'), files);
  const response = await visitor.GET();
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  const html = await response.text();
  assert.match(html, /<title>1월 19일 무료 라이브 신청자 전용/);
  assert.match(html, /property="og:title" content="신청자 전용 무료 자료 3종"/);
  assert.equal(html.match(/data-open="m[123]"/g).length, 3);
  assert.equal(html.match(/data-open="pw"/g).length, 2);
  const video = html.match(/<div [^>]*id="sheet-v1"[^>]*>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/)?.[0] ?? '';
  assert.match(video, /role="dialog" aria-modal="true" aria-labelledby="vdT"[^>]*hidden>/);
  assert.equal(video.match(/href="https:\/\/www\.youtube\.com\/watch\?v=WxcgM0hsF24" target="_blank" rel="noopener noreferrer"/g)?.length, 2);
  assert.match(video, /data-close>무료 자료 먼저 보기/);
  assert.doesNotMatch(video, /<iframe|autoplay/);
  assert.match(html, /data-endpoint="\/api\/campus\/arrival\/live-reminder" data-consent-version="3"/);
  assert.match(html, /2027년 1월 20일 0시/);
  assert.match(html, /dates=20270119T120000Z\/20270119T140000Z/);
  assert.match(html, /href="\/experience\/moonshot\/live.ics"/);
  const calendar = await loadModule(calendarSource, files).GET();
  assert.equal(calendar.headers.get('Content-Type'), 'text/calendar; charset=utf-8');
  assert.equal(calendar.headers.get('Content-Disposition'), 'inline; filename="live-0119.ics"');
  const ics = await calendar.text();
  assert.match(ics, /DTSTART:20270119T120000Z\r\nDTEND:20270119T140000Z\r\n/);
  assert.match(ics, /TRIGGER:-PT30M/);
});

function fixture() {
  let allowed = false, reads = 0, authReads = 0;
  const arrival = {title: '관리자 모집 초안'};
  const jsx = (type, props) => ({type, props});
  const page = loadModule(pageSource, {
    'react/jsx-runtime': {jsx, jsxs: jsx}, 'next/link': {default: 'link'},
    'next/navigation': {notFound: () => {throw Error('404');}},
    '@/features/campus/arrival/experience': {ArrivalExperience: 'arrival'},
    '@/lib/operator-permissions': {
      getOperatorUser: async scope => {assert.equal(scope, 'marketing'); authReads++; return allowed ? {id: 'operator'} : null;},
    },
    '@/features/campus/webinar/server': {
      readWebinar: async () => {
        reads++;
        return {arrival, revision: '00000000-0000-4000-8000-000000000001', welcome: {notices: [{body: '구매자 전용 공지'}]}};
      },
    },
    '@/features/campus/webinar/domain': {slugPattern: /^[a-z0-9][a-z0-9-]{2,59}$/, uuid: value => /^[a-f0-9-]{36}$/.test(value)},
  });
  return {
    render: query => page.default({searchParams: Promise.resolve(query)}),
    metadata: page.metadata,
    allow: () => {allowed = true;},
    reads: () => reads,
    authReads: () => authReads,
    draft: () => arrival,
  };
}

test('event drafts remain private with no applicant intake in operator preview', async () => {
  const f = fixture();
  assert.deepEqual(f.metadata.robots, {index: false, follow: false});
  assert.equal(f.metadata.openGraph, undefined);
  assert.notEqual((await f.render({event: 'test-event'})).type, 'arrival');
  assert.equal(f.reads(), 0);
  f.allow();
  const result = await f.render({event: 'test-event'});
  assert.equal(result.type, 'arrival');
  assert.equal(result.props.config, f.draft());
  assert.equal(result.props.persistenceKey, null);
  assert.equal(result.props.preview, true);
  assert.equal(result.props.liveReminderEnabled, undefined);
  assert.equal(JSON.stringify(result).includes('구매자 전용 공지'), false);
  assert.equal(f.reads(), 1);
});

test('private preview rejects a stale revision and accepts the matching saved revision', async () => {
  const f = fixture();
  const revision = '00000000-0000-4000-8000-000000000001';
  f.allow();
  const correctPreview = await f.render({event: 'test-event', revision});
  assert.equal(correctPreview.props.config, f.draft());
  const stale = await f.render({event: 'test-event', revision: '00000000-0000-4000-8000-000000000002'});
  assert.notEqual(stale.type, 'arrival');
  assert.match(JSON.stringify(stale), /저장된 설정이 바뀌었어요/);
  assert.equal(JSON.stringify(stale).includes(f.draft().title), false);
});

test('malformed and repeated event parameters do not query stored content', async () => {
  const f = fixture();
  f.allow();
  for (const event of ['../private', '', ['test-event', 'other-event']]) await assert.rejects(f.render({event}), /404/);
  for (const revision of ['', 'not-a-revision', ['first', 'second']]) {
    await assert.rejects(f.render({event: 'test-event', revision}), /404/);
  }
  assert.equal(f.reads(), 0);
  assert.equal(f.authReads(), 0);
});
