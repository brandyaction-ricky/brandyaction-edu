import {test, expect} from '@playwright/test';

test('campus entry and class return links fit narrow screens and touch input', async ({page}) => {
  await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
    <style>body{margin:0}</style>
    <main class="page">
      <a href="/my/classes">← 내 클래스</a>
      <div class="cards">${['캠퍼스 입장', '개강 일정 보기'].map(label =>
        `<section class="card"><h2>문샷</h2><a href="/campus/enter">${label} →</a></section>`).join('')}
      </div>
    </main>`);
  await page.addStyleTag({path:'features/campus/ui/entry.module.css'});
  for (const link of await page.getByRole('link').all()) {
    const box = await link.boundingBox();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
