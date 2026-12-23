import { test, expect, type Page } from '@playwright/test';

async function fillAbsent(page: Page) {
  for (const key of ['creative_urls', 'landing_url', 'product_package']) {
    await page.locator('[name=' + key + ']').fill('없음');
  }
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('student and graduate entry is limited to members with a paid course', async ({ page }) => {
  for (const section of ['classes', 'dashboard']) {
    for (const member of ['student', 'graduate', 'expired', 'free', 'admin', 'staff']) {
      await page.goto('/live-feedback-test?member=' + member + '&section=' + section);
      await expect(page.getByRole('heading', { name: section === 'classes' ? '내 클래스' : '마이페이지', exact: true })).toBeVisible();
      const entry = page.locator('a[href="/live-feedback"]');
      if (member === 'free') await expect(entry).toHaveCount(0);
      else {
        await expect(entry).toBeVisible();
        if (member === 'admin' || member === 'staff') await expect(entry).toContainText('미리보기');
        else await expect(entry).toContainText('신청');
        await noOverflow(page);
      }
    }
  }
});

test('direct links deny both guests and ineligible accounts', async ({ page }) => {
  await page.goto('/live-feedback-test?guest=1');
  await expect(page.getByRole('link', { name: '로그인하고 수강권 확인하기' })).toHaveAttribute('href', '/login?next=%2Flive-feedback');
  await expect(page.locator('form')).toHaveCount(0);
  await page.goto('/live-feedback-test?denied=1');
  await expect(page.getByText(/졸업생은 수강 기간이 끝나도/)).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await noOverflow(page);
});

test('inbox opens an interactive preview with no application request', async ({ page }) => {
  const posts: string[] = [];
  await page.route('**/api/live-feedback', async route => {
    posts.push(route.request().method());
    await route.abort();
  });
  await page.goto('/live-feedback-test?admin=1');
  const link = page.getByRole('link', { name: '신청서 미리보기' });
  await expect(link).toHaveAttribute('href', '/live-feedback');
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
  await page.goto('/live-feedback-test?preview=1');
  await expect(page.getByRole('note')).toContainText('미리보기');
  await page.getByLabel('현재 퍼널 상태').fill('테스트');
  await page.locator('[name=funnel_metrics]').fill('3명');
  await page.getByLabel(/피드백 받고 싶은 내용/).fill('신청 질문');
  await fillAbsent(page);
  await page.locator('[name=edit_consent]').check();
  await page.locator('[name=privacy_consent]').check();
  await page.getByRole('button', { name: '방법 보기' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '안내 닫기' }).click();
  await expect(page.getByRole('button', { name: /미리보기에서는/ })).toBeDisabled();
  await page.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
  await expect(page.locator('form')).toBeVisible();
  expect(posts).toHaveLength(0);
  await noOverflow(page);
});

test('consents start off, an unchanged retry keeps the same request key', async ({ page }) => {
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/live-feedback', async r => {
    requests.push(r.request().postDataJSON());
    await r.fulfill(requests.length === 1 ? { status: 503, json: { error: '다시 시도해 주세요.' } } : { json: { received: true } });
  });
  await page.goto('/live-feedback-test');
  await expect(page.locator('input:checked')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/화요일|목요일|쉬는 주|유튜브 공개 라이브|무료 강의/);
  await page.getByText('수집 항목과 보관 기간').click();
  await expect(page.getByText(/목적 달성 또는 회원 탈퇴/)).toBeVisible();
  await page.getByText('수집 항목과 보관 기간').click();
  const widths = await page.locator('[name=landing_url], textarea').evaluateAll(elements => elements.map(el => el.clientWidth));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
  await expect(page.locator('[name=audience]')).toHaveCount(0);
  await page.getByLabel('현재 퍼널 상태').fill('광고 → 상담');
  await page.getByLabel('퍼널별 숫자').fill('광고 500 → 상담 모름');
  await page.getByLabel('피드백 받고 싶은 내용').fill('문의가 적어요.');
  await fillAbsent(page);
  const submit = page.getByRole('button', { name: '피드백 신청하기' });
  await submit.click();
  expect(requests).toHaveLength(0);
  await page.locator('[name=privacy_consent]').check();
  await page.locator('[name=edit_consent]').check();
  await page.locator('[name=show_brand]').check();
  await submit.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await noOverflow(page);
  await submit.click();
  await expect(page.getByRole('status')).toContainText('피드백 신청을 받았어요');
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0]).toMatchObject({ show_brand: true, show_channel: false, show_profile: false,
    show_metrics: false, request_id: expect.any(String) });
  expect(requests[0]).not.toHaveProperty('show_face');
  expect(requests[0]).not.toHaveProperty('allow_clips');
  await expect(page.getByRole('status')).toContainText('라이브에서 피드백해 드릴게요.');
  await expect(page.getByRole('status')).not.toContainText(/선정|이메일/);
});

