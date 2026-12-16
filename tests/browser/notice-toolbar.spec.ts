import { test, expect } from '@playwright/test';

for (const kind of ['필독', '주말 부록']) {
  test(kind + ' 긴 본문에서도 서식과 추가 도구가 작성창 상단에 붙어 있다', async ({ page }, info) => {
    const weeks = [{ id: 'week', course_id: 'course-one', week_number: 1, title: '안내' }];
    const cohorts = [{ id: 'c', course_id: 'course-one', name: '가상 6기' }];
    await page.route('**/api/platform?**', r => r.fulfill({ json: { data: { curriculum_weeks: weeks, curriculum_lessons: [], cohorts } } }));
    await page.route('**/api/admin/outline-notices**', r => r.fulfill({ json: { notices: [] } }));
    await page.goto('/curriculum-editor-test');
    await page.getByRole('button', { name: 'AI 문샷 챌린지 커리큘럼 열기' }).click();
    const week = page.getByRole('region', { name: '1주차 안내', exact: true });
    await week.locator('summary').first().click();
    await week.getByRole('button', { name: '＋ 필독글·주말 부록 쓰기' }).click();
    const dialog = page.getByRole('dialog', { name: '목차 글 작성' });
    await dialog.getByRole('radio', { name: kind, exact: true }).check();
    const body = dialog.getByRole('textbox', { name: '본문', exact: true });
    await body.locator('p').first().click();
    await page.keyboard.insertText('광고 소재를 정리하고 내 비즈니스에 적용해 봅니다. '.repeat(320));
    const fields = dialog.locator('.notice-compose-fields');
    const toolbar = dialog.locator('.ldc-sticky-toolbar');
    const add = dialog.getByRole('button', { name: '+ 현재 위치에 추가', exact: true });
    const bold = dialog.getByRole('button', { name: '굵게', exact: true });
    const width = page.viewportSize()!.width;
    for (const fraction of [.45, .75]) {
      await fields.evaluate((el, percent) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * percent; }, fraction);
      const area = await fields.boundingBox();
      if (!area) throw Error('본문이 열리지 않았습니다.');
      if (fraction === .45) await dialog.screenshot({ path: info.outputPath('editor.png') });
      expect((await dialog.boundingBox())!.width).toBeGreaterThanOrEqual(Math.min(1080, width - 40));
      expect(await fields.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(Math.abs((await toolbar.boundingBox())!.y - area.y)).toBeLessThanOrEqual(2);
      const style = toolbar.getByRole('combobox', { name: '문단 스타일' });
      expect((await style.boundingBox())!.width).toBeGreaterThanOrEqual(90);
      await expect(bold).toBeVisible();
      await expect(add).toBeInViewport({ ratio: 0.95 });
      expect((await toolbar.boundingBox())!.height).toBeLessThan(area.height / 2);
    }
    await bold.scrollIntoViewIfNeeded();
    await expect(bold).toBeInViewport({ ratio: 0.95 });
    await bold.click();
    await add.click();
    const menu = dialog.getByRole('group', { name: '문서에 넣을 항목' });
    await expect(menu.getByRole('button')).toHaveCount(19);
    await menu.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(menu).toBeHidden();
    await expect(dialog.getByRole('button', { name: '발행', exact: true })).toBeInViewport();
  });
}
