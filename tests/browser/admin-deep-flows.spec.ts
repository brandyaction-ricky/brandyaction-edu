import { expect, test } from '@playwright/test';

test('edit product with every section in view and keep unsaved product on link cancellation', async ({ page }) => {
  await page.goto('/admin-pilot-editor-test');
  const groups = page.getByRole('tablist', { name: '상품 편집 영역' });
  const tabs = groups.getByRole('tab');
  await expect(tabs).toHaveCount(6);
  await expect(page.locator('.product-setup-guide')).toHaveCount(0);
  for (const tab of await tabs.all()) {
    await expect(tab).toBeInViewport({ ratio: 0.98 });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#' + await tab.getAttribute('aria-controls'))).toBeVisible();
  }
  await tabs.first().click();
  const title = page.getByRole('textbox', { name: '상품명', exact: true });
  await title.fill('공개 전 확인할 합성 상품');
  const prompts: string[] = [];
  page.on('dialog', async d => { prompts.push(d.message()); await d.dismiss(); });
  await page.getByRole('link', { name: '결제 후 안내 설정' }).click();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('상품 정보');
  await expect(title).toHaveValue('공개 전 확인할 합성 상품');
  await page.getByRole('button', { name: '저장하기', exact: true }).click();
  await expect(page.getByText('합성 상품 저장 완료')).toBeVisible();
  await page.getByRole('button', { name: '목록으로' }).click();
  await page.getByRole('button', { name: '공개 전 확인할 합성 상품 수정', exact: true }).click();
  await expect(title).toHaveValue('공개 전 확인할 합성 상품');
  expect(prompts).toHaveLength(1);
});

for (const menu of ['missions', 'diagnosis-management', 'landing', 'orders']) {
  test(menu + ' controls fit without sideways scrolling or clipped actions', async ({ page }) => {
    await page.goto('/admin-ux-audit-test?menu=' + menu);
    const group = page.locator({
      missions: '.admin-content-tabs',
      'diagnosis-management': '.diagnosis-management-filters',
      landing: '.tracking-context-row',
      orders: '[aria-label="기간 빠른 선택"]',
    }[menu]!);
    await expect(group).toBeVisible();
    const controls = group.locator(':scope > button, :scope > a');
    expect(await controls.count()).toBeGreaterThan(0);
    expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    for (const action of await controls.all()) {
      const result = await action.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.height >= 44 && rect.width >= 44 && el.scrollWidth <= el.clientWidth + 1;
      });
      expect(result, await action.innerText()).toBe(true);
    }
  });
}

test('completion guide retries failed reads, protects both drafts and reloads only the saved cohort', async ({ page }) => {
  const settings = new Map<string, { label: string; url: string; message?: string }>();
  const posts: string[] = [];
  let first = true, failRead = true, failSave = true;
  await page.route('**/api/admin/purchase-onboarding**', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST') posts.push(url.pathname);
    if (url.pathname.endsWith('/delivery')) return route.fulfill({ json: { buyers: [], templates: [], channels: { sms: true }, history: [] } });
    if (request.method() === 'POST') {
      if (failSave) { failSave = false; return route.fulfill({ status: 503, body: '<html>temporary</html>' }); }
      const body = request.postDataJSON();
      settings.set(body.cohort, body.settings);
      return route.fulfill({ json: { settings: body.settings } });
    }
    const cohort = url.searchParams.get('cohort');
    if (first) { return route.fulfill({ status: 502, body: '<html>down</html>' }); }
    if (cohort && failRead) { failRead = false; return route.abort(); }
    return route.fulfill({ json: cohort ? { settings: settings.get(cohort) ?? null }
      : { cohorts: ['a','b'].map(id => ({ id, name: '가상 ' + id, courses: { title: '합성 수업' } })) } });
  });
  await page.goto('/admin/purchase-onboarding-test');
  const select = page.getByLabel('안내할 기수');
  const msg = page.getByLabel('안내 메시지 (선택)');
  const reload = page.getByRole('button', { name: '다시 불러오기' });
  await expect(page.getByRole('alert')).toContainText('기수 목록');
  first = false;
  await reload.click();
  await select.selectOption('a');
  await expect(page.getByRole('alert')).toContainText('이 기수');
  await reload.click();
  await msg.fill('가상 A 전용 안내');
  const prompts: string[] = [];
  page.on('dialog', async d => { prompts.push(d.message()); await d.dismiss(); });
  await select.selectOption('b');
  await expect(select).toHaveValue('a');
  await expect(msg).toHaveValue('가상 A 전용 안내');
  expect(prompts).toHaveLength(1);
  const save = page.getByRole('button', { name: '설정 저장' });
  await save.click();
  await expect(page.getByRole('alert')).toContainText('저장 결과');
  await expect(msg).toHaveValue('가상 A 전용 안내');
  await save.click();
  await expect(page.locator('#completion-settings [role=status]')).toContainText('표시합니다');
  await select.selectOption('b');
  await expect(msg).toHaveValue('');
  await select.selectOption('a');
  await expect(msg).toHaveValue('가상 A 전용 안내');
  expect(prompts).toHaveLength(1);
  const sms = page.getByRole('textbox', { name: '문자 내용', exact: true });
  await sms.fill('발송하지 않는 임시 문구');
  await select.selectOption('b');
  await expect(select).toHaveValue('a');
  await expect(sms).toHaveValue('발송하지 않는 임시 문구');
  expect(prompts).toHaveLength(2);
  expect([...settings.keys()]).toEqual(['a']);
  expect(posts).toEqual(['/api/admin/purchase-onboarding', '/api/admin/purchase-onboarding']);
});


