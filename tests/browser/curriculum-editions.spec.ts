import { test, expect } from '@playwright/test';

test('a learner can compare a released edition, follow its instructions and return to their own cohort', async ({
  page,
}) => {
  const writes: string[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') writes.push(request.method());
    const q = new URL(request.url()).searchParams;
    const base = q.get('edition') === 'base';
    const title = base ? '4기 질문 모으기' : '질문 출처 구분하기';
    const result = !q.has('edition')
      ? {
          editions: [
            { id: 'new', title: '질문 실습 개정판', baseline: false },
            { id: 'base', title: '4기 기본판', baseline: true },
          ],
        }
      : !q.has('lesson')
        ? {
            lessons: [
              {
                lesson_id: 'day27',
                title,
                week_number: 6,
                day_number: 27,
                summary: base ? '' : '실제 질문과 예상 질문을 구분합니다.\n\n✔ 실제 질문',
                keep_work: '작성한 질문 목록\n✔ 기존 사례',
                apply_steps: '기존 질문 옆에 출처를 적으세요.\n✔ 출처 확인',
              },
            ],
          }
        : {
            document: null,
            body: base ? '기존 질문을 모읍니다.' : '실제 질문에는 고객이 사용한 표현을 적습니다.',
            revision: null,
            resourceName: null,
          };
    await route.fulfill({ json: result });
  });
  await page.goto('/curriculum-edition-test');
  await expect(page.getByRole('heading', { name: '달라진 수업 1개' })).toBeVisible();
  await expect(page.getByText('작성한 질문 목록', { exact: false })).toBeVisible();
  for (const text of ['✔ 실제 질문', '✔ 기존 사례', '✔ 출처 확인']) {
    const note = page.locator('.edition-change > p').filter({ hasText: text });
    await expect(note).toHaveCSS('white-space', 'pre-line');
    expect(await note.textContent()).toContain('\n' + text);
  }
  await page.getByRole('button', { name: '바뀐 수업 열기' }).click();
  await expect(page.getByText('실제 질문에는 고객이 사용한 표현을 적습니다.')).toBeVisible();
  const guide = page.locator('details.edition-guide');
  const toggle = guide.locator('summary');
  const steps = guide.locator('p');
  await expect(toggle).toHaveText('기존 기수: 내 작업에 적용하기');
  await expect(steps).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(steps).toBeVisible();
  await expect(steps).toHaveCSS('white-space', 'pre-line');
  const bodyStyle = await page.locator('.lesson-text-links').evaluate(el => {
    const style = getComputedStyle(el);
    return { size: style.fontSize, color: style.color };
  });
  await expect(steps).toHaveCSS('font-size', bodyStyle.size);
  await expect(steps).toHaveCSS('color', bodyStyle.color);
  expect((await steps.boundingBox())!.y).toBeGreaterThanOrEqual((await toggle.boundingBox())!.y + (await toggle.boundingBox())!.height);
  await toggle.click();
  await expect(steps).toBeHidden();
  await page.getByLabel('열람할 판').selectOption('base');
  await expect(page.getByText('실제 질문에는 고객이 사용한 표현을 적습니다.')).toHaveCount(0);
  await page.getByRole('button', { name: '6주차 · 27일차 · 4기 질문 모으기' }).click();
  await expect(page.getByText('기존 질문을 모읍니다.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await expect(page.getByRole('link', { name: '내 학습으로 돌아가기' })).toHaveAttribute('href', '/my');
  expect(writes).toEqual([]);
});

test('the editor selects exact content, recipients and a practical transition guide', async ({ page }) => {
  const posts: Record<string, unknown>[] = [];
  await page.route('**/api/admin/curriculum-editions**', async (route) => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: 'new' } });
    }
    const draft = { id: 'revision', title: '질문 구분', updated: '2026-12-01' };
    return route.fulfill({ json: route.request().url().includes('lesson=') ? { draft } : { editions: [] } });
  });
  await page.goto('/edition-publish-test');
  await page.getByText('기수별 커리큘럼 판 관리').click();
  await page.getByRole('combobox', { name: '기준 기수', exact: true }).selectOption('five');
  await page.getByLabel('수강생에게 보일 판 이름').fill('질문 구분 개정판');
  await page.getByRole('checkbox', { name: '가상 4기' }).check();
  await page.getByRole('checkbox', { name: '가상 5기' }).check();
  await page.getByLabel('변경 안내를 작성할 수업').selectOption('lesson');
  await page.getByRole('checkbox', { name: /저장본/ }).check();
  const publish = page.getByRole('button', { name: '선택한 기수에 참고판 공개' });
  await expect(publish).toBeDisabled();
  await page.getByLabel('무엇이 바뀌었나요?').fill('질문을 나눕니다.');
  await page.getByLabel('기존 작업 중 그대로 쓸 수 있는 것').fill('기존 질문 목록');
  await page.getByLabel('바뀐 부분을 적용하는 순서').fill('출처를 표시하세요.');
  await publish.click();
  await expect(page.getByRole('status')).toContainText('참고판을 공개했습니다');
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    source: 'five',
    baseline: false,
    audience: ['four', 'five'],
    notes: [{ lesson: 'lesson', authorRevision: 'revision' }],
  });
});