test('operator can distinguish masking requests from publication permissions', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/live-feedback-test?admin=1');
  const detail = page.getByRole('article', { name: '신청 상세' });
  const first = page.getByRole('button', { name: /김하린/ });
  expect((await first.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await first.click();
  await expect(detail.getByText('채널 이름·주소', { exact: true }).locator('..')).toContainText('가림');
  await expect(detail.getByText('상호·브랜드명·로고').locator('..')).toContainText('공개 허용');
  await expect(detail.getByText('광고 → 상담 → 방문')).toBeVisible();
  await expect(detail.getByText(/광고 클릭 100/)).toBeVisible();
  await expect(detail.getByRole('link', { name: /광고 소재/ })).toHaveCount(2);
  await expect(detail.getByRole('link', { name: /메뉴판/ })).toHaveAttribute('href', 'https://drive.google.com/file/d/menu/view');
  await expect(detail.getByText('닉네임·프로필 사진').locator('..')).toContainText('공개 허용');
  await expect(detail).not.toContainText(/얼굴·실명|쇼츠/);
  await expect(detail).toContainText('유튜브·인스타그램 콘텐츠 활용 동의');
  await noOverflow(page);
  const back = page.getByRole('button', { name: '신청 목록' });
  if (await back.isVisible()) {
    await back.click();
    await expect(first).toBeFocused();
  }
  await page.getByRole('button', { name: /이도윤/ }).click();
  await expect(detail.getByText('졸업생')).toBeVisible();
  await expect(detail.getByText('상호·브랜드명·로고').locator('..')).toContainText('가림');
  await expect(detail.getByText('같은 범위로 허용')).toBeVisible();
  await expect(detail.getByText('채널 이름·주소·프로필 사진').locator('..')).toContainText('공개 허용');
  await expect(detail).not.toContainText('닉네임·프로필 사진');
  await expect(detail.getByRole('link', { name: /랜딩페이지/ })).toHaveAttribute('href', 'https://example.test/1');
  await expect(detail).not.toContainText('harin@example.test');
  await noOverflow(page);
});

test('inbox handles long submissions, no entries and failed reads', async ({ page }) => {
  await page.goto('/live-feedback-test?admin=1&long=1');
  await page.getByRole('button', { name: /김하린/ }).click();
  await expect(page.getByRole('article')).toContainText('x'.repeat(1500));
  await noOverflow(page);
  await page.goto('/live-feedback-test?admin=1&empty=1');
  await expect(page.getByText(/신청 내역이 없습니다/)).toBeVisible();
  await page.goto('/live-feedback-test?admin=1&error=1');
  await expect(page.getByRole('alert')).toContainText('불러오지 못했습니다');
});

test('all six answers required, Drive help returns to the form without losing input', async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/live-feedback', route => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { received: true } });
  });
  await page.goto('/live-feedback-test');
  await expect(page.getByText(/라이브는 수강생만/)).toBeVisible();
  await expect(page.locator('textarea:required, input[type=text]:required')).toHaveCount(6);
  await expect(page.locator('input[type=checkbox]:required')).toHaveCount(2);
  await expect(page.locator('input[type=checkbox]:not(:required)')).toHaveCount(4);
  await expect(page.locator('main')).not.toContainText(/선정|이메일|필수|상세페이지|얼굴·실명|피드백 자료와 질문|쇼츠/);
  await expect(page.locator('main')).toContainText('참여가 어려우시면 녹화본으로 확인하실 수 있어요.');
  await expect(page.locator('textarea:required')).toHaveCount(5);
  await expect(page.locator('input[type=file], [name=channel_url]')).toHaveCount(0);
  await page.getByLabel('현재 퍼널 상태').fill('광고 → 결제');
  const help = page.getByRole('button', { name: '방법 보기' });
  await help.click();
  const guide = page.getByRole('dialog');
  await expect(guide).toBeVisible();
  const images = guide.getByRole('img');
  await expect(images).toHaveCount(6);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(1000);
  }
  expect(await guide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await guide.getByRole('button', { name: '신청서로 돌아가기' }).click();
  await expect(help).toBeFocused();
  await help.click();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await expect(page.getByLabel('현재 퍼널 상태')).toHaveValue('광고 → 결제');
  await page.locator('[name=privacy_consent]').check();
  await page.getByLabel(/선택한 공개 범위로 라이브 내용을 편집해/).check();
  const submit = page.getByRole('button', { name: '피드백 신청하기' });
  await page.getByLabel('퍼널별 숫자').fill('   ');
  await submit.click();
  await expect(page.getByLabel('퍼널별 숫자')).toBeFocused();
  expect(sent).toHaveLength(0);
  await page.getByLabel('퍼널별 숫자').fill('모름');
  for (const key of ['creative_urls', 'landing_url', 'product_package', 'question']) {
    const field = page.locator('[name=' + key + ']');
    for (const blank of ['', '   ']) {
      await field.fill(blank);
      await submit.click();
      await expect(field).toBeFocused();
      expect(sent).toHaveLength(0);
    }
    await field.fill(key === 'question' ? '무엇을 개선할까요?' : '없음');
  }
  await submit.click();
  await expect(page.getByRole('status')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ creative_urls: ['없음'], landing_url: '없음', product_package: '없음', question: '무엇을 개선할까요?', edit_consent: true });
});

