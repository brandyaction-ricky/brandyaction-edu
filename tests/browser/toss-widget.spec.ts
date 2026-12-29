import { test, expect } from '@playwright/test';

test.skip(process.env.FIXTURE_TOSS_WIDGET_ENABLED !== 'true', 'Widget fixture is opt-in.');
const cohort = '00000000-0000-4000-8000-000000000001';
test('manual deposit stays available with the widget and copying the account never submits an order', async ({page, context}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  let orders = 0;
  await page.route('**/fixture/order', async route => { orders++; await route.fulfill({json:{error:'No order expected'}}); });
  await page.goto('/coupon-checkout-test?cohort='+cohort);
  await page.getByRole('radio',{name:'무통장입금'}).check();
  await expect(page.getByRole('heading',{name:'무통장입금 정보',exact:true})).toBeVisible();
  await expect(page.getByText('테스트 결제수단')).toBeHidden();
  await expect(page.getByRole('link',{name:'입금 후 카카오톡 채널 문의'})).toHaveCount(0);
  await page.getByRole('button',{name:'계좌번호 복사',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('계좌번호를 복사했습니다.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('954201-00-094916');
  expect(orders).toBe(0);
});

test('widget uses the quoted amount, and never requests payment if the order amount changes', async ({page}) => {
  const amounts: number[] = [];
  let requested = 0;
  await page.route('**/fixture/toss-amount', async route => { amounts.push(route.request().postDataJSON().value); await route.fulfill({json:{ok:true}}); });
  await page.route('**/fixture/toss', async route => { requested++; await route.fulfill({json:{ok:true}}); });
  await page.route('**/fixture/order', route => route.fulfill({json:{orderId:'order',orderNumber:'EDU-WIDGET-QA',totalAmount:71000}}));
  await page.route('**/api/coupons**', route => route.fulfill({json:{couponCode:'NORMAL_QA',couponName:'등록한 할인 쿠폰',couponDiscount:8000,totalAmount:72000}}));
  await page.goto('/coupon-checkout-test?cohort='+cohort);
  await expect(page.getByText('테스트 결제수단')).toBeVisible();
  await page.getByRole('button',{name:'쿠폰 등록하기',exact:true}).click();
  await page.getByLabel('쿠폰 코드',{exact:true}).fill('NORMAL_QA');
  await page.getByRole('button',{name:'등록',exact:true}).click();
  await expect.poll(() => amounts.at(-1)).toBe(72000);
  await page.locator('input[name="agreement"]').check();
  await page.getByRole('button',{name:'동의하고 결제창 열기',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('결제 금액이 변경됐습니다');
  expect(requested).toBe(0);
});

test('widget requests payment only after matching the server amount', async ({page}) => {
  await page.route('**/fixture/toss-amount',route=>route.fulfill({json:{ok:true}}));
  await page.route('**/fixture/order',route=>route.fulfill({json:{orderId:'order',orderNumber:'EDU-WIDGET-QA',totalAmount:80000}}));
  await page.route('**/fixture/toss',route=>route.fulfill({json:{ok:true}}));
  await page.goto('/coupon-checkout-test?cohort='+cohort);
  await page.locator('input[name="agreement"]').check();
  const pending=page.waitForRequest('**/fixture/toss');
  await page.getByRole('button',{name:'동의하고 결제창 열기',exact:true}).click();
  const request=(await pending).postDataJSON();
  expect(request.orderId).toBe('EDU-WIDGET-QA');
  expect(request.successUrl).toContain('integration=widget');
  expect(request.method).toBeUndefined();
});

test('changing a coupon while the order is being created cannot start a payment', async ({page}) => {
  let releaseOrder!: () => void;
  const orderHeld = new Promise<void>(resolve => { releaseOrder = resolve; });
  let orderStarted!: () => void;
  const orderRequest = new Promise<void>(resolve => { orderStarted = resolve; });
  let requested = 0;
  await page.route('**/fixture/toss-amount', route => route.fulfill({json:{ok:true}}));
  await page.route('**/fixture/toss', async route => { requested++; await route.fulfill({json:{ok:true}}); });
  await page.route('**/fixture/order', async route => { orderStarted(); await orderHeld; await route.fulfill({json:{orderId:'order',orderNumber:'EDU-WIDGET-QA',totalAmount:80000}}); });
  await page.route('**/api/coupons**', route => route.fulfill({json:{couponCode:'NORMAL_QA',couponName:'등록한 할인 쿠폰',couponDiscount:8000,totalAmount:72000}}));
  await page.goto('/coupon-checkout-test?cohort='+cohort);
  await page.locator('input[name="agreement"]').check();
  await page.getByRole('button',{name:'동의하고 결제창 열기',exact:true}).click();
  await orderRequest;
  await expect(page.getByRole('button',{name:'처리 중...',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'쿠폰 등록하기',exact:true}).click();
  await page.getByLabel('쿠폰 코드',{exact:true}).fill('NORMAL_QA');
  await page.getByRole('button',{name:'등록',exact:true}).click();
  await expect(page.getByText('등록한 할인 쿠폰', {exact:true})).toBeVisible();
  releaseOrder();
  await expect(page.getByRole('alert')).toContainText('결제 금액이 변경됐습니다');
  expect(requested).toBe(0);
});

const url='/coupon-checkout-test?cohort=00000000-0000-4000-8000-000000000001';

test('checkout action stays reachable on narrow screens and opens the single agreement above it', async ({page}, testInfo) => {
  let orders = 0;
  await page.route('**/fixture/toss-amount', route=>route.fulfill({json:{ok:true}}));
  await page.route('**/fixture/order', route=>{ orders++; return route.fulfill({json:{error:'No order expected'}}); });
  await page.goto(url);
  const action=page.getByRole('button',{name:'필수 항목 한 번에 선택',exact:true});
  const bar=page.locator('.checkout-submit');
  await expect(action).toHaveCount(1);
  await expect(action).toBeEnabled();
  const narrow=testInfo.project.use.viewport!.width<=1024;
  await expect(bar).toHaveCSS('position',narrow?'fixed':'static');
  if (!narrow) return;
  const assertOnScreen=async(button=action)=>{
    const box=(await button.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y+box.height).toBeLessThanOrEqual(testInfo.project.use.viewport!.height);
    expect(box.x+box.width).toBeLessThanOrEqual(testInfo.project.use.viewport!.width);
  };
  await assertOnScreen();
  await page.getByRole('link',{name:'필수 약관 확인',exact:true}).click();
  const agreement=page.locator('#checkout-agreement');
  await expect(agreement).toBeFocused();
  await expect(agreement).not.toBeChecked();
  const text=(await page.locator('.check-group').boundingBox())!;
  expect(text.y).toBeGreaterThanOrEqual(0);
  expect(text.y+text.height).toBeLessThan((await bar.boundingBox())!.y);
  await action.click();
  await expect(agreement).toBeChecked();
  const continueButton=page.getByRole('button',{name:'동의하고 결제창 열기',exact:true});
  await expect(continueButton).toBeEnabled();
  expect(orders).toBe(0);
  await page.getByRole('heading',{name:'주문·결제',exact:true}).scrollIntoViewIfNeeded();
  await assertOnScreen(continueButton);
  await expect(page.locator('input[name="agreement"]')).toHaveCount(1);
});

test('floating amount follows coupons including zero and remains below the coupon dialog', async ({page}, testInfo) => {
  await page.route('**/fixture/toss-amount', route=>route.fulfill({json:{ok:true}}));
  await page.route('**/api/coupons**',route=>route.fulfill({json:{couponCode:'FREE_QA',couponName:'가상 무료 쿠폰',couponDiscount:80000,totalAmount:0}}));
  await page.goto(url);
  await page.getByRole('button',{name:'쿠폰 등록하기',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // A fixed checkout action must never sit over the dialog's registration button.
  await page.getByLabel('쿠폰 코드',{exact:true}).fill('FREE_QA');
  await page.getByRole('button',{name:'등록',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.cost-total strong')).toHaveText('0원');
  if(testInfo.project.use.viewport!.width<=1024) await expect(page.locator('.checkout-submit-amount strong')).toHaveText('0원');
  await expect(page.getByRole('button',{name:'필수 항목 한 번에 선택',exact:true})).toBeEnabled();
  await page.locator('#checkout-agreement').check();
  await expect(page.getByRole('button',{name:'동의하고 무료 신청하기',exact:true})).toBeEnabled();
});

test('card installment notice follows the amount after the coupon', async ({page}) => {
  await page.route('**/api/coupons**', route => route.fulfill({json:{couponCode:'NORMAL_QA',couponName:'할인',couponDiscount:30001,totalAmount:49999}}));
  await page.goto('/coupon-checkout-test?cohort='+cohort);
  const notice = page.getByText('신용카드 2~12개월 무이자 할부',{exact:true});
  await expect(notice).toBeVisible();
  await expect(page.getByText(/우리카드와 비씨\(BC\)카드를 제외/)).toBeVisible();
  await page.getByRole('button',{name:'쿠폰 등록하기',exact:true}).click();
  await page.getByLabel('쿠폰 코드',{exact:true}).fill('normal_qa');
  await page.getByRole('button',{name:'등록',exact:true}).click();
  await expect(notice).toHaveCount(0);
});
