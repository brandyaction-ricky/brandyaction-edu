import { expect, test } from '@playwright/test';

const id = '11111111-1111-4111-8111-111111111111';
const stamp = '2026-12-14T05:02:00.123456+00:00';
const initial = [
  { id, course: 'AI 문샷 챌린지', name: '6기', enabled: false, version: null },
  { id: '22222222-2222-4222-8222-222222222222', course: 'AI 문샷 챌린지', name: '5기', enabled: true, version: stamp },
];

test('admin searches all cohorts, cancels, turns on, reopens and turns off a single cohort', async ({ page }) => {
  const rows = structuredClone(initial);
  const changes: unknown[] = [];
  let reads = 0;
  await page.route('**/api/admin/ai-cohorts', async route => {
    if (route.request().method() === 'GET') {
      reads++;
      return route.fulfill({ json: rows });
    }
    const body = route.request().postDataJSON();
    changes.push(body);
    Object.assign(rows[0], { enabled: body.enabled, version: stamp });
    return route.fulfill({ json: rows[0] });
  });
  await page.goto('/curriculum-ai-test?admin');
  const toggle = page.getByText('기수별 AI 질문 설정', { exact: true });
  await expect(toggle).toBeVisible();
  expect(reads).toBe(0);
  await toggle.click();
  const six = page.getByRole('region', { name: 'AI 문샷 챌린지 · 6기' });
  const five = page.getByRole('region', { name: 'AI 문샷 챌린지 · 5기' });
  const search = page.getByRole('searchbox');
  await expect(six).toContainText('꺼짐');
  await expect(five).toContainText('켜짐');
  const refresh = page.getByRole('button', {name: '새로고침', exact: true});
  expect((await refresh.boundingBox())?.height).toBe((await search.boundingBox())?.height);
  await search.fill('문샷 6기');
  await expect(five).toHaveCount(0);
  const start = six.getByRole('button', { name: /6기 AI 질문 켜기/ });
  await start.click();
  await expect(six).toContainText('사용료');
  await six.getByText('취소').click();
  expect(changes).toEqual([]);
  await start.click();
  for (const button of await six.getByRole('button').all()) {
    const box = await button.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.locator('.ai-cohorts').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await six.getByRole('button', { name: 'AI 질문 켜기', exact: true }).click();
  await expect(six.getByRole('status')).toHaveText('AI 질문을 켰습니다.');
  await toggle.click();
  await expect(six).toHaveCount(0);
  await toggle.click();
  await six.getByRole('button', { name: /6기 AI 질문 끄기/ }).click();
  await six.getByRole('button', { name: 'AI 질문 끄기', exact: true }).click();
  await expect(six.getByRole('status')).toHaveText('AI 질문을 껐습니다.');
  expect(changes).toEqual([{ id, enabled: true, version: null }, { id, enabled: false, version: stamp }]);
  await expect(five).toContainText('켜짐');
});

test('stale save never shows success or silently retries', async ({ page }) => {
  let writes = 0;
  await page.route('**/api/admin/ai-cohorts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: initial });
    writes++;
    return route.fulfill({ status: 409, json: { error: '기수 정보가 변경됐습니다.' } });
  });
  await page.goto('/curriculum-ai-test?admin');
  await page.getByText('기수별 AI 질문 설정').click();
  await page.getByRole('button', { name: /6기 AI 질문 켜기/ }).click();
  await page.getByRole('button', { name: 'AI 질문 켜기', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('기수 정보가 변경됐습니다.');
  await page.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(page.getByRole('button', { name: /6기 AI 질문 켜기/ })).toBeVisible();
  expect(writes).toBe(1);
});


test('long names fit the panel and a read error never looks like an off switch', async ({ page }) => {
  let failed = true;
  await page.route('**/api/admin/ai-cohorts', route => route.fulfill(failed
    ? { status: 503, json: { error: '조회 실패' } }
    : { json: [{ ...initial[0], course: '긴 과정명'.repeat(18), name: '가상 검수용 신규 기수' }] }));
  await page.goto('/curriculum-ai-test?admin');
  await page.getByText('기수별 AI 질문 설정').click();
  await expect(page.getByRole('alert')).toContainText('조회 실패');
  await expect(page.getByText('꺼짐')).toHaveCount(0);
  failed = false;
  await page.getByText('다시 불러오기').click();
  await page.getByRole('button', { name: /신규 기수 AI 질문 켜기/ }).click();
  expect(await page.locator('.ai-cohorts').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'AI 질문 켜기', exact: true })).toBeVisible();
});