const catalogCases = [
  ['cohorts', 'cohorts', 'name'],
  ['contents', 'lesson_contents', 'vod_url'],
  ['testimonials', 'review_videos', 'title'],
  ['articles', 'articles', 'title'],
  ['banners', 'site_banners', 'eyebrow'],
  ['tags', 'crm_tags', 'name'],
  ['coupons', 'coupons', 'name'],
  ['customers', 'profiles', 'full_name'],
  ['product-reviews', 'reviews', 'is_featured'],
] as const;
for (const [menu, table, field] of catalogCases) {
  test(menu + ' editor preserves input on Escape and lets the operator explicitly discard', async ({ page }) => {
    const course = '22222222-2222-4222-8222-222222222222';
    const item = { id: '11111111-1111-4111-8111-111111111111', name: '합성 편집 검수', title: '합성 편집 검수',
      full_name: '합성 담당자', status: 'active', role: 'student', is_active: true, is_published: true,
      email: 'test@example.test', course_id: course, cohort_code: 'qa', price: 1000, capacity: 20,
      slug: 'qa-sample', video_url: 'https://example.test/video', reviewer_name: '예시', tag_kind: 'manual',
      code: 'SAMPLE', product_scope: 'all', discount_type: 'fixed', discount_value: 500, content_type: 'column',
      created_at: '2026-12-01T00:00:00Z' };
    const data = { curriculum_weeks: [], curriculum_lessons: [], curriculum_tracks: [], enrollments: [],
      courses: [{ id: course, title: '가상 연습 과정', category: 'paid_class' }], profiles: [item], [table]: [item] };
    const writes: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/api/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'GET') { writes.push(path); return route.abort(); }
      if (path === '/api/admin/ad-controls') return route.fulfill({ json: {} });
      return route.fulfill({ json: { user: { id: 'operator-test', role: 'admin', full_name: '합성 관리자' },
        data, pagination: { page: 1, pageSize: 100, total: 1 }, rows: [], items: [], total: 0 } });
    });
    await page.goto('/admin/' + menu + '?navigationFixture=1');
    const main = page.locator('#admin-content');
    if (menu === 'cohorts') {
      await main.getByRole('link', { name: '광고비 증액 관리' }).click();
      await expect(main.getByRole('alert')).toContainText('광고');
      await expect(main.getByRole('heading', { name: '광고비 증액 관리' })).toBeInViewport();
      await main.getByRole('link', { name: '기수 목록으로 돌아가기' }).click();
      await expect(main.locator('#catalog-shortcuts')).toBeInViewport();
    }
    const opener = main.getByRole('button', { name: /^수정$|^설정$|^조건설정$|^상세$|^검토$|^합성 편집 검수|^합성 담당자/ }).last();
    const dialog = page.getByRole('dialog').last();
    await opener.click();
    const control = dialog.locator('[name="' + field + '"]').first();
    await expect(control).toBeVisible();
    const confirmations: string[] = [];
    page.on('dialog', async prompt => {
      confirmations.push(prompt.message());
      if (confirmations.length === 2) await prompt.accept();
      else await prompt.dismiss();
    });
    if (field === 'is_featured') await control.check();
    else await control.fill('draft-sample');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    if (field === 'is_featured') await expect(control).toBeChecked();
    else await expect(control).toHaveValue('draft-sample');
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
    await expect(dialog).toHaveCount(0);
    await opener.click();
    await expect(dialog).toBeVisible();
    if (field === 'is_featured') await expect(control).not.toBeChecked();
    else await expect(control).not.toHaveValue('draft-sample');
    await dialog.getByRole('button', { name: '닫기', exact: true }).first().click();
    await expect(dialog).toHaveCount(0);
    expect(confirmations).toHaveLength(2);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('short mission title retains its editing target', async ({ page }) => {
  await page.goto('/admin-ux-audit-test?menu=missions');
  const title = page.locator('.mission-copy .title-btn').first();
  await expect(title).toBeVisible();
  await title.locator('strong').evaluate(el => { el.textContent = '봄'; });
  const rect = await title.boundingBox();
  expect(Math.min(rect!.width, rect!.height)).toBeGreaterThanOrEqual(44);
});
