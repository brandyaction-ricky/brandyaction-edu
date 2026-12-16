import { test, expect, type Page } from '@playwright/test';

async function openMenu(page: Page) {
  const opener = page.getByRole('button', {name:'관리자 메뉴 열기'});
  if (await opener.isVisible()) await opener.click();
  return page.locator('#admin-sidebar');
}

test('staff menu counts only accessible destinations and handles no match', async ({page}) => {
  await page.goto('/admin-ux-audit-test?restricted=1');
  const menu = await openMenu(page);
  const search = menu.getByRole('searchbox');
  await search.fill('문자');
  await expect(menu.getByRole('status')).toHaveText('1개 메뉴');
  await expect(menu.locator('nav a')).toHaveCount(1);
  await expect(menu.locator('nav a')).toHaveAttribute('href','/admin/templates');
  await search.fill('환불');
  await expect(menu.getByRole('status')).toContainText('0개 메뉴');
  await expect(menu.locator('nav a')).toHaveCount(0);
  await menu.getByRole('button',{name:'메뉴 검색 지우기'}).click();
  await expect(search).toBeFocused();
  await expect(menu.locator('a[href="/admin/orders"]')).toHaveCount(0);
});

test('a single matching task opens on Enter', async ({page}) => {
  await page.goto('/admin-ux-audit-test?menu=questions');
  const menu = await openMenu(page);
  const search = menu.getByRole('searchbox');
  await search.fill('주문 결제');
  await expect(menu.getByRole('status')).toHaveText('1개 메뉴');
  await search.fill('환불 주문');
  await expect(menu.locator('nav a')).toHaveAttribute('href','/admin/orders');
  await search.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/admin/orders');
});

test('narrow and short screens retain first and last menu links and keyboard return',async ({page}) => {
  for (const size of [{width:320,height:640},{width:844,height:390}]) {
    await page.setViewportSize(size);
    await page.goto('/admin-ux-audit-test?menu=questions');
    const menu = await openMenu(page);
    for (const href of ['/admin/questions','/admin/staff','/','/my/profile']) {
      const link = menu.locator('a[href="'+href+'"]:visible').last();
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport();
      await link.click({trial:true});
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'관리자 메뉴 열기'})).toBeFocused();
    await page.goto('/learning-overview-test');
    await expect(page.locator('.account-aside a[href="/my/classes"]')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('incomplete N6 payload can be reloaded without starting an attempt',async ({page}) => {
  let calls = 0, recovered = false;
  await page.route('**/api/platform/diagnosis/session', route => {
    expect(route.request().method()).toBe('GET');
    calls++;
    return route.fulfill({json:recovered ? {state:'not_started',offers:[]} : {}});
  });
  await page.goto('/diagnosis-test');
  await expect(page.getByRole('alert')).toContainText('검사 문항');
  const before = calls;
  recovered = true;
  await page.getByRole('button',{name:'다시 불러오기'}).click();
  await expect(page.getByText(/현재 계정에 이용 가능한 N6 검사가 없습니다/)).toBeVisible();
  expect(calls).toBe(before + 1);
});
