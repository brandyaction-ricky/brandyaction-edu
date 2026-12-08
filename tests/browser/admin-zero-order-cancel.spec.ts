import { expect, test, type Page } from '@playwright/test';

async function ordersPage(page: Page, role = 'admin') {
  let cancelled = false;
  let submissions = 0;
  const orders = ['coupon', 'free', 'paid', 'payment-record', 'pending'].map(id => ({
    id, order_number: 'QA-' + id, status: id === 'pending' ? 'pending' : 'paid',
    subtotal: ['coupon', 'paid'].includes(id) ? 25000 : 0, discount_amount: id === 'coupon' ? 25000 : 0,
    total_amount: id === 'paid' ? 25000 : 0, created_at: '2026-12-01T10:00:00Z',
  }));
  await page.route('**/api/platform?**', route => route.fulfill({ json: {
    user: { id: 'operator', role, permissions: { orders: true } },
    data: {
      orders: orders.map(o => o.id === 'coupon' && cancelled ? { ...o, status: 'cancelled' } : o),
      order_items: orders.map(o => ({ id: o.id + '-item', order_id: o.id, item_name: o.order_number })),
      payments: [{ id: 'p', order_id: 'payment-record', approved_amount: 0 }],
      enrollments: orders.map(o => ({ id: o.id + '-enrollment', order_item_id: o.id + '-item',
        status: o.id === 'coupon' && cancelled ? 'revoked' : 'active',
        created_at: o.created_at, revoked_at: o.id === 'coupon' && cancelled ? '2026-12-08T02:00:00Z' : null })),
    }, pagination: { page: 1, pageSize: 100, total: orders.length },
  } }));
  await page.route('**/api/coupons', async route => {
    expect(route.request().postDataJSON()).toEqual({ action: 'cancel-zero', orderId: 'coupon' });
    submissions++;
    if (submissions === 1) return route.fulfill({ status: 503, json: { error: '잠시 후 다시 시도해 주세요.' } });
    cancelled = true;
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/public-data-test?publicScreen=admin/orders');
  const open = async (id: string) => {
    await page.getByRole('row').filter({ has: page.getByText('QA-' + id, { exact: true }).first() }).getByRole('button', { name: '상세' }).click();
  };
  return { open, submissions: () => submissions };
}

test('administrator cancels only the selected zero-cost enrollment after confirmation', async ({ page }) => {
  const { open, submissions } = await ordersPage(page);
  await open('coupon');
  const drawer = page.getByRole('dialog');
  const cancel = drawer.getByRole('button', { name: '수강 취소', exact: true });
  page.once('dialog', dialog => dialog.dismiss());
  await cancel.click();
  expect(submissions()).toBe(0);
  page.once('dialog', dialog => dialog.accept());
  await cancel.click();
  await expect(drawer.getByRole('alert').filter({ hasText: '잠시 후' })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await cancel.click();
  await expect(drawer.getByText('수강 권한 회수', { exact: true })).toBeVisible();
  await expect(cancel).toHaveCount(0);
  expect(submissions()).toBe(2);
  await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
  await open('free');
  await expect(cancel).toBeVisible();
  for (const id of ['paid', 'payment-record', 'pending']) {
    await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
    await open(id);
    await expect(cancel).toHaveCount(0);
  }
});

test('order staff can view a zero-cost order without the administrator cancellation action', async ({ page }) => {
  const { open } = await ordersPage(page, 'staff');
  await open('coupon');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: '수강 취소', exact: true })).toHaveCount(0);
});
