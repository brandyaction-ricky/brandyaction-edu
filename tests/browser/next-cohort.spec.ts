import { test, expect } from '@playwright/test';

for (const guest of [true,false]) test('next cohort signup with scoped consent, retry and public materials '+(guest?'guest':'member'),async({page},info)=>{
  let count=0;
  await page.route('**/api/course-preview**',r=>r.fulfill({json:r.request().method()==='POST'?{parts:[{type:'text',value:'공개 수업 본문'}]}:{files:0,live:0}}));
  await page.route('**/api/next-cohort',async r=>{
    count++;
    expect(r.request().postDataJSON()).toMatchObject({privacy:true,kakao:true,phone:'010-0000-0000',course:'11111111-1111-4111-8111-111111111111'});
    return r.fulfill(count===1?{status:503,json:{error:'다시 신청해 주세요.'}}:{json:{received:true}});
  });
  await page.goto('/product-reviews-test?preview&wait'+(guest?'&guest':''));
  const cta=page.getByRole('button',{name:'다음 기수 알림 받기'}).first();
  await cta.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('수강 확정이나 결제가 아닙니다');
  await expect(dialog.getByLabel('이름')).toHaveValue(guest?'':'합성 수강생');
  await expect(dialog.getByLabel('휴대폰 번호')).toHaveValue(guest?'':'010-0000-0000');
  if (guest) {
    await dialog.getByLabel('이름').fill('검수 회원');
    await dialog.getByLabel('휴대폰 번호').fill('010-0000-0000');
  }
  const consent=dialog.getByRole('checkbox');
  await expect(consent).toHaveCount(2);
  for (let i=0;i<2;i++) await expect(consent.nth(i)).not.toBeChecked();
  const snap=async(name:string)=>{
    if(process.env.NEXT_COHORT_SHOTS && guest) await dialog.screenshot({path:process.env.NEXT_COHORT_SHOTS+'/'+info.project.name+'-'+name+'.png'});
  };
  expect(await dialog.evaluate(n=>parseFloat(getComputedStyle(n).paddingLeft))).toBeGreaterThanOrEqual(16);
  expect(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
  await snap('form');
  const submit=dialog.getByRole('button',{name:'알림 신청하기'});
  await consent.first().check();
  await submit.click();
  expect(count).toBe(0);
  await consent.last().check();
  await submit.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(consent.last()).toBeChecked();
  await submit.click();
  await expect(dialog).toContainText('알림 신청이 완료됐어요');
  await expect(dialog.getByText('준비 자료.pdf 다운로드')).toBeVisible();
  await expect(dialog).not.toContainText('수강생 전용');
  expect(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
  await snap('success');
  await dialog.getByText('무료 수업 미리보기').click();
  await expect(page.getByText('공개 수업 본문')).toBeVisible();
  expect(count).toBe(2);
});

test('operator can select a course, see actual signup count and export just that course',async({page},info)=>{
  await page.goto('/product-reviews-test?waitadmin');
  await expect(page.getByRole('heading',{name:'AI 문샷 챌린지 2명'})).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.getByText('전체 CSV 다운로드')).toHaveAttribute('href','/api/next-cohort/export?course=11111111-1111-4111-8111-111111111111');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(process.env.NEXT_COHORT_SHOTS) await page.locator('.nc-inbox').screenshot({path:process.env.NEXT_COHORT_SHOTS+'/'+info.project.name+'-admin.png'});
  await page.getByLabel('클래스 선택').selectOption('other');
  await page.getByText('조회',{exact:true}).click();
  await expect(page).toHaveURL(/admin\/next-cohort\?course=other/);
});
