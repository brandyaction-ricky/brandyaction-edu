import { expect, test, type Page } from '@playwright/test';

const cohort = '22222222-2222-4222-8222-222222222222';
const order = '11111111-1111-4111-8111-111111111111';
const guide = { label: '문샷 링크 소통방 안내', url: 'https://example.test/room',
  message: '(필독) 해당 페이지 공지는 1회만 확인하실 수 있습니다.' };
const answer = { category: '운동·건강', detail: '헬스장' };
async function setup(page: Page) {
  await page.route('**/api/purchase-onboarding?*', route => route.fulfill({ json: {
    available: true, orderId: order, industryCohort: cohort, completionGuide: guide, loginId: 'student@example.test',
  } }));
}
async function fill(page: Page) {
  await page.getByLabel('업종 선택').selectOption(answer.category);
  await page.getByLabel('세부 업종').fill(answer.detail);
}
test('paid guide waits for a valid response, then allows entry even on failure and retries', async ({ page }, info) => {
  await setup(page);
  let writes = 0;
  await page.route('**/api/moonshot-industry?*', route => {
    expect(new URL(route.request().url()).searchParams.get('cohort')).toBe(cohort);
    if (route.request().method() === 'GET') return route.fulfill({ json: { industry: null, guide } });
    expect(route.request().postDataJSON()).toEqual(answer);
    return ++writes === 1 ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { industry: answer } });
  });
  await page.goto('/order-complete-test?order=' + order);
  await expect(page.getByLabel('업종 선택').locator('option')).toHaveCount(18);
  await expect(page.getByText(/1회만/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '업종 저장' })).toBeDisabled();
  await fill(page);
  const enter = page.locator('.purchase-guide-enter');
  await expect(enter).not.toHaveAttribute('href');
  await expect(page.getByText(guide.url)).toHaveCount(0);
  await expect(page.locator('.purchase-guide-steps li').first()).toContainText('내 업종');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.INDUSTRY_SHOTS) await page.locator('.purchase-completion-guide').screenshot({ path: process.env.INDUSTRY_SHOTS + '/start-' + info.project.name + '.png' });
  await page.getByRole('button', { name: '업종 저장' }).click();
  await expect(page.getByRole('alert')).toContainText('저장하지 못했어요');
  await expect(enter).toHaveAttribute('href', guide.url);
  await page.getByRole('button', { name: '다시 저장' }).click();
  await expect(page.getByText('운동·건강 · 헬스장')).toBeVisible();
  await expect(enter).toHaveAttribute('href', guide.url);
  expect(writes).toBe(2);
});

test('my page prompts once, allows reopening and keeps free members out', async ({ page }, info) => {
  let reads = 0;
  await page.route('**/api/moonshot-industry?*', route => {
    expect(route.request().method()).toBe('GET');
    reads++;
    return route.fulfill({ json: { guide, industry: null } });
  });
  await page.goto('/live-feedback-test?member=free&industry');
  await expect(page.getByRole('heading', { name: '마이페이지' })).toBeVisible();
  await expect(page.locator('.industry-start')).toHaveCount(0);
  expect(reads).toBe(0);
  await page.goto('/live-feedback-test?member=student&industry');
  await expect(page.getByLabel('업종 선택')).toBeVisible();
  await page.reload();
  const summary = page.getByText('시작 안내 · 6기');
  await expect(summary).toBeVisible();
  await expect(page.getByLabel('업종 선택')).toBeHidden();
  await summary.click();
  await expect(page.getByLabel('세부 업종')).toBeVisible();
  if (process.env.INDUSTRY_SHOTS) await page.locator('.industry-start').screenshot({ path: process.env.INDUSTRY_SHOTS + '/my-' + info.project.name + '.png' });
});

test('returning student gets a working guide and can edit', async ({ page }) => {
  await setup(page);
  await page.route('**/api/moonshot-industry?*', route => route.fulfill({ json: { industry: answer, guide } }));
  await page.goto('/purchase-onboarding?order=' + order);
  await expect(page.locator('.purchase-guide-enter')).toHaveAttribute('href', guide.url);
  await page.getByRole('button', { name: '업종 수정' }).click();
  await expect(page.getByLabel('세부 업종')).toHaveValue('헬스장');
});

