import { expect, test } from '@playwright/test';
const id=(n:number)=>`aaaaaaac-1111-4111-8111-${String(n).padStart(12,'0')}`;

test('lesson navigation keeps the selected lesson visible without scrolling the document', async ({page}, info) => {
  let writes=0;
  await page.route('**/api/platform/outline-notices?**',route=>route.fulfill({json:{notices:[
    {id:'start',lesson_id:id(10),placement:'before',kind:'required',title:'이번 주 시작 안내',body:'준비물'},
    {id:'middle',lesson_id:id(23),placement:'before',kind:'appendix',title:'중간 점검',body:'안내문'},
    {id:'notice',lesson_id:id(34),kind:'required',title:'준비물 확인',body:'edu-lesson:v1\n'+JSON.stringify({type:'doc',content:[
      {type:'paragraph',content:[{type:'text',text:'준비할 파일 안내'}]},{type:'lessonImage',attrs:{blockId:id(90)}}]})}]}}));
  await page.route('**/api/platform/outline-notices?**noticeImage=*', r => {
    const query=new URL(r.request().url()).searchParams;
    expect(query.get('notice')).toBe('notice');
    expect(query.get('enrollment')).toBeTruthy();
    expect(query.get('noticeImage')).toBe(id(90));
    return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5xkAAAAASUVORK5CYII=','base64')});
  });
  await page.route('**/api/platform/lesson-blocks**', async route => {
    if(route.request().method() !== 'GET') { writes++; await route.fulfill({status:500}); return; }
    if(new URL(route.request().url()).searchParams.get('action') === 'progression') {
      await route.fulfill({json:{lessons:Array.from({length:25},(_,i)=>({lessonId:id(i<4?i+10:i+11),track:'daily',dayNumber:i+1,isUnlocked:true}))}}); return;
    }
    await route.fulfill({json:{document:{schemaVersion:1,blocks:[{id:'a',type:'heading',content:'첫 번째 내용'},{id:'text',type:'text',content:'가상의 학습 본문'},{id:'b',type:'heading',content:'두 번째 내용'},{id:'rich',type:'text',content:'edu-lesson:v1\n'+JSON.stringify({type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'서식 본문 제목'}]},{type:'paragraph',content:[{type:'text',text:'서식 본문'}]}]})},{id:'logo',type:'image',url:'https://example.test/logo.svg',alt:'어사이드 로고'},{id:'screen',type:'image',url:'https://example.test/logo.svg',alt:'로고 설정 화면'}],checklist:[],completion:{mode:'self',requireAnswers:false,requireQuizPass:false}},revision:id(90),currentRevision:id(90),draft:null,previousDrafts:[]}});
  });
  await page.route('https://example.test/logo.svg', route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"/>'}));
  await page.goto('/lesson-progression-test?long');
  await expect(page.locator('.lesson-header')).toContainText('합성 학습 34');
  const nav=page.locator('.learning-nav'), selected=nav.locator('.lesson-nav.active');
  if(info.project.name === 'mobile') {
    const toggle=page.getByRole('button',{name:'학습 목록'});
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded','true');
  } else await expect(page.getByRole('button',{name:'학습 목록'})).toBeHidden();
  const week=selected.locator('xpath=ancestor::section[1]');
  const rows=week.locator(':scope > .lesson-nav, :scope > .outline-notice');
  await expect(rows.first()).toContainText('이번 주 시작 안내');
  await expect(week.getByRole('button',{name:/주말 부록.*중간 점검/}).locator('xpath=following-sibling::*[1]')).toContainText('합성 학습 23');
  await expect(rows.last()).toContainText('준비물 확인');
  const notice=selected.locator('xpath=following-sibling::*[1]');
  await expect(notice).toHaveClass('outline-notice');
  const lessonUrl=page.url();
  await notice.click();
  const article = page.getByRole('article',{name:'준비물 확인'});
  await expect(article.getByText('준비할 파일 안내')).toBeVisible();
  await expect.poll(()=>article.locator('img').evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(1);
  await expect(nav.getByText('준비할 파일 안내')).toHaveCount(0);
  expect(page.url()).toBe(lessonUrl);
  expect(writes).toBe(0);
  await article.getByRole('button',{name:'수업으로 돌아가기'}).click();
  if(info.project.name === 'mobile') await page.getByRole('button',{name:'학습 목록'}).click();
  await expect.poll(async()=>selected.evaluate(el=>{const a=el.getBoundingClientRect(), n=el.closest('.learning-nav')!.getBoundingClientRect();return a.top>=n.top && a.bottom<=n.bottom;})).toBe(true);
  expect(await page.evaluate(()=>window.scrollY)).toBeLessThan(250);
  const container=page.locator('.learning-content');
  await expect(container).toHaveCSS('border-top-width','0px');
  await page.locator('.lesson-outline summary').click();
  await page.getByRole('button',{name:'서식 본문 제목'}).click();
  await expect(page.getByRole('heading',{name:'서식 본문 제목'})).toBeInViewport();
  await page.getByRole('button',{name:'두 번째 내용'}).click();
  await expect(page.getByRole('heading',{name:'두 번째 내용'})).toBeInViewport();
  await page.getByRole('button',{name:'학습 맨 위로'}).click();
  await expect(page.locator('.learning-progress-summary')).toBeInViewport();
  await expect(page.locator('.lesson-outline summary')).toBeFocused();
  await expect(page.locator('.lesson-outline summary')).toBeInViewport();
  const logo=page.locator('.lb-image-open img[alt="어사이드 로고"]');
  const screen=page.locator('.lb-image-open img[alt="로고 설정 화면"]');
  await expect(logo).toBeVisible();
  expect(await logo.evaluate(el=>el.getBoundingClientRect().width)).toBe(info.project.name==='mobile'?96:200);
  expect(await screen.evaluate(el=>el.getBoundingClientRect().width)).toBe(200);
  await logo.click();
  await expect(page.getByRole('dialog',{name:'이미지 크게 보기'})).toBeVisible();
  await page.getByRole('button',{name:'닫기'}).click();
  expect(writes).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('keyboard users can bypass the lesson list and continue inside the current lesson', async ({ page }) => {
  await page.route('**/api/platform/lesson-questions?**', route => route.fulfill({ json: { questions: [], hasMore: false } }));
  await page.goto('/classroom-questions-test?graduate');
  const skip = page.getByRole('link', { name: '학습 목차 건너뛰고 수업 본문으로 이동' });
  const body = page.getByRole('region', { name: '수업 본문' });
  await expect(body.getByRole('heading', { name: '첫 학습' })).toBeVisible();
  await expect(skip).not.toBeInViewport();
  for (let step = 0; step < 10 && !(await skip.evaluate(link => link === document.activeElement)); step++) {
    await page.keyboard.press('Tab');
  }
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(body).toBeFocused();
  await expect(body.getByRole('heading', { name: '첫 학습' })).toBeInViewport();
  await page.keyboard.press('Tab');
  expect(await body.evaluate(section => section.contains(document.activeElement))).toBe(true);
});
