import { expect, test, type Page } from '@playwright/test';
const id=(n:number)=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
async function backend(page:Page){
 const writes:string[]=[],reads:string[]=[];let contentError=false;
 await page.route('**/api/campus', route=>route.fulfill({json:{scopes:[{enrollmentId:id(99),cohortId:id(8),courseTitle:'문샷',cohortName:'다른 기수'},{enrollmentId:id(10),cohortId:id(3),courseTitle:'문샷',cohortName:'4기'}]}}));
 await page.route('**/api/platform/curriculum-review?**',async route=>{
  const req=route.request(),p=new URL(req.url()).searchParams;
  if(req.method()!=='GET'){writes.push(req.method());await route.fulfill({status:405});return;}
  if(p.has('lesson')){
   reads.push(p.get('lesson')!);
   if(contentError){await route.fulfill({status:503,json:{error:'검수용 조회 실패'}});return;}
   if(p.has('asset')){await route.fulfill({json:{name:'검수 자료.pdf',size:123,kind:'file'}});return;}
   const blocks = [
    { id: 'heading', type: 'heading', content: p.get('lesson') === id(7) ? '둘째 수업 본문' : '첫 수업 본문' },
    { id: 'answer', type: 'question', question: { kind: 'text', label: '실습 입력', required: true } },
    { id: 'prompt', type: 'prompt-generator', content: '상품: {상품}\n고객: {고객}', fields: [
     { id: 'product', label: '상품', variable: '상품', required: true, sensitive: false },
     { id: 'customer', label: '고객', variable: '고객', required: true, sensitive: false },
    ] },
    { id: 'file', type: 'file', assetId: id(16) },
   ];
   await route.fulfill({json:{revision:id(15),body:'기존 본문',video:'',external:'',resourceName:'수업 자료',document:{schemaVersion:1,blocks,checklist:[]}}});return;
  }
  const cohort=p.get('cohort')||id(3);
  await route.fulfill({json:{cohorts:[{id:id(3),courseId:id(2),title:'문샷 챌린지 · 직원 검수'},{id:id(4),courseId:id(2),title:'문샷 챌린지 · 다른 기수'}],cohortId:cohort,enrollmentId:cohort===id(3)?id(10):null,studentStateError:false,lessons:[{id:id(6),title:'첫 수업',notices:[{id:'guide',kind:'required',placement:'before',independent:true,title:'내 컴퓨터에 AI 사무실 설치하기',body:'설치 파일을 내려받은 뒤 내 컴퓨터에서 AI 사무실을 실행해 주세요.'}],description:'안내',week:1,weekTitle:'실행 시작',day:1,completed:cohort===id(3),studentUnlocked:cohort===id(3)},{id:id(7),title:'둘째 수업',description:'안내',week:1,weekTitle:'실행 시작',day:2,completed:false,studentUnlocked:false}]}});
 });
 return{writes,reads,fail:(v:boolean)=>{contentError=v;}};
}
async function openNav(page:Page){const button=page.getByRole('button',{name:'학습 목록',exact:true});if(await button.isVisible()&&await button.getAttribute('aria-expanded')==='false')await button.click();}
test('staff review opens locked lessons, switches student locks and never writes progress or answers',async({page},info)=>{
 const api=await backend(page);await page.goto('/staff-curriculum-review-test');await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toBeVisible();
 await openNav(page);await page.getByRole('button',{name:/DAY 2.*둘째 수업/}).click();await expect(page.getByRole('heading',{name:'둘째 수업 본문',exact:true})).toBeVisible();
 await expect(page.getByRole('textbox',{name:'실습 입력'})).toHaveAttribute('readonly','');await expect(page.getByRole('button',{name:'학습 완료하기',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'학생 기준 잠금 보기',exact:true}).click();await expect(page.getByText(/학생 기준으로 잠긴 수업입니다/)).toBeVisible();await expect(page.getByRole('heading',{name:'둘째 수업 본문',exact:true})).toHaveCount(0);
 await openNav(page);await expect(page.getByRole('button',{name:/DAY 2.*잠김.*둘째 수업/})).toHaveAttribute('aria-disabled','true');const before=api.reads.length;await page.getByRole('button',{name:/DAY 2.*잠김.*둘째 수업/}).click({force:true});expect(api.reads.length).toBe(before);
 await page.getByRole('button',{name:'전체 수업 열람',exact:true}).click();await expect(page.getByRole('heading',{name:'둘째 수업 본문',exact:true})).toBeVisible();
 await expect(page.getByText(/1개 학습 완료/)).toBeVisible();await expect(page.getByRole('link',{name:/검수 자료.pdf 다운로드/})).toHaveAttribute('href',/curriculum-review.*cohort=.*lesson=.*asset=/);
 expect(api.writes).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('staff-review.png'),fullPage:true});
});
test('cohort changes, missing enrollment and read failures hide stale lesson contents',async({page})=>{
 const api=await backend(page);await page.goto('/staff-curriculum-review-test');await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toBeVisible();
 await page.getByLabel('검수할 과정·기수').selectOption(id(4));await expect(page.getByText(/0개 학습 완료/)).toBeVisible();await page.getByRole('button',{name:'학생 기준 잠금 보기',exact:true}).click();await expect(page.getByText(/유효한 수강권이 없어/)).toBeVisible();await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toHaveCount(0);
 api.fail(true);await page.getByRole('button',{name:'전체 수업 열람',exact:true}).click();await expect(page.getByRole('alert')).toContainText('검수용 조회 실패');await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toHaveCount(0);
 api.fail(false);await page.getByRole('button',{name:'수업 다시 확인'}).click();await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toBeVisible();expect(api.writes).toEqual([]);
});