test('admin cohort summary shows counts and missing names only', async ({ page }, info) => {
  await page.route('**/api/admin/purchase-onboarding/delivery*', route => route.fulfill({ json: { buyers: [], channels: {}, templates: [], history: [] } }));
  await page.route(/\/api\/admin\/purchase-onboarding(?:\?|$)/, route => route.fulfill({ json: route.request().url().includes('?')
    ? { settings: guide } : { cohorts: [{ id: cohort, name: '6기', courses: { title: 'AI 문샷 챌린지' } }] } }));
  await page.route('**/api/admin/moonshot-industry?*', route => route.fulfill({ json: {
    counts: [['교육·학원', 12], ['운동·건강', 8], ['숙박·공간대여', 4], ['온라인 판매', 3]], missing: ['김예시', '이검수', '박테스트'],
  } }));
  await page.goto('/admin/purchase-onboarding-test');
  await page.getByLabel('안내할 기수').selectOption(cohort);
  await expect(page.getByText('전체 30명 · 입력 27명 · 미입력 3명')).toBeVisible();
  await page.getByText('미입력 수강생 3명 보기').click();
  await expect(page.getByText(/이검수/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.INDUSTRY_SHOTS) await page.locator('.industry-summary').screenshot({ path: process.env.INDUSTRY_SHOTS + '/admin-' + info.project.name + '.png' });
});

test('first successful save immediately enables the room and a read failure does not block paid entry', async ({ page }) => {
  await setup(page);
  let failed = false;
  await page.route('**/api/moonshot-industry?*', route => {
    if (failed) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { industry: route.request().method() === 'POST' ? answer : null, guide } });
  });
  await page.goto('/order-complete-test?order=' + order);
  await fill(page);
  await page.getByRole('button', { name: '업종 저장' }).click();
  await expect(page.locator('.purchase-guide-enter')).toHaveAttribute('href', guide.url);
  await expect(page.getByText('운동·건강 · 헬스장')).toBeVisible();
  failed = true;
  await page.reload();
  await expect(page.getByText(/업종을 불러오지 못했어요/)).toBeVisible();
  await expect(page.locator('.purchase-guide-enter')).toHaveAttribute('href', guide.url);
});

test('legacy admission keeps the original order link and has no public invite', async ({ page }) => {
  await page.route('**/api/moonshot-industry?*', route => route.fulfill({ json: { industry: answer, guide: null, legacyOrder: order } }));
  await page.goto('/live-feedback-test?member=student&industry');
  await page.getByText('시작 안내 · 6기').click();
  await expect(page.getByRole('link', { name: '소통방 안내 열기' })).toHaveAttribute('href', '/purchase-onboarding?order=' + order);
  await expect(page.locator('.purchase-guide-url')).toHaveCount(0);
});

test('switching cohorts leaves only the selected industry summary and delivery panel', async ({ page }) => {
  const other = '33333333-3333-4333-8333-333333333333';
  const cohorts = [cohort, other].map((id, index) => ({ id, name: (6 - index) + '기', courses: { title: 'AI 문샷 챌린지' } }));
  await page.route('**/api/admin/purchase-onboarding/delivery*', route => route.fulfill({ json: { buyers: [], channels: {}, templates: [], history: [] } }));
  await page.route(/\/api\/admin\/purchase-onboarding(?:\?|$)/, route =>
    route.fulfill({ json: route.request().url().includes('?') ? { settings: guide } : { cohorts } }));
  await page.route('**/api/admin/moonshot-industry?*', route => route.fulfill({ json: {
    counts: [['교육·학원', new URL(route.request().url()).searchParams.get('cohort') === cohort ? 6 : 5]], missing: [],
  } }));
  await page.goto('/admin/purchase-onboarding-test');
  const picker = page.getByLabel('안내할 기수');
  const panels = page.getByRole('region', { name: '기수별 업종 현황' });
  for (const id of [cohort, other, cohort]) {
    await picker.selectOption(id);
    await expect(page.getByText(id === cohort ? /전체 6명 · 입력 6명/ : /전체 5명 · 입력 5명/)).toBeVisible();
    await expect(panels).toHaveCount(1);
    await expect(page.locator('#buyer-delivery')).toHaveCount(1);
  }
});
