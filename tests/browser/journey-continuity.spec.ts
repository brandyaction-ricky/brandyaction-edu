import { expect, test } from '@playwright/test';

test('guest can return to a filtered catalog and reset even a pending search', async ({ page, viewport }) => {
  await page.route('**/api/platform?**', route => route.fulfill({ json: {
    user: null, support: {}, data: {
      courses: [{ id: 'open', slug: 'open', title: '실행 무료 클래스', category: 'free', list_price: 0 }],
      cohorts: [], catalog_counts: [{ id: 'catalog', free: 1, paid: 0, digital: 0 }],
    }, pagination: { page: 1, pageSize: 12, total: 1 },
  }}));
  await page.goto('/public-data-test?publicScreen=classes&navigationFixture=1&type=free&q=실행&code=private');
  const header = page.locator('.site-header');
  const login = header.getByRole('link', { name: '로그인', exact: true });
  const next = '/classes?' + new URLSearchParams({ type: 'free', q: '실행' });
  await expect(login).toHaveAttribute('href', '/login?next=' + encodeURIComponent(next));
  const mobile = viewport!.width <= 900;
  if (mobile) await header.getByRole('button', { name: '메뉴 열기' }).click();
  const menu = header.getByRole('navigation', { name: mobile ? '모바일 메뉴' : '주 메뉴' });
  await expect(menu.locator('[aria-current=page]')).toHaveText('무료 클래스');
  if (mobile) await page.keyboard.press('Escape');
  const search = page.getByRole('searchbox', { name: '클래스 검색' });
  await expect(page.getByRole('status').filter({ hasText: '무료 클래스 · 1개' })).toBeVisible();
  await search.fill('   진행 중');
  await page.getByRole('button', { name: '조건 지우기' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(page).not.toHaveURL(/[?&](q|type)=/);
  await search.fill('   ');
  await expect(page.locator('.course-card')).toHaveCount(1);
});

test('member menu dismisses with Escape and restores its trigger', async ({ page, viewport }) => {
  await page.route('**/api/platform?**', route => route.fulfill({ json: {
    user: { id: 'synthetic-member', full_name: '검수 회원', role: 'student', email: 'qa@example.test' },
    data: {}, support: {},
  }}));
  await page.goto('/member-header-test');
  await expect(page.getByRole('button', { name: '내 프로필 메뉴' })).toBeVisible();
  const mobile = viewport!.width <= 680;
  const trigger = page.getByRole('button', { name: mobile ? '메뉴 열기' : '내 프로필 메뉴' });
  await trigger.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  const profile = page.getByRole('button', { name: '내 프로필 메뉴' });
  await profile.click();
  await expect(page.locator('#main')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(page.locator('#main')).not.toHaveAttribute('inert', '');
  await expect(profile).toBeFocused();
});

test('signup passwords stay private when switching fields and reopening', async ({ page }) => {
  await page.goto('/public-data-test?publicScreen=signup');
  const email = page.getByRole('button', { name: '이메일로 회원가입' });
  await email.click();
  const first = page.locator('input[name=password]');
  const second = page.locator('input[name=confirm]');
  await expect(first).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '비밀번호 보기', exact: true }).click();
  await expect(first).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: '비밀번호 확인 보기' }).click();
  await expect(first).toHaveAttribute('type', 'password');
  await expect(second).toHaveAttribute('type', 'text');
  await email.click();
  await email.click();
  await expect(second).toHaveAttribute('type', 'password');
});

test('order display and inclusive day filters agree across Korean midnight', async ({ page }) => {
  await page.goto('/learning-overview-test?view=orders&orderDays');
  const list = page.locator('.order-card');
  await expect(list.filter({ hasText: 'DAY-TWO' })).toContainText('2026.12.25');
  await page.getByLabel('주문일 시작').fill('2026-12-25');
  await expect(list).toHaveCount(1);
  await expect(list).toContainText('DAY-TWO');
  await page.getByLabel('주문일 종료').fill('2026-12-24');
  await expect(page.getByRole('alert')).toContainText('시작일');
  await page.getByLabel('주문일 종료').fill('2026-12-26');
  await page.getByLabel('주문일 시작').fill('2026-12-26');
  await page.getByRole('button', { name: '전체 주문 보기' }).click();
  await expect(list).toHaveCount(2);
});

