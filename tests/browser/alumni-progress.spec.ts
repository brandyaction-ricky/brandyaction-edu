import { expect, test, type Page } from '@playwright/test';

const start = '/learn/alumni-sample/reading-21?progress32';
async function practice(page: Page, input = true) {
  const writes: string[] = [];
  let reject = true;
  const drafts = new Map();
  await page.route('**/api/platform/lesson-blocks**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('action') === 'progression') return route.fulfill({ json: { lessons: [] } });
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      writes.push(body.action);
      if (reject) return route.fulfill({ status: 503, json: { error: '저장 실패' } });
      const draft = { values: body.values, writeId: body.requestId, updatedAt: new Date().toISOString() };
      drafts.set(body.lessonId, draft);
      return route.fulfill({ json: draft });
    }
    const blocks = input ? [{ id: 'answer', type: 'question', question: { kind: 'text', label: '나의 계획', required: true } }]
      : [{ id: 'text', type: 'text', content: '첫 광고를 준비합니다.' }];
    return route.fulfill({ json: { revision: 'qa', currentRevision: 'qa', document: { schemaVersion: 1, blocks, checklist: [] },
      previousDrafts: [], practice: { enabled: true, draft: drafts.get(params.get('lesson')) || null } } });
  });
  return { writes, allow: () => { reject = false; } };
}

test('개인 실습 저장 확인 후에만 32개 중 1개로 반영하고 반복 저장과 재방문은 중복 계산하지 않는다', async ({ page }, info) => {
  const backend = await practice(page);
  await page.goto(start);
  const bar = page.locator('.learning-progress-summary');
  const field = page.getByRole('textbox', { name: /나의 계획/ });
  await field.fill('고객 찾기');
  const retry = page.getByRole('button', { name: '저장 다시 시도' });
  await expect(retry).toBeVisible();
  await expect(bar).toContainText('0 / 32');
  backend.allow();
  await retry.click();
  await expect(bar).toContainText('1 / 32');
  await expect(bar.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
  await field.fill('다시 작성');
  await expect.poll(() => backend.writes.length).toBe(3);
  await expect(bar).toContainText('1 / 32');
  await page.reload();
  await expect(field).toHaveValue('다시 작성');
  await expect(bar).toContainText('1 / 32');
  await expect(page.getByRole('button', { name: '학습 완료하기' })).toHaveCount(0);
  expect(backend.writes).toEqual(['practice-draft', 'practice-draft', 'practice-draft']);
  await bar.scrollIntoViewIfNeeded();
  await bar.screenshot({ path: info.outputPath('progress.png') });
  await page.route('**/learn/alumni-sample/reading-23', route => route.fulfill({ status: 302, headers: { location: '/learn/alumni-sample/reading-23?saved&progress32' } }));
  await page.getByRole('link', { name: /다음 학습 · 고객 관리/ }).click();
  await expect(page.locator('.lesson-header')).toContainText('고객 관리 담당자');
  await expect(bar).toContainText('1 / 32');
  await page.reload();
  await expect(bar).toContainText('1 / 32');
  await expect(page.locator('.lesson-header')).not.toContainText('개인 학습 기록됨');
  await expect(page.getByRole('textbox')).toHaveValue('');
});

test('다른 일차에서도 기존 완료와 개인 기록을 합치고 타 수강권과 숨긴 수업은 제외한다', async ({ page }) => {
  const backend = await practice(page);
  await page.goto('/learn/alumni-sample/reading-23?recorded&progress32');
  await expect(page.getByRole('textbox')).toBeVisible();
  await expect(page.locator('.learning-progress-summary')).toContainText('1 / 32');
  await page.reload();
  await expect(page.locator('.learning-progress-summary')).toContainText('1 / 32');
  expect(backend.writes).toEqual([]);
});

test('읽기 수업은 열람만으로 기록하지 않고 직접 표시했을 때만 개인 기록으로 저장한다', async ({ page }) => {
  const backend = await practice(page, false);
  backend.allow();
  await page.goto(start);
  const mark = page.getByRole('button', { name: '읽은 수업으로 표시' });
  await expect(mark).toBeVisible();
  expect(backend.writes).toEqual([]);
  await mark.click();
  await expect(page.locator('.learning-progress-summary')).toContainText('1 / 32');
  await expect(mark).toHaveCount(0);
  expect(backend.writes).toEqual(['practice-draft']);
});

test('개인 진도 조회 실패 시 0%를 표시하지 않고 본문은 유지한다', async ({ page }) => {
  await practice(page);
  await page.goto(start + '&unavailable');
  await expect(page.getByText(/개인 학습 진도를 불러오지 못했습니다/)).toBeVisible();
  await expect(page.locator('.learning-progress-summary')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toBeVisible();
});