test('multiple creatives retain order, invalid links block sending and allow correction', async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/live-feedback', route => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { received: true } });
  });
  await page.goto('/live-feedback-test');
  await page.getByLabel('현재 퍼널 상태').fill('광고 → 문의');
  await expect(page.getByText('신청서는 PC에서 작성해 주세요. 광고 소재를 구글 드라이브에 올리고 링크를 붙이기 편해요.', { exact: true })).toBeVisible();
  await page.getByLabel('퍼널별 숫자').fill('광고 500 → 문의 1');
  await page.getByLabel(/상품 패키지/).fill('월 3만원');
  await page.getByLabel(/피드백 받고 싶은 내용/).fill('광고 점검');
  const drive = page.getByLabel(/광고 소재 \(구글/);
  const links = ['https://drive.google.com/file/d/demo/view?usp=sharing', 'https://drive.google.com/drive/folders/second'];
  await drive.fill(links[0] + '\nhttps://drive.google.com.invalid/file/d/abc');
  await page.locator('[name=privacy_consent]').check();
  await page.locator('[name=edit_consent]').check();
  const submit = page.getByRole('button', { name: '피드백 신청하기' });
  await submit.click();
  await expect(drive).toBeFocused();
  expect(await drive.evaluate(el => (el as HTMLTextAreaElement).validationMessage)).toContain('2번째');
  await drive.fill(' ' + links.join('\n\n') + ' ');
  const landing = page.getByLabel(/랜딩페이지 링크/);
  await landing.fill('http://example.test');
  await submit.click();
  await expect(landing).toBeFocused();
  expect(sent).toHaveLength(0);
  await landing.fill('https://example.test/page');
  await submit.click();
  await expect(page.getByRole('status')).toBeVisible();
  expect(sent[0]).toMatchObject({ creative_urls: links, product_package: '월 3만원', landing_url: 'https://example.test/page', question: '광고 점검' });
});

test('small screens show the complete examples and applications without optional data', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/live-feedback-test');
  await page.getByLabel('현재 퍼널 상태').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await noOverflow(page);
  for (const field of await page.locator('textarea').all()) {
    expect(await field.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  }
  await page.goto('/live-feedback-test?admin=1');
  await page.getByRole('button', { name: /박서윤/ }).click();
  const detail = page.getByRole('article');
  await expect(detail.getByText('재사용 불가')).toBeVisible();
  await expect(detail.getByText('제출한 링크 없음')).toBeVisible();
  await expect(detail.getByText('미입력')).toHaveCount(2);
  await expect(detail.getByRole('link')).toHaveCount(0);
  await noOverflow(page);
});

test('profile and channel are independent, and explicit absence is visible to staff', async ({page}) => {
  await page.goto('/live-feedback-test?admin=1');
  await page.getByRole('button', {name: /정지호/}).click();
  const detail = page.getByRole('article', {name:'신청 상세'});
  await expect(detail.getByText('없음', {exact:true})).toHaveCount(3);
  await expect(detail.getByText('닉네임·프로필 사진').locator('..')).toContainText('가림');
  await expect(detail.getByText('채널 이름·주소', {exact:true}).locator('..')).toContainText('공개 허용');
  await expect(detail.getByRole('link')).toHaveCount(0);
  await noOverflow(page);
});

test('feedback status, Korean completion date and failed save remain consistent', async ({ page }) => {
  await page.route('**/api/live-feedback/completion', route => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({
      userId: 'member-1', requestId: 'sample-1', completed: false, previous: '2026-12-15T16:00:00Z',
    });
    return route.fulfill({ status: 409, json: { error: '다른 곳에서 변경된 신청입니다.' } });
  });
  await page.goto('/live-feedback-test?admin=1');
  for (const [label, path] of [['전체 5건', ''], ['대기 3건', '?status=pending'], ['완료 2건', '?status=done']]) {
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', '/admin/live-feedback' + path);
  }
  await page.getByRole('button', { name: /이도윤.*완료/ }).click();
  const box = page.getByRole('checkbox', { name: '피드백 완료' });
  await expect(box).toBeChecked();
  await expect(page.getByRole('article')).toContainText('2026년 12월 16일 완료');
  await box.click();
  await expect(page.getByRole('alert')).toContainText('다른 곳에서 변경');
  await expect(box).toBeChecked();
  await noOverflow(page);
});
