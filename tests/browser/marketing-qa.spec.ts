import { test, expect } from '@playwright/test';
test.beforeEach(async({page})=>{
  await page.route('**/api/conversion/marketing**',r=>r.fulfill({json:{revision:0,candidates:[],selected:[]}}));
  await page.route('**/api/conversion/readiness**',r=>r.fulfill({json:{state:'ready',steps:[]}}));
  await page.route('**/api/conversion/followup**',r=>r.fulfill({json:{drafts:[],audienceState:'unmapped',counts:null}}));
  await page.route('**/api/conversion/broadcast**',r=>r.fulfill({json:{sessions:[],offerReady:false,counts:[]}}));
});
test('cohort totals and applicant purchases are separate; catalog filters preserve eligible choices',async({page})=>{
  const totals={orders:110,buyers:108,gross:165000000,refunds:1800000,net:163200000,needs_review:2,as_of:'2026-10-12T03:00:00Z'};
  await page.route(/\/api\/conversion\/webinar(?:\?|$)/,r=>r.fulfill({json:{campaign:{id:'33333333-3333-4333-8333-333333333333',freeCourse:'22222222-2222-4222-8222-222222222222',paidCohort:'cohort',enabled:true,revision:1},registrations:0,purchase_state:'ready',cohortPurchases:totals,purchases:{...totals,orders:0,buyers:0,gross:0,refunds:0,net:0,needs_review:0}}}));
  await page.goto('/marketing-qa-test');
  const free=page.getByRole('combobox',{name:'웨비나 무료 상품',exact:true});
  await expect(free.locator('option')).toHaveText(['공개된 무료 상품 선택','합성 무료 교육']);
  await expect(page.getByRole('combobox',{name:'구매를 확인할 유료 기수',exact:true}).locator('option')).toHaveText(['미연결 · 확정 후 연결','합성 유료 교육 · 4기']);
  await page.getByLabel('시험용 이름의 상품도 표시').check(); await expect(free.locator('option')).toContainText(['공개된 무료 상품 선택','합성 무료 교육','QA 테스트 무료 교육']);
  await page.getByRole('button',{name:'2. 신청·구매 현황',exact:true}).click();
  await expect(page.getByRole('region',{name:'연결 기수 전체 결제',exact:true})).toContainText('110건 · 108명');
  await expect(page.getByRole('region',{name:'신청자 중 결제',exact:true})).toContainText('결제 주문 0건');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('automations show overlaps and scoped delivery evidence; cancel prevents duplicate activation save',async({page})=>{
  let writes=0;await page.route('**/api/platform/workflows',r=>{writes++;return r.fulfill({json:{ok:true}});});
  await page.goto('/marketing-qa-test?section=automations');
  await expect(page.getByRole('alert')).toContainText('중복 발송 가능성');
  await expect(page.getByText('처리 완료 1 · 접수 1 · 실패 1',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'문자 발송 설정 관리 →'})).toHaveAttribute('href','/admin/campaigns#sms-settings');
  await expect(page.getByRole('button',{name:'문자 설정 저장'})).toHaveCount(0);
  await page.getByRole('row').filter({hasText:'합성 결제 안내'}).getByRole('button',{name:'수정',exact:true}).click();
  page.once('dialog',async d=>{expect(d.message()).toContain('중복 발송');await d.dismiss();});
  await page.getByRole('button',{name:'저장하기',exact:true}).click();expect(writes).toBe(0);
});
test('campaign scheduling uses KST on a non-Korean device and exposes the single SMS editor',async({page})=>{
  const writes:Record<string,unknown>[]=[];await page.route('**/api/platform/workflows',r=>{writes.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}});});
  await page.goto('/marketing-qa-test?section=campaigns#sms-settings');
  await expect(page.getByRole('heading',{name:'문자 발송 설정',exact:true})).toBeVisible();
  await page.getByLabel('캠페인 이름',{exact:true}).fill('합성 예약');await page.getByRole('combobox',{name:'템플릿',exact:true}).selectOption('template');
  await page.getByLabel('예약 시각 (한국시간 KST)',{exact:true}).fill('2030-01-01T12:00');
  await page.getByRole('button',{name:'캠페인 예약',exact:true}).click();await expect.poll(()=>writes.length).toBe(1);expect(writes[0].scheduledAt).toBe('2030-01-01T03:00:00.000Z');
});

