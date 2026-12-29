import { test, expect } from '@playwright/test';
import { bankDatabase, checkout, manage, student, admin, cohort } from '../support/bank-database.mjs';

test('bank reservation to confirmation and invoice receipt on the same order', async ({ page }, info) => {
  test.setTimeout(60000);
  const db = await bankDatabase();
  try {
    const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
    const snapshot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (process.env.BANK_QA_DIR)
        await page.screenshot({
          path: process.env.BANK_QA_DIR + '/' + info.project.name + '-' + name + '.png',
          fullPage: !name.startsWith('admin') && !['checkout', 'invoice', 'cash'].includes(name),
          animations: 'disabled',
        });
    };
    await page.addInitScript(() => {
      (window as Window & { bankCheckoutFixture?: boolean }).bankCheckoutFixture = true;
    });
    let orderId = '';
    let payments = 0;
    let loggedOut = false;
    await page.route('**/fixture/toss', (route) => {
      payments++;
      return route.abort();
    });
    await page.route('**/api/coupons**', (route) =>
      route.fulfill({
        json: { couponCode: 'BANK_QA', couponName: '수강 할인', couponDiscount: 100000, totalAmount: 1950000 },
      }),
    );
    await page.route('**/api/purchase-onboarding**', (route) => route.fulfill({ json: {} }));
    await page.route('**/api/platform**', async (route) => {
      const req = route.request();
      if (req.method() === 'POST') {
        const body = req.postDataJSON();
        if (body.action === 'order') {
          expect(body.bank.kind).toBe('invoice');
          expect(body.agreed).toBe(true);
          const result = await checkout(db, body.bank, body.amount, body.coupon);
          orderId = result.orderId;
          return route.fulfill({ json: result });
        }
        expect(body.action).toBe('bank-manage');
        await manage(db, admin, body.orderId, body.operation, body.amount);
        return route.fulfill({ json: { ok: true } });
      }
      const isAdmin = page.url().includes('/admin/');
      if (loggedOut && isAdmin) return route.fulfill({ status: 401, json: { user: null, error: '로그인이 필요합니다.' } });
      const user = isAdmin
        ? { role: 'admin', id: admin, full_name: '관리자', email: 'admin@example.invalid' }
        : {
            role: 'member',
            id: student,
            full_name: '홍길동',
            phone: '01000000000',
            email: 'student@example.invalid',
          };
      const orders = await rows(
        'select o.*,to_jsonb(d) as bank from orders o join edu_bank_deposits d on d.order_id=o.id',
      );
      const pending = orders.filter((o) => o.status === 'pending');
      const data: Record<string, unknown> = {
        orders,
        order_summary: await rows(
          'select coalesce(sum(approved_amount),0)::int as "approvedRevenue",0 as "refundedRevenue",coalesce(sum(approved_amount),0)::int as "netRevenue" from payments',
        ),
        pending_deposit: pending.map((o) => ({ id: o.id, cohort_id: cohort })),
        order_filter_counts: [
          {
            all: orders.length,
            bank: pending.length,
            evidence: orders.filter((o) => o.status === 'paid' && !(o.bank as { issued_at: string }).issued_at)
              .length,
          },
        ],
      };
      for (const table of ['courses', 'cohorts', 'order_items', 'enrollments', 'payments'])
        data[table] = await rows('select * from ' + table);
      return route.fulfill({ json: { user, data } });
    });
    const show = async (selector: string, offset = 15) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, margin) => scrollTo(0, el.getBoundingClientRect().top + scrollY - margin), offset);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const radio = (name: string) => page.getByRole('radio', { name, exact: true });
    await page.goto('/checkout?cohort=' + cohort);
    await button('쿠폰 등록하기').click({ timeout: 10000 });
    await page.getByLabel('쿠폰 코드', { exact: true }).fill('BANK_QA');
    await button('등록').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await radio('무통장입금').check();
    await radio('카드·간편결제·실시간 계좌이체').check();
    await expect(page.locator('#depositor')).toHaveCount(0);
    await radio('무통장입금').check();
    await expect(page.locator('.ba-deposit-account')).toContainText('1,950,000원');
    await expect(radio('신청 안 함')).toBeChecked();
    await radio('현금영수증').check();
    await expect(radio('개인 소득공제')).toBeChecked();
    await page.locator('#proof-phone').fill('010-0000-0000');
    await page.locator('#proof-phone').blur();
    await show('.ba-deposit-depositor',88);
    await snapshot('cash');
    await radio('사업자 지출증빙').check();
    await expect(page.locator('#proof-registration')).toBeVisible();
    await radio('세금계산서').check();
    await page.locator('#proof-registration').fill('123');
    await button('필수 항목 한 번에 선택').click();
    await button('동의하고 입금 신청하기').click();
    await expect(page.locator('#proof-registration-error')).toBeVisible();
    expect(orderId).toBe('');
    await page.locator('#proof-registration').fill('123-45-67891');
    await page.locator('#proof-company').fill('온누리 스튜디오');
    await page.locator('#proof-owner').fill('김하늘');
    await page.locator('#depositor').fill('온누리 스튜디오');
    await expect(page.locator('#proof-contact')).toHaveValue('홍길동');
    await page.locator('#depositor').blur();
    await show('.ba-deposit-switch', info.project.name==='mobile'?17:96);
    await snapshot('checkout');
    await show('.ba-deposit-depositor', 88);
    await snapshot('invoice');
    await button('동의하고 입금 신청하기').click();
    await expect(page.getByText('입금을 기다리고 있습니다.')).toBeVisible();
    await snapshot('waiting');
    expect(await rows('select id from enrollments')).toHaveLength(0);
    await page.getByText('마이페이지에서 다시 보기').click();
    await expect(page.locator('.order-card')).toContainText('입금 대기');
    await page.getByText('신청 정보 보기').click();
    await expect(page.locator('.order-card')).toContainText('123-45-67891');
    await page.evaluate(() => window.scrollTo(0,0));
    await snapshot('orders');
    await page.goto('/checkout?cohort=' + cohort);
    await expect(page).toHaveURL(new RegExp('/order-complete[?]order=' + orderId));
    await page.goto('/admin/orders');
    const filter = page.getByRole('button', {name:/입금 대기.*1/});
    await Promise.all([
      page.waitForRequest(req => new URL(req.url()).searchParams.get('quick') === 'bank', {timeout:5000}),
      filter.click({timeout:5000}),
    ]);
    await page.getByRole('button', {name:/^전체\s*1$/}).click({timeout:5000});
    await button('상세').first().click({ timeout: 10000 });
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText('온누리 스튜디오');
    await button('입금 확인').click();
    await expect(button('입금 확인 확정')).toBeVisible();
    await button('입금 확인 확정').scrollIntoViewIfNeeded();
    await snapshot('admin-confirm');
    await button('입금 확인 확정').click();
    await expect(button('발급 완료')).toBeVisible();
    expect(await rows("select id from enrollments where status='active'")).toHaveLength(1);
    const link = '/admin/orders?order=' + orderId;
    loggedOut = true;
    await page.goto(link);
    const login = page.getByRole('link', {name: '로그인하기', exact: true});
    await expect(login).toHaveAttribute('href', '/login?next=' + encodeURIComponent(link));
    await expect(drawer).toHaveCount(0);
    loggedOut = false;
    await Promise.all([
      page.waitForRequest(req => req.url().includes('/api/platform') && new URL(req.url()).searchParams.get('order') === orderId),
      page.goto(link),
    ]);
    await expect(drawer).toContainText('세금계산서');
    await expect(drawer.getByText('123-45-67891')).toBeHidden();
    await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(drawer).toHaveCount(0);
    await page.goto(link);
    await expect(button('발급 완료')).toBeVisible();
    await drawer.getByText('신청 정보 보기').click();
    await expect(drawer).toContainText('123-45-67891');
    await page.locator('.ba-bank-admin').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await snapshot('admin-issue');
    await button('발급 완료').click();
    await button('발급 완료 확정').click();
    await expect(drawer).toContainText('세금계산서 · 발급 완료');
    await page.goto('/order-complete?order=' + orderId);
    await expect(page.getByText('세금계산서 · 발급 완료')).toBeVisible();
    await snapshot('issued');
    expect(payments).toBe(0);
  } finally {
    await db.close();
  }
});
