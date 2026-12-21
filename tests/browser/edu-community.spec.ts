import { test, expect, type Page } from '@playwright/test';

async function fixture(page: Page, grade = 'paid') {
  const changes: Record<string, unknown>[] = [];
  const readers = ['paid', 'mentor', 'admin', 'free', 'sponsor'];
  const boards = ['notice', 'questions', 'meetup', 'sponsor'].map((id, i) => ({
    id,
    name: ['공지', '질문·답변', '모임 후기', '협찬사 소식'][i],
    sort_order: (i + 1) * 10,
    hidden: false,
    readers: id === 'questions' ? readers.slice(0, 3) : readers,
    writers: i === 0 ? ['admin'] : i === 3 ? ['admin', 'sponsor'] : ['paid'],
    commenters: ['paid', 'mentor', 'admin'],
  }));
  await page.route('**/api/community**', async (route) => {
    const req = route.request(),
      p = new URL(req.url()).searchParams,
      board = p.get('board');
    if (req.method() === 'POST') {
      changes.push(req.postDataJSON());
      return route.fulfill({ json: { id: 'ok', state: 'published' } });
    }
    if (p.get('mode') === 'admin')
      return route.fulfill({ json: { boards, sponsors: [], recent: [], reports: [] } });
    if (p.get('mode') === 'menu')
      return route.fulfill({
        json: {
          grade,
          boards: boards
            .filter((b) => b.readers.includes(grade))
            .map((b) => ({
              ...b,
              can_write: b.writers.includes(grade),
              can_comment: b.commenters.includes(grade),
            })),
          meetings: ['12월 오프라인 모임'],
          brands: [],
        },
      });
    const ad = board === 'sponsor';
    const pending = ad && grade === 'sponsor';
    return route.fulfill({
      json: {
        more: false,
        posts:
          board === 'meetup'
            ? []
            : [
                {
                  id: 'example',
                  board,
                  grade: ad ? 'sponsor' : 'admin',
                  brand: ad ? '예시 협찬사' : null,
                  state: pending ? 'pending' : 'published',
                  title: ad ? '협찬사 소식 예시' : '12월 오프라인 모임 안내',
                  body: '모임 일정을 확인해 주세요.',
                  revision: 1,
                  photoCount: 0,
                  commentCount: 0,
                  comments: [],
                  pinned: !ad,
                  mine: pending,
                  created_at: '2026-12-21T02:00:00Z',
                  canReply: !ad,
                },
              ],
      },
    });
  });
  return changes;
}
async function layout(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);
}
test('모임 참석자만 후기 작성, 소개 선택과 사진 개수', async ({ page }, info) => {
  const changes = await fixture(page);
  await page.goto('/community');
  await expect(page.getByText('고정', { exact: true })).toBeVisible();
  await layout(page);
  await page.screenshot({ path: info.outputPath('community.png'), fullPage: true });
  await page.getByRole('link', { name: '모임 후기' }).click();
  await page.getByRole('button', { name: '글쓰기' }).click();
  await page.getByLabel('참석한 모임').selectOption({ label: '12월 오프라인 모임' });
  await expect(page.getByLabel(/홈페이지에/)).not.toBeChecked();
  await page.locator('[name=title]').fill('모임 후기');
  await page.locator('[name=body]').fill('아이디어를 함께 나눴어요.');
  await layout(page);
  const files = page.locator('input[type=file]');
  await files.setInputFiles(
    Array.from({ length: 11 }, (_, i) => ({
      name: i + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from('x'),
    })),
  );
  await page.getByText('글 등록', { exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('최대 10장');
  expect(changes).toHaveLength(0);
  let uploads = 0;
  await page.route('**/api/community/photos?board=meetup', (route) =>
    route.fulfill({ json: { id: String(++uploads) } }),
  );
  await files.setInputFiles(
    Array.from({ length: 10 }, (_, i) => ({
      name: i + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from('x'),
    })),
  );
  await page.getByText('글 등록', { exact: true }).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();
  expect(changes[0].photos).toEqual(Array.from({ length: 10 }, (_, i) => String(i + 1)));
  expect(changes).toMatchObject([
    { board: 'meetup', meeting: '12월 오프라인 모임', action: 'create', showcase: false, title: '모임 후기' },
  ]);
});
for (const grade of ['free', 'sponsor'])
  test(grade + ' 직접 주소에서 질문을 불러오지 않음', async ({ page }) => {
    await fixture(page, grade);
    const requests: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/platform/question')) requests.push(r.url());
    });
    await page.goto('/community?board=questions');
    await expect(page.getByRole('alert')).toContainText('이용할 수 없는 게시판');
    await expect(page.getByRole('link', { name: '질문·답변' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '1:1 문의' })).toHaveAttribute(
      'href',
      '/my/questions?view=general',
    );
    expect(requests).toHaveLength(0);
    await page.getByRole('link', { name: '협찬사 소식' }).click();
    await expect(page.getByText('광고', { exact: true })).toBeVisible();
    if (grade === 'sponsor') await expect(page.getByText('승인 대기', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '글쓰기' })).toHaveCount(grade === 'free' ? 0 : 1);
    await layout(page);
  });