test('staff can use prompt generators without writing answers or changing student locks', async ({ page, context }) => {
 const api = await backend(page);
 const lessonWrites: string[] = [];
 await page.route('**/api/platform/lesson-blocks**', async route => {
  if (route.request().method() !== 'GET') lessonWrites.push(route.request().method());
  await route.fulfill({ status: 405 });
 });
 await context.grantPermissions(['clipboard-read', 'clipboard-write']);
 await page.goto('/staff-curriculum-review-test');
 await expect(page.getByRole('heading', { name: '첫 수업 본문', exact: true })).toBeVisible();
 await openNav(page);
 await page.getByRole('button', { name: /DAY 2.*둘째 수업/ }).click();

 const generator = page.getByRole('region', { name: '프롬프트 생성기' });
 const product = generator.getByRole('textbox', { name: '상품 (필수)' });
 const customer = generator.getByRole('textbox', { name: '고객 (필수)' });
 const generate = generator.getByRole('button', { name: '프롬프트 만들기' });
 await expect(generate).toBeEnabled();
 await generate.click();
 await expect(generator.getByRole('alert')).toContainText('상품');
 await product.fill('캔들');
 await customer.fill('기념일 선물을 찾는 사람');
 await generate.click();
 await generator.getByRole('button', { name: '프롬프트 복사' }).click();
 expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('상품: 캔들\n고객: 기념일 선물을 찾는 사람');
 await expect(page.getByRole('textbox', { name: '실습 입력' })).toHaveAttribute('readonly', '');
 await expect(page.getByRole('button', { name: '학습 완료하기', exact: true })).toHaveCount(0);

 await page.getByRole('button', { name: '학생 기준 잠금 보기' }).click();
 await expect(page.getByText(/학생 기준으로 잠긴 수업입니다/)).toBeVisible();
 await expect(generator).toHaveCount(0);
 await openNav(page);
 await page.getByRole('button', { name: /DAY 1.*첫 수업/ }).click();
 await expect(product).toHaveValue('');
 await expect(customer).toHaveValue('');
 await expect(generate).toBeEnabled();
 expect(api.writes).toEqual([]);
 expect(lessonWrites).toEqual([]);
});

test('the selected curriculum opens its own campus and a cohort change discards the previous return path', async ({page}) => {
 await backend(page);
 const work='/campus/workspace?enrollmentId='+id(10)+'&section=space';
 await page.goto('/staff-curriculum-review-test');
 const nav=page.getByRole('navigation',{name:'문샷 캠퍼스 바로가기'});
 await expect(nav.getByRole('link',{name:'작업 공간 입장 →'})).toHaveAttribute('href',work);
 await expect(nav.getByRole('link',{name:'처음이라면 웰컴 안내'})).toHaveCount(0);
 const previous=work+'&room=study';
 await page.goto('/staff-curriculum-review-test?campusReturn='+encodeURIComponent(previous));
 await expect(nav.getByRole('link',{name:'← 캠퍼스로 돌아가기'})).toHaveAttribute('href',previous);
 await page.getByLabel('검수할 과정·기수').selectOption(id(4));
 await expect(nav.getByRole('link',{name:'캠퍼스 미리보기 →'})).toHaveAttribute('href','/campus/operator?room=study&cohort='+id(4));
 await expect(nav.getByRole('link',{name:'← 캠퍼스로 돌아가기'})).toHaveCount(0);
 await page.getByLabel('검수할 과정·기수').selectOption(id(3));
 await expect(nav.getByRole('link',{name:'← 캠퍼스로 돌아가기'})).toHaveAttribute('href',previous);
});