test('retention form scopes cohort and elapsed days, only offers Alimtalk and states OFF without sending',async({page},info)=>{
 const writes:Record<string,unknown>[]=[];await page.route('**/api/platform/workflows',r=>{writes.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}});});
 await page.goto('/marketing-qa-test?section=automations');
 await page.getByRole('row').filter({hasText:'QA 미접속 독려'}).getByRole('button',{name:'수정',exact:true}).click();
 await page.getByText('처리 사유 1건',{exact:true}).click();
 await expect(page.getByText('승인된 정보성 알림톡의 채널·번호·본문을 확인하지 못해 발송하지 않았습니다.',{exact:false})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'실행 조건',exact:true})).toHaveValue('member_inactive');
 await expect(page.getByRole('combobox',{name:'대상 기수',exact:true})).toHaveValue('55555555-5555-4555-8555-555555555555');
 await expect(page.getByRole('combobox',{name:'템플릿',exact:true}).locator('option')).toHaveText(['선택하세요','QA 수강 독려 (가상) · ALIMTALK']);
 await expect(page.getByText(/수강 독려 발송 설정은 꺼져 있습니다/)).toBeVisible();
 await page.getByRole('combobox',{name:'실행 조건',exact:true}).selectOption('learning_stalled');
 await page.getByRole('spinbutton',{name:'기준 일수 (24시간 기준)',exact:true}).fill('5');
 await page.screenshot({path:info.outputPath('retention-form.png'),fullPage:true});
 await page.getByRole('button',{name:'저장하기',exact:true}).click();await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({triggerType:'learning_stalled',cohortId:'55555555-5555-4555-8555-555555555555',thresholdDays:5,templateId:'approved'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('live reminder intake shows the two manual sends and keeps phone numbers masked', async ({page}) => {
  let configured = true;
  await page.route('**/api/admin/crm/live-reminders', route => route.fulfill({json:{
    count:1, configured, canExport:false, latest:[{maskedPhone:'010-****-0042',consentedAt:'2027-01-10T02:00:00Z'}],
    preview:{proposedSendAt:'2027-01-19T11:00:00Z',liveStartsAt:'2027-01-19T12:00:00Z',automaticDelivery:false},
    delivery:configured ? {purgeAt:'2027-01-19T15:00:00Z', cleanup:null} : null,
  }}));
  await page.goto('/marketing-qa-test?section=campaigns');
  const box = page.locator('#moonshot-live-reminder');
  await box.locator('summary').click();
  await expect(box).toContainText('솔라피에서 직접 발송');
  await expect(box.locator('dt')).toHaveCount(3);
  await expect(box.locator('tbody')).toContainText('010-****-0042');
  await expect(box.locator('button')).toHaveCount(1);
  expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth+1)).toBe(true);
  configured = false;
  await box.getByRole('button',{name:'새로 불러오기'}).click();
  await expect(box).toContainText('신청을 받지 않고 있습니다');
});

test('7th-cohort deep link opens the full export without exposing raw numbers on screen',async({page})=>{
  const box=page.locator('#moonshot-live-reminder');
  const button=box.getByRole('button',{name:'엑셀 다운로드'});
  let blocked=false, exports=0;
  await page.route('**/api/admin/crm/live-reminders', route=>route.fulfill({json:{
    configured:true, canExport:true, expired:false, count:1251, latest:[{maskedPhone:'010-****-0042',consentedAt:'2027-01-10T02:00:00Z'}],
    preview:{proposedSendAt:'2027-01-19T11:00:00Z',liveStartsAt:'2027-01-19T12:00:00Z'},
    delivery:{purgeAt:'2027-01-19T15:00:00Z',cleanup:null},
  }}));
  await page.route('**/api/admin/crm/live-reminders/export',route=>{
    expect(route.request().method()).toBe('POST');
    exports++;
    return blocked?route.fulfill({status:410}):route.fulfill({
      headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','X-Recipient-Count':'1251'},body:'mock'});
  });
  await page.goto('/marketing-qa-test?section=campaigns#moonshot-live-reminder');
  await expect(button).toBeVisible();
  await expect(box).toContainText('직접 발송한 뒤');
  await expect(box).not.toContainText('01000000042');
  expect(await box.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true);
  expect(exports).toBe(0);
  const wait=page.waitForEvent('download');
  await button.click();
  expect((await wait).suggestedFilename()).toBe('moonshot-7-20270119-solapi.xlsx');
  await expect(box.getByRole('status')).toContainText('1,251명');
  blocked=true;
  await button.click();
  await expect(box.getByRole('status')).toContainText('보관 기한');
  expect(exports).toBe(2);
});
