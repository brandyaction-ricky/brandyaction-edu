import { expect, test } from '@playwright/test';

const dashboard = '/learning-overview-test?scenario=alumni';
const title = '고객 관리 담당자 채용하기';
const task = '엑셀 파일로 고객 불러오기';

test('졸업생이 목차에서 선택한 수업의 읽던 작업으로 복귀한다', async ({ page }, info) => {
  const paragraphs = Array.from({ length: 22 }, (_, i) => ({ id: 'body-' + i, type: 'text', content: '연습 파일에서 고객 이름과 연락처를 확인해 보세요.' }));
  await page.route('**/api/platform/lesson-blocks?**', route => route.fulfill({ json: {
    document: { version: 1, blocks: [
      { id: 'start', type: 'heading', content: '고객 목록 준비하기' }, ...paragraphs.slice(0, 11),
      { id: 'import', type: 'heading', content: task }, ...paragraphs.slice(11),
    ], checklist: [] }, revision: 'qa', currentRevision: 'qa', draft: null, previousDrafts: [], practice: { enabled: true, draft: null },
  } }));
  await page.goto(dashboard);
  await expect(page.getByRole('link', { name: '이어서 복습하기' })).toHaveCount(0);
  await page.getByRole('link', { name: '전체 커리큘럼 보기' }).click();
  await expect(page.getByRole('heading', { name: '전체 커리큘럼' })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(title) }).click();
  const heading = page.getByRole('heading', { name: task, exact: true });
  await heading.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('edu:alumni-reading:alumni-sample') || '{}').label)).toBe(task);
  await page.goto(dashboard);
  const card = page.locator('.member-learning-intro');
  await expect(card).toContainText('5주차 · 23일차');
  await expect(card).toContainText(task);
  await expect(page.getByRole('region', { name: '지금 할 일' })).toHaveCount(0);
  await card.screenshot({ path: info.outputPath('resume.png') });
  await card.getByRole('link', { name: '이어서 복습하기' }).click();
  await expect(heading).toBeInViewport();
  await expect.poll(() => heading.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(200);
  await page.goto(dashboard + '&hidden');
  await expect(card).not.toContainText(title);
  await expect(card.getByRole('link', { name: '이어서 복습하기' })).toHaveCount(0);
  await page.goto('/learn/alumni-sample/reading-23?hidden=1');
  await expect(page.getByRole('heading', { name: '전체 커리큘럼' })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);
});