test('a failed campus access check can be retried without losing the current lesson', async ({page}) => {
 await backend(page);let available=false;
 await page.route('**/api/campus', async route=>{
  if (!available) return route.fulfill({status:503,json:{error:'가상 조회 실패'}});
  await route.fulfill({json:{scopes:[{enrollmentId:id(10),cohortId:id(3),courseTitle:'문샷',cohortName:'4기'}]}});
 });
 await page.goto('/staff-curriculum-review-test');
 const nav=page.getByRole('navigation',{name:'문샷 캠퍼스 바로가기'});
 await expect(nav.getByRole('status')).toHaveText('캠퍼스 이용 권한을 확인하지 못했어요.');
 available=true;
 await nav.getByRole('button',{name:'다시 확인'}).click();
 await expect(nav.getByRole('link',{name:'작업 공간 입장 →'})).toHaveAttribute('href','/campus/workspace?enrollmentId='+id(10)+'&section=space');
 await expect(page.getByRole('heading',{name:'첫 수업 본문',exact:true})).toBeVisible();
});

test('turning a day from the bottom moves to the new lesson immediately and keeps its title in view after loading', async ({ page }) => {
  const api = await backend(page);
  await page.goto('/staff-curriculum-review-test');
  await expect(page.getByRole('heading', { name: '첫 수업 본문' })).toBeVisible();
  await page.addStyleTag({ content: '.lesson-blocks { min-height: 220vh }' });
  const reader = page.getByRole('region', { name: '수업 본문' });
  const next = reader.getByRole('button', { name: '다음 일차 · 2일차' });
  await next.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);

  let resume!: () => void;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/api/platform/curriculum-review?**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('lesson') === id(7) && !params.has('asset')) await pause;
    await route.fallback();
  });
  try {
    await next.click();
    await expect(reader.getByRole('heading', { name: '둘째 수업', exact: true })).toBeInViewport();
    await expect(reader).toBeFocused();
    await expect(reader.getByRole('status')).toBeVisible();
  } finally {
    resume();
  }
  await expect(reader.getByRole('heading', { name: '둘째 수업 본문' })).toBeVisible();
  await expect(reader.getByRole('heading', { name: '둘째 수업', exact: true })).toBeInViewport();
  await reader.getByRole('button', { name: '이전 일차 · 1일차' }).click();
  await expect(reader.getByRole('heading', { name: '첫 수업', exact: true })).toBeInViewport();
  await next.scrollIntoViewIfNeeded();
  await openNav(page);
  await page.getByRole('button', { name: /DAY 2.*둘째 수업/ }).click();
  await expect(reader.getByRole('heading', { name: '둘째 수업 본문' })).toBeVisible();
  await expect(reader.getByRole('heading', { name: '둘째 수업', exact: true })).toBeInViewport();
  await reader.getByRole('button', { name: '이전 일차 · 1일차' }).click();
  await page.getByRole('button', { name: '학생 기준 잠금 보기' }).click();
  await expect(next).toBeDisabled();
  expect(api.writes).toEqual([]);
});

test('staff can preview a question for the open lesson without submitting anything', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/') && request.method() !== 'GET') writes.push(request.url());
  });
  await backend(page);
  await page.goto('/staff-curriculum-review-test');
  const button = page.getByRole('button', { name: '질문하기', exact: true });
  await expect(button).toBeInViewport();
  await button.click();
  const dialog = page.getByRole('dialog', { name: '질문하기 미리보기' });
  await expect(dialog).toContainText('1주차 · 1일차 · 첫 수업');
  await dialog.getByLabel('질문 내용').fill('검수용 입력');
  await expect(dialog.getByRole('button', { name: '질문 등록' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await openNav(page);
  await page.getByRole('button', { name: /DAY 2.*둘째 수업/ }).click();
  await button.click();
  await expect(dialog).toContainText('1주차 · 2일차 · 둘째 수업');
  await expect(dialog.getByLabel('질문 내용')).toHaveValue('');
  await dialog.getByRole('button', { name: '닫기' }).click();
  await page.getByRole('button', { name: '학생 기준 잠금 보기' }).click();
  await expect(page.getByText(/학생 기준으로 잠긴 수업입니다/)).toBeVisible();
  await expect(button).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('필독글은 학습 목록 밖의 수업 본문에서 열리고 이전 수업으로 돌아간다', async ({page}, info) => {
  const api = await backend(page);
  await page.goto('/staff-curriculum-review-test');
  await openNav(page);
  await page.getByRole('button',{name:/필독.*내 컴퓨터에 AI 사무실 설치하기/}).click();
  const pane = page.getByRole('region',{name:'수업 본문'});
  await expect(pane.getByRole('heading',{name:'내 컴퓨터에 AI 사무실 설치하기'})).toBeFocused();
  await expect(pane.getByText(/설치 파일을 내려받은 뒤/)).toBeVisible();
  await expect(page.locator('.learning-nav').getByText(/설치 파일을 내려받은 뒤/)).toHaveCount(0);
  await expect(pane.getByRole('heading',{name:'첫 수업',exact:true})).toHaveCount(0);
  await page.screenshot({path:info.outputPath('notice-reading.png')});
  await pane.getByRole('button',{name:'수업으로 돌아가기'}).click();
  await expect(pane.getByRole('heading',{name:'첫 수업',exact:true})).toBeVisible();
  expect(api.writes).toEqual([]);
});
