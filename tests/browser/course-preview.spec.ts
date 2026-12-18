import { expect, test } from '@playwright/test';
test('guest preview skips locks, closes to curriculum and hides an empty review area',async({page})=>{
  await page.route('**/api/product-reviews?**',r=>r.fulfill({json:{rows:[],summary:{count:0,average:null},page:1,hasMore:false}}));
  await page.route('**/api/previous-reviews?**',r=>r.fulfill({json:[]}));
  const opened:string[]=[];
  await page.route('**/api/course-preview**',r=>{
    if(r.request().method()==='GET')return r.fulfill({json:{files:3,live:2}});
    const id=r.request().postDataJSON().lesson;
    opened.push(id);
    return r.fulfill({json:{parts:[{type:'text',value:'미리보기 본문 '+id}]}});
  });
  await page.goto('/product-reviews-test?guest&preview#preview=b');
  await expect(page.getByRole('button',{name:'강의 소개 영상 재생'})).toBeInViewport();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('.cp-outline dl')).toContainText('3개');
  await expect(page.locator('#product-reviews,a[href="#product-reviews"]')).toHaveCount(0);
  await page.locator('.cp-row a').first().click();
  const modal=page.getByRole('dialog');
  await expect(modal.getByText('미리보기 본문 a')).toBeVisible();
  await expect(modal.getByLabel('잠김')).toHaveCount(1);
  await modal.getByText('다음 미리보기').click();
  await expect(modal.getByText('미리보기 본문 c')).toBeVisible();
  await expect(modal.getByText('다음 미리보기')).toHaveCount(0);
  await modal.getByText('전체 과정 보기').click();
  await expect(modal).toHaveCount(0);
  expect(opened).toEqual(['a','c']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
