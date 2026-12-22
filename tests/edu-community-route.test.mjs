import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import sharp from 'sharp';

const actor = '11111111-1111-4111-8111-111111111111';
const base = 'https://test.invalid';
function harness({ signedIn = true, enabled = true, boards = [], support = null, feed = null } = {}) {
  const env = {
    NEXT_PUBLIC_EDU_COMMUNITY_ENABLED: String(enabled),
    NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED: 'true',
  };
  const mocks = {};
  function compile(path) {
    const exports = {};
    const source = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText;
    new Function('exports', 'require', 'process', source)(
      exports,
      (key) => {
        assert.ok(key in mocks, key);
        return mocks[key];
      },
      { env },
    );
    return exports;
  }
  const calls = [],
    uploads = [];
  const db = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'edu_forum_access') return { data: boards };
      if (name === 'edu_forum_read' && args.p_input.mode === 'feed') return { data: feed };
      if (name === 'edu_read_cohort_questions')
        return {
          data: {
            questions: [
              { title: '010-1234-5678', content: '학생 test@example.org', answer: '01012345678', id: actor },
            ],
          },
        };
      if (name === 'edu_forum_photo') return { data: null };
      return { data: { ok: true } };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'edu-board-photos');
        return {
          upload: async (name, image) => {
            uploads.push({ name, image });
            return { error: null };
          },
        };
      },
    },
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        neq() {
          return this;
        },
        maybeSingle: async () => ({ data: support }),
      };
    },
  };
  mocks['sharp'] = sharp;
  mocks['./edu-workflows'] = { uuid: (id) => id === actor };
  mocks['@/lib/operator-permissions'] = { getOperatorUser: async () => null };
  mocks['@/lib/server-auth'] = {
    getAuthenticatedUser: async () => (signedIn ? { id: actor, role: 'student' } : null),
  };
  mocks['@/lib/supabase/admin'] = { createAdminClient: () => db };
  mocks['@/lib/question-hub-server'] = compile('lib/question-hub-server.ts');
  mocks['@/lib/question-hub'] = compile('lib/question-hub.ts');
  mocks['@/lib/previous-reviews'] = compile('lib/previous-reviews.ts');
  const access = (mocks['@/features/edu-community/access'] = compile('features/edu-community/access.ts'));
  return {
    calls,
    uploads,
    access,
    hub: compile('app/api/platform/question-hub/route.ts'),
    community: compile('app/api/community/route.ts'),
    photos: compile('app/api/community/photos/route.ts'),
  };
}
const request = (payload, origin = base) =>
  new Request(base + '/api/community', {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { origin },
  });
test('forum is off by default and requires a session, same origin and admin checks', async () => {
  const get = new Request(base + '/api/community?mode=menu');
  assert.equal((await harness({ enabled: false }).community.GET(get)).status, 404);
  assert.equal((await harness({ signedIn: false }).community.GET(get)).status, 401);
  const { calls, community } = harness();
  assert.equal((await community.POST(request({ action: 'create' }, 'https://other.invalid'))).status, 403);
  assert.equal((await community.POST(request({ action: 'settings', role: 'admin' }))).status, 403);
  assert.equal(calls.length, 0);
});
test('writes use the session ID and mask email and phone before storage', async () => {
  const { calls, community } = harness();
  for (const action of ['comment', 'create', 'edit']) {
    const response = await community.POST(
      request({ action, body: '문의 test@example.org 010-1234-5678 0507-1234-5678', p_actor: 'not-me' }),
    );
    assert.equal(response.status, 200);
    const { p_actor, p_input } = calls.at(-1)[1];
    assert.equal(p_actor, actor);
    assert.equal(p_input.body, '문의 [이메일 비공개] [전화번호 비공개] [전화번호 비공개]');
  }
});
test('forum feed masks old posts and nested comments without writing back to storage', async () => {
  const post = {
    id: actor, title: '문의 0507-1234-5678', body: 'qa@예시.kr',
    comments: [{ id: actor, body: '전화 010(1234)5678' }], photoCount: 1,
  };
  const { calls, community } = harness({ feed: { posts: [post], more: false } });
  for (const suffix of ['', '&post=' + actor]) {
    const response = await community.GET(new Request(base + '/api/community?mode=feed&board=meetup' + suffix));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      posts: [{ id: actor, title: '문의 [전화번호 비공개]', body: '[이메일 비공개]',
        comments: [{ id: actor, body: '전화 [전화번호 비공개]' }], photoCount: 1 }], more: false,
    });
  }
  assert.equal(post.comments[0].body, '전화 010(1234)5678');
  assert.deepEqual(calls.map(([name]) => name), ['edu_forum_read', 'edu_forum_read']);
});
test('old question URLs and titles are gated, while private support stays accessible', async () => {
  const { calls, hub, access } = harness();
  for (const mode of ['shared', 'public'])
    assert.equal((await hub.GET(new Request(base + '?mode=' + mode))).status, 403);
  const notifications = await hub.GET(new Request(base + '?mode=reply-notifications'));
  assert.deepEqual(await notifications.json(), { count: 0, questions: [] });
  await assert.rejects(access.requireForumQuestions(actor, 'read', actor), { status: 403 });
  await assert.rejects(access.requireForumQuestions(actor, 'reply', actor), { status: 403 });
  assert.ok(calls.every(([name]) => name === 'edu_forum_access'));
  const own = harness({ support: { user_id: actor } });
  await own.access.requireForumQuestions(actor, 'read', actor);
  await own.access.requireForumQuestions(actor, 'reply', actor);
  const other = harness({ support: { user_id: 'other' } });
  await assert.rejects(other.access.requireForumQuestions(actor, 'read', actor), { status: 403 });
  const paid = harness({ boards: [{ id: 'questions', can_write: true, can_comment: false }] });
  await paid.access.requireForumQuestions(actor, 'write');
  await assert.rejects(paid.access.requireForumQuestions(actor, 'reply', actor), { status: 403 });
  const feed = await paid.hub.GET(new Request(base + '?mode=public'));
  assert.equal(feed.status, 200);
  const data = await feed.json();
  assert.equal(data.questions[0].id, actor);
  assert.doesNotMatch(JSON.stringify(data), /010|@example/);
});
test('private photos reject invalid files, strip metadata and require a readable post', async () => {
  const { photos, uploads } = harness();
  const upload = (body) =>
    photos.POST(
      new Request(base + '/api/community/photos?board=meetup', {
        method: 'POST',
        headers: { origin: base },
        body,
      }),
    );
  assert.equal((await upload(Buffer.from('invalid'))).status, 400);
  assert.equal(uploads.length, 0);
  const sample = await sharp({ create: { width: 1850, height: 200, channels: 3, background: 'white' } })
    .withMetadata()
    .png()
    .toBuffer();
  const response = await upload(sample);
  assert.equal(response.status, 200);
  assert.equal(uploads[0].name, actor + '/' + (await response.json()).id + '.webp');
  const meta = await sharp(uploads[0].image).metadata();
  assert.equal(meta.width, 1600);
  assert.equal(meta.format, 'webp');
  assert.equal(meta.exif, undefined);
  assert.equal((await photos.GET(new Request(base + '?post=' + actor + '&slot=0&revision=1'))).status, 404);
});