test('관리자가 보기 해제 시 쓰기와 댓글도 함께 해제', async ({ page }, info) => {
  const changes = await fixture(page, 'admin');
  await page.goto('/admin/community');
  await page.getByText('30 · 모임 후기', { exact: true }).click();
  const form = page.locator('details[open]');
  await expect(form.getByLabel('관리자 쓰기')).toBeDisabled();
  await layout(page);
  await page.screenshot({ path: info.outputPath('permissions.png'), fullPage: true });
  await form.getByLabel('수강생 보기').uncheck();
  await expect(form.getByLabel('수강생 쓰기')).not.toBeChecked();
  await form.getByText('설정 저장').click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();
  expect(changes).toMatchObject([
    { board: 'meetup', action: 'settings', writers: [], commenters: ['admin', 'mentor'] },
  ]);
});

test('기존 질문함 연동과 수업이 없는 졸업생의 비공개 작성 화면', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/platform/question-hub**', async (r) => {
    const mode = new URL(r.request().url()).searchParams.get('mode');
    if (mode === 'mine') expect(new URL(r.request().url()).searchParams.get('scope')).toBe('learning');
    return r.fulfill({
      json: {
        contexts: [],
        questions:
          mode === 'mine'
            ? [
                {
                  id: '11111111-1111-4111-8111-111111111111',
                  title: '이전 학습 질문',
                  content: '기존 내용',
                  status: 'open',
                  category: 'learning',
                },
              ]
            : [],
        answers: [],
        hasMore: false,
      },
    });
  });
  await page.goto('/community?board=questions');
  await page.getByRole('tab', { name: '내 질문' }).click();
  await expect(page.getByRole('heading', { name: '이전 학습 질문' })).toBeVisible();
  await page.getByRole('tab', { name: '질문하기' }).click();
  await expect(page.getByRole('textbox', { name: '질문 내용' })).toBeVisible();
  await layout(page);
});

for (const category of ['general', 'payment', 'account', 'learning']) {
  test('커뮤니티 등록 후 본인 문의 확인 · ' + category, async ({ page }) => {
    await fixture(page);
    const id = '11111111-1111-4111-8111-111111111112';
    const posts: Record<string, unknown>[] = [];
    const mine: string[] = [];
    await page.route('**/api/platform/question-thread?**', r => r.fulfill({
      json: { question: { id, status: 'open' }, answers: [], nextCursor: null },
    }));
    await page.route('**/my/questions?**', async r => {
      await r.fulfill({ response: await page.request.get('/question-hub-test') });
    });
    await page.route('**/api/platform/question-hub**', async r => {
      if (r.request().method() === 'POST') {
        posts.push(r.request().postDataJSON());
        return r.fulfill({ json: { question: { id } } });
      }
      const params = new URL(r.request().url()).searchParams;
      const personal = params.get('mode') === 'mine';
      if (personal) mine.push(params.get('scope') || params.get('question') || '');
      const visible = personal && (params.get('scope') !== 'learning' || category === 'learning');
      return r.fulfill({ json: {
        contexts: [], answers: [], hasMore: false, count: 0,
        questions: visible ? [{ id, title: '방금 보낸 문의', category, content: '문의 본문', status: 'open' }] : [],
      } });
    });
    await page.goto('/community?board=questions');
    await page.getByRole('tab', { name: '질문하기' }).click();
    await page.getByLabel('문의 종류').selectOption(category);
    await page.getByRole('textbox', { name: '질문 내용' }).fill('문의 본문');
    await page.getByRole('button', { name: '질문 등록', exact: true }).click();
    await expect(page.getByRole('heading', { name: '방금 보낸 문의' })).toBeVisible();
    expect(posts).toMatchObject([{ category, visibility: 'private', share: false }]);
    if (category === 'learning') {
      await expect(page).toHaveURL(/\/community\?board=questions$/);
      expect(mine).toEqual(['learning']);
    } else {
      await expect(page).toHaveURL(new RegExp('/my/questions\\?view=mine&question=' + id + '$'));
      expect(mine).toEqual([id]);
      await expect(page.getByRole('navigation', { name: '게시판' })).toHaveCount(0);
    }
    await layout(page);
  });
}

test('내 문의 목록의 상태 갱신이 늦어도 상세 화면을 반복해서 열지 않음', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111114';
  let reads = 0;
  await page.route('**/api/platform/question-hub**', r => {
    if (new URL(r.request().url()).searchParams.get('mode') !== 'mine')
      return r.fulfill({ json: { contexts: [], answers: [] } });
    if (++reads > 3) return r.abort();
    return r.fulfill({ json: { questions: [{ id, title: '내 문의', content: '문의 본문', status: 'open' }] } });
  });
  await page.route('**/api/platform/question-thread?**', r => r.fulfill({
    json: {
      question: { id, status: 'answered' },
      answers: [{ id, content: '답변을 확인해 주세요.', source: 'learner' }],
      nextCursor: null,
    },
  }));
  await page.goto('/question-hub-test?view=mine&question=' + id);
  await expect(page.getByText('답변을 확인해 주세요.', { exact: true })).toBeVisible();
  await expect.poll(() => reads).toBe(2);
  await page.getByRole('tab', { name: '내 질문', exact: true }).click();
  await expect(page.getByText('답변을 확인해 주세요.', { exact: true })).toBeVisible();
  expect(reads).toBe(2);
});