test('member subpages keep a way back without duplicate empty filters', async ({ page }) => {
  for (const section of ['missions', 'resources']) {
    await page.goto('/learning-overview-test?view=' + section + '&scenario=empty');
    await expect(page.locator('.account-nav [aria-current=location]')).toHaveText('내 클래스');
    await expect(page.locator('.account-main').getByRole('link', { name: '내 클래스', exact: true })).toHaveAttribute('href', '/my/classes');
    await expect(page.locator('.account-main .empty')).toHaveCount(1);
    await expect(page.locator('.member-mission-tabs')).toHaveCount(0);
  }
});

test('staff keyboard navigation stays within permitted menu results', async ({ page, viewport }) => {
  await page.goto('/admin-ux-audit-test?restricted=1');
  if (viewport!.width <= 1024) await page.getByRole('button', { name: '관리자 메뉴 열기' }).click();
  const search = page.getByRole('searchbox', { name: '관리자 메뉴 찾기' });
  await search.fill('문자');
  await search.press('ArrowDown');
  const links = page.locator('#admin-sidebar nav a.nav-link');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(search).toBeFocused();
  await search.press('ArrowUp');
  await expect(links.last()).toBeFocused();
  await expect(links.filter({ hasText: '캠페인 발송' })).toHaveCount(0);
});

test('unexpected review responses are recoverable without leaving the dialog', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/product-reviews?**', route => {
    if (!route.request().url().includes('context=1') || ++attempts === 1)
      return route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Unavailable</html>' });
    return route.fulfill({ json: { enrollmentId: 'synthetic', review: null } });
  });
  await page.goto('/product-reviews-test');
  await page.getByRole('button', { name: '리뷰 작성', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('수강권을 확인하지 못했어요');
  await expect(page.locator('body')).not.toContainText('Unexpected token');
  await dialog.getByRole('button', { name: '수강권 다시 확인' }).click();
  await expect(dialog.getByRole('textbox', { name: '수강 경험' })).toBeVisible();
  expect(attempts).toBe(2);
});

test('live feedback tracks filled answers separately from optional permissions', async ({ page }) => {
  await page.goto('/live-feedback-test');
  const progress = page.getByRole('progressbar', { name: '답변을 입력한 항목' });
  await expect(progress).toHaveAttribute('value', '0');
  await page.getByLabel('현재 퍼널 상태').fill('문의');
  await page.getByLabel('퍼널별 숫자').fill('  ');
  await expect(progress).toHaveAttribute('value', '1');
  await page.getByLabel('퍼널별 숫자').fill('모름');
  await expect(progress).toHaveAttribute('value', '2');
  await expect(page.locator('input:checked')).toHaveCount(0);
});

test('좁은 화면에서도 수강 신청 전 가격을 확인할 수 있다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.goto('/classes/visibility-paid');
  const bar = page.locator('aside.product-mobile-cta');
  await expect(bar.locator('.cta-price')).toContainText('10,000원');
  await expect(bar.locator('.cta-price')).toBeInViewport({ ratio: 1 });
  await expect(bar.getByRole('link', { name: '수강 신청하기' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('시작 안내는 일시 오류, 로그인 만료, 주문 없음에 맞는 다음 행동을 제공한다', async ({ page }) => {
  const path = '/purchase-onboarding?order=test-order&step=guide';
  const statuses = [503, 401, 404];
  await page.route('**/api/purchase-onboarding*', route => route.fulfill({ status: statuses.shift(), json: {} }));
  await page.goto(path);
  await expect(page.getByRole('alert')).toContainText('잠시 후 다시 시도');
  await expect(page.getByRole('list', { name: '시작 준비 단계' })).toHaveCount(0);
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(page.getByRole('link', { name: '로그인하기' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent(path));
  await page.reload();
  await expect(page.getByRole('link', { name: '신청·주문 내역 확인' })).toHaveAttribute('href', '/my/orders');
});

test('상품 정가가 누락돼도 기수에 결제 금액이 있으면 무료로 표시하지 않는다', async ({ page }) => {
  await page.goto('/coupon-checkout-test?cohort=00000000-0000-4000-8000-000000000001');
  const summary = page.locator('section').filter({ has: page.getByRole('heading', { name: '신청 상품' }) }).first();
  await expect(summary).toContainText('80,000원');
  await expect(summary).toContainText('유료 클래스');
  await expect(summary).not.toContainText('무료 클래스');
});
