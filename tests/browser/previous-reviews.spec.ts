import { test, expect } from '@playwright/test';

test('the review composer stays inside the dialog for both member entry points', async ({page}) => {
  let saved = false;
  await page.route('**/api/product-reviews?**', r => r.fulfill({json:{enrollmentId:'enrollment',
    review:saved ? {rating:4, body:'수강 후기 검수'} : null}}));
  await page.route('**/api/platform', r => { saved=true; return r.fulfill({json:{ok:true}}); });
  for (const classes of [false,true]) {
    await page.goto('/product-reviews-test?member'+(classes ? '&classes' : ''));
    await page.getByRole('button',{name:classes ? '후기 쓰기' : '리뷰 작성',exact:true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox')).toBeVisible();
    for (const width of [360,375,390,495,600,768,1280]) {
      await page.setViewportSize({width,height:820});
      const box = await dialog.evaluate(el => {
        const title=el.querySelector('h2')!, close=el.querySelector('button')!.getBoundingClientRect();
        return { single:title.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(title).lineHeight)),
          inside:close.right <= el.getBoundingClientRect().right && close.width >= 44 && close.width <= 48,
          noOverflow:el.scrollWidth<=el.clientWidth };
      });
      expect(box, 'width '+width).toEqual({single:true,inside:true,noOverflow:true});
    }
    if (!classes) {
      await dialog.getByRole('button',{name:'리뷰 작성 닫기'}).click();
      await expect(dialog).toHaveCount(0);
    } else {
      await dialog.getByRole('textbox').fill('수강 후기 검수');
      await dialog.getByRole('button',{name:'후기 저장'}).click();
      await page.getByRole('button',{name:'후기 고치기'}).click();
      await expect(dialog.getByRole('textbox')).toHaveValue('수강 후기 검수');
    }
  }
});

test('previous course reviews preserve origin, fold long text and never change native totals', async ({page}) => {
  await page.route('**/api/product-reviews?**', r=>r.fulfill({json:{rows:[],summary:{count:0,average:null},page:1,hasMore:false}}));
  await page.route('**/api/previous-reviews?**',r=>r.fulfill({json:Array.from({length:102},(_,i)=>({
    source:'liveklass:239500', source_id:i, source_title:'사업가 전용 마케팅 교육', author:'이*연',
    written_at:'2025-03-01T21:18:30+09:00', rating:5, featured_slot:i===0?1:null,
    body:i===0 ? '테스트 후기 🌱\n'.repeat(200) : '수업 예시 '+i
  }))}));
  await page.goto('/product-reviews-test?guest');
  const section=page.getByRole('region',{name:'이전 과정 수강 후기'});
  await expect(section.locator('article')).toHaveCount(5);
  await expect(section.getByText('이*연').first()).toBeVisible();
  await expect(page.locator('.product-reviews-heading h2')).toHaveText('수강 후기');
  await section.getByText('전체 읽기').click();
  await expect(section.getByText('접기')).toHaveAttribute('aria-expanded','true');
  await section.getByText('접기').click();
  for(let n=0;n<10;n++) await section.getByRole('button',{name:/이전 후기 더 보기/}).click();
  await expect(section.getByText('사업가 전용 마케팅 교육 수강생')).toHaveCount(102);
  await expect(section.getByRole('button',{name:/이전 후기 더 보기/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
