import {test,expect,type Page} from '@playwright/test';
const id=(n:number)=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const context={enrollmentId:id(1),lessonId:id(4),label:'문샷 4기 · 1주차 · 첫 학습',recent:true};
const shared={id:id(11),title:'이미지를 붙여넣으려면?',answer:'복사한 이미지를 입력란에 붙여넣으세요.',context:context.label,lessonId:id(4),enrollmentId:id(1)};
async function backend(page:Page,{fail=false,searchFail=false}={}){
 const bodies:Record<string,unknown>[]=[];let saved=false;
 await page.route('**/api/platform/question-hub**',async r=>{
  if(r.request().method()==='POST'){bodies.push(r.request().postDataJSON());if(fail&&bodies.length===1)return r.fulfill({status:503,json:{error:'등록 결과 확인 실패'}});saved=true;return r.fulfill({json:{question:{id:id(9)}}});}
  const mode=new URL(r.request().url()).searchParams.get('mode');
  if(mode==='contexts')return r.fulfill({json:{contexts:[context]}});
  if(mode==='shared')return r.fulfill(searchFail?{status:503,json:{error:'추천 연결 실패'}}:{json:{answers:[shared],hasMore:false}});
  return r.fulfill({json:{questions:saved?[{id:id(9),title:'질문 자동 제목',content:'이미지가 안 보여요',status:'open',sharing_requested:false}]:[],hasMore:false}});
 });
 await page.route('**/api/platform/lesson-questions?**',r=>r.fulfill({json:{questions:[],hasMore:false}}));
 return{bodies};
}
test('private-by-default composer suggests recent lesson, preserves draft across tabs and keeps failed submission idempotent',async({page},info)=>{
 const h=await backend(page,{fail:true});await page.goto('/question-hub-test');await page.getByRole('tab',{name:'질문하기',exact:true}).click();
 await expect(page.getByLabel('관련 학습')).toHaveValue(id(1)+':'+id(4));await expect(page.getByRole('radio',{name:'비밀 질문',exact:true})).toBeChecked();
 await page.getByRole('textbox',{name:'질문 내용',exact:true}).fill('이미지가 안 보여요');
 await page.locator('summary').filter({hasText:shared.title}).click();await expect(page.getByText(shared.answer,{exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('question-composer.png'),fullPage:true});
 await page.getByRole('tab',{name:'전체 질문'}).click();await expect(page.getByLabel('질문 검색')).toBeVisible();await page.getByRole('tab',{name:'질문하기',exact:true}).click();await expect(page.getByRole('textbox',{name:'질문 내용',exact:true})).toHaveValue('이미지가 안 보여요');
 await page.getByRole('button',{name:'질문 등록',exact:true}).click();await expect(page.getByRole('alert')).toContainText('등록 결과 확인 실패');await expect(page.getByLabel('관련 학습')).toBeDisabled();
 await page.getByRole('button',{name:'등록 결과 다시 확인'}).click();expect(h.bodies).toHaveLength(2);expect(h.bodies[1]).toEqual(h.bodies[0]);expect(h.bodies[0]).toMatchObject({lessonId:id(4),enrollmentId:id(1),title:'',share:false,visibility:'private'});
 await expect(page.getByRole('heading',{name:'질문 자동 제목'})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('question-hub.png'),fullPage:true});
});
test('payment questions need no lesson; suggestions failing never block writing',async({page})=>{
 const h=await backend(page,{searchFail:true});await page.goto('/question-hub-test');await page.getByRole('tab',{name:'질문하기',exact:true}).click();await page.getByRole('textbox',{name:'질문 내용',exact:true}).fill('현재 문구가 궁금해요');await expect(page.getByText('비슷한 답변을 불러오지 못했습니다. 질문은 그대로 등록할 수 있습니다.')).toBeVisible();
 await page.getByLabel('문의 종류').selectOption('payment');await expect(page.getByLabel('관련 학습')).toHaveCount(0);await expect(page.getByRole('checkbox')).toHaveCount(0);await page.getByRole('button',{name:'질문 등록',exact:true}).click();expect(h.bodies[0]).toMatchObject({category:'payment',lessonId:null,enrollmentId:null,share:false,visibility:'private'});
});
test('일반·결제·계정 문의는 최근 수업이 있어도 비밀 문의로 등록된다', async ({ page }) => {
  const { bodies } = await backend(page);
  await page.goto('/curriculum-ai-test?hub=1');
  const write = page.getByRole('tab', { name: '질문하기', exact: true });
  await write.click();
  await page.getByRole('button', { name: '일반·결제·계정 문의' }).click();
  for (const category of ['general', 'payment', 'account']) {
    if (category !== 'general') await page.getByLabel('문의 종류').selectOption(category);
    await page.getByLabel('질문 제목 (선택)').fill('질문 테스트');
    await page.getByLabel('질문 내용', { exact: true }).fill('테스트');
    await page.getByRole('button', { name: '질문 등록', exact: true }).click();
    await expect(page.getByRole('tab', { name: '내 질문' })).toHaveAttribute('aria-selected', 'true');
    expect(bodies.at(-1)).toMatchObject({ title: '질문 테스트', content: '테스트', category, enrollmentId: null, lessonId: null, visibility: 'private', share: false });
    await expect(page.getByText('질문을 등록했습니다.', { exact: false })).toBeVisible();
    await write.click();
    await expect(page.getByText('질문을 등록했습니다.', { exact: false })).toBeHidden();
  }
});
test('lesson entry uses same title-first composer with current lesson already selected',async({page})=>{
 const h=await backend(page);await page.goto('/question-hub-test?lesson=1');await page.getByRole('button',{name:'이 학습에 질문하기',exact:true}).click();const dialog=page.getByRole('dialog',{name:'질문하기'});await expect(dialog.locator('.floating-question-context')).toContainText('문샷 4기 · 1일차');const mentor=dialog.getByRole('button',{name:'멘토에게 질문',exact:true});if(await mentor.count()){await expect(dialog.getByRole('button',{name:'AI에게 질문',exact:true})).toHaveAttribute('aria-pressed','true');await mentor.click();}await dialog.getByRole('textbox',{name:'질문 내용',exact:true}).fill('첫 학습의 질문입니다');await expect(dialog.getByRole('radio',{name:'비밀 질문',exact:true})).toBeChecked();await page.getByRole('button',{name:'질문 등록',exact:true}).click();expect(h.bodies[0]).toMatchObject({lessonId:id(4),share:false,visibility:'private'});await expect(dialog.getByRole('status')).toContainText('멘토 질문을 등록했어요.');
});
test('learner resolves an answered question without adding an answer',async({page})=>{
 await backend(page);let resolved=false;const writes:Record<string,unknown>[]=[];
 await page.route('**/api/platform/question-hub?mode=mine**',r=>r.fulfill({json:{questions:[{id:id(9),title:'내 질문',content:'질문 본문',answer:'운영자 답변',status:'answered',is_resolved:resolved}],hasMore:false}}));
 await page.route('**/api/platform/question-thread?**',r=>{if(r.request().method()==='POST'){writes.push(r.request().postDataJSON());resolved=true;return r.fulfill({json:{id:id(9),resolved:true}});}return r.fulfill({json:{question:{id:id(9),title:'내 질문',content:'질문 본문',headId:id(10),status:'answered',resolved},answers:[{id:id(10),content:'운영자 답변',authorName:'운영자',source:'operator'}],canFollowUp:true,nextCursor:null}});});
 await page.goto('/question-hub-test');await page.getByRole('tab',{name:'내 질문',exact:true}).click();await page.getByRole('button',{name:'답변 전체 보기'}).click();await page.getByRole('button',{name:'해결됐어요 · 질문 종료',exact:true}).click();await expect(page.getByText('질문 종료',{exact:true}).last()).toBeVisible();expect(writes).toEqual([{action:'finish',questionId:id(9),expectedHeadId:id(10)}]);
});
test('learner confirms deletion of only their question and the list updates',async({page},info)=>{
 await backend(page);
 let deleted=false;
 const writes:Record<string,unknown>[]=[];
 await page.route('**/api/platform/question-hub?mode=mine**',r=>r.fulfill({json:{questions:deleted?[]:[{id:id(9),title:'정리할 질문',content:'질문 본문',status:'answered',is_resolved:true,visibility:'private'}],hasMore:false}}));
 await page.route('**/api/platform/question-hub?mode=public**',r=>r.fulfill({json:{questions:[{id:id(19),title:'다른 수강생 질문',content:'공개 본문',status:'open',mine:false,visibility:'cohort'}],hasMore:false}}));
 await page.route('**/api/platform/question-delete?**',r=>r.fulfill({json:{supported:true,canDelete:true,headId:id(10)}}));
 await page.route('**/api/platform/question-delete',r=>{writes.push(r.request().postDataJSON());deleted=true;return r.fulfill({json:{id:id(9),deletedAt:new Date().toISOString()}});});
 await page.goto('/question-hub-test');
 await expect(page.getByRole('heading',{name:'다른 수강생 질문'})).toBeVisible();
 await expect(page.getByRole('button',{name:'질문 삭제'})).toHaveCount(0);
 await page.getByRole('tab',{name:'내 질문',exact:true}).click();
 await page.getByRole('button',{name:'질문 삭제',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog).toContainText('질문과 답변이 사라집니다');
 await dialog.screenshot({path:info.outputPath('question-delete-confirm.png')});
 await dialog.getByRole('button',{name:'취소'}).click();
 expect(writes).toHaveLength(0);
 await page.getByRole('button',{name:'질문 삭제',exact:true}).click();
 await dialog.getByRole('button',{name:'질문 삭제',exact:true}).click();
 expect(writes).toEqual([{questionId:id(9),expectedHeadId:id(10)}]);
 await expect(page.getByRole('status').filter({hasText:'질문을 삭제했습니다.'})).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:'불러오고 있습니다.'})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'정리할 질문'})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('operator shares only separately reviewed text and can prepare/import an Aside draft without sending it',async({page})=>{
 let sharedSaved=false,job:Record<string,unknown>|null=null;const answers:Record<string,unknown>[]=[];
 await page.route('**/api/platform/question-thread?**',r=>r.request().method()==='POST'?(answers.push(r.request().postDataJSON()),r.fulfill({json:{id:answers.at(-1)!.requestId,questionId:id(9)}})):r.fulfill({json:{question:{id:id(9),title:'학생 원문',content:'개인 사업 정보 원문',headId:null,status:'open',resolved:false},answers:[],canAnswer:true,nextCursor:null}}));
 await page.route('**/api/admin/questions/hub**',r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{question:{sharing_requested:true,category:'learning',lesson_id:id(4)},shared:null,job}});
  const body=r.request().postDataJSON();if(body.action==='publish'){sharedSaved=true;expect(body).toMatchObject({reviewed:true,title:'공유할 일반 질문',answer:'공유할 일반 답변',published:true});return r.fulfill({json:{published:true}});}
  if(body.action==='export'){job={id:body.requestId,status:'waiting',expectedHeadId:null,draft:null};return r.fulfill({json:{job,handoff:{schemaVersion:1,jobId:body.requestId,question:{content:'개인 사업 정보 원문'}}}});}
  job={...job,draft:body.draft,status:'draft'};return r.fulfill({json:{job}});
 });
 await page.goto('/question-hub-test?admin=1');await page.getByText('함께 보는 답변 만들기',{exact:true}).click();await page.getByLabel('공유할 질문 제목').fill('공유할 일반 질문');await page.getByLabel('공유할 답변',{exact:true}).fill('공유할 일반 답변');await page.getByLabel('함께 보는 답변에 게시').check();await expect(page.getByRole('button',{name:'공유 답변 저장'})).toBeDisabled();await page.getByLabel('이름·연락처·개인 사업정보를 지웠고 답변 내용을 확인했습니다.').check();await page.getByRole('button',{name:'공유 답변 저장'}).click();await expect(page.getByText('공유 답변을 게시했습니다.')).toBeVisible();expect(sharedSaved).toBe(true);expect(answers).toHaveLength(0);
 await page.getByText('어사이드 연결 준비',{exact:true}).click();await page.getByRole('button',{name:'연결용 자료 준비'}).click();await expect(page.getByLabel('어사이드에 전달할 자료')).toContainText('schemaVersion');await page.getByLabel('어사이드 답변 초안 가져오기').fill('어사이드가 작성한 초안');await page.getByRole('button',{name:'초안 저장',exact:true}).click();await page.getByRole('button',{name:'검토할 답변에 넣기'}).click();await expect(page.getByRole('textbox',{name:'새 답변',exact:true})).toHaveValue('어사이드가 작성한 초안');expect(answers).toHaveLength(0);await page.getByRole('textbox',{name:'새 답변',exact:true}).fill('운영자가 확인한 답변');await page.getByRole('button',{name:'답변 추가하기'}).click();expect(answers[0]).toMatchObject({content:'운영자가 확인한 답변',assistJobId:job!.id});
});
test('public questions display peer replies without follow-up controls, and title precedes the body on narrow screens',async({page})=>{
 await backend(page);
 await page.route('**/api/platform/question-hub?mode=public**',r=>r.fulfill({json:{questions:[{id:id(9),title:'다른 수강생 질문',content:'공개 질문 내용',answer:'함께 보는 답변',visibility:'cohort',mine:false,status:'answered'}],hasMore:false}}));
 await page.route('**/api/platform/question-thread?**',r=>r.fulfill({json:{question:{id:id(9),status:'answered',visibility:'cohort'},answers:[{id:id(10),content:'함께 보는 답변',authorName:'운영자'}],canFollowUp:false,nextCursor:null}}));
 await page.goto('/question-hub-test');await expect(page.getByRole('heading',{name:'다른 수강생 질문'})).toBeVisible();await page.getByRole('button',{name:'답변 전체 보기'}).click();await expect(page.getByRole('textbox',{name:'후속 질문',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'해결됐어요'})).toHaveCount(0);
 await page.getByRole('tab',{name:'질문하기',exact:true}).click();
 const title=await page.getByRole('textbox',{name:'질문 제목 (선택)',exact:true}).boundingBox(),body=await page.getByRole('textbox',{name:'질문 내용',exact:true}).boundingBox();expect(title!.y).toBeLessThan(body!.y);
 await expect(page.getByRole('radio',{name:'비밀 질문',exact:true})).toBeChecked();await page.getByRole('radio',{name:'비밀 질문',exact:true}).check();await expect(page.getByText('나와 담당 운영자만 질문과 답변을 볼 수 있어요.')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('member navigation uses Q&A only and preserves old messages as read-only history',async({page},info)=>{
 await backend(page);
 await page.route('**/api/member/messages**',r=>r.fulfill({json:{rows:[{id:id(12),content:'이전 개인 대화',senderName:'운영자',createdAt:new Date().toISOString(),readAt:null}],canSendToMembers:false,unreadCount:1,nextCursor:null}}));
 await page.route('**/api/member/push**',r=>r.fulfill({json:{enabled:false}}));
 await page.goto('/question-hub-test?member=1');
  await expect(page.getByRole('navigation', {name:'마이페이지',exact:true})).toBeVisible();

 const nav=page.getByRole('navigation',{name:'마이페이지',exact:true});
 await expect(nav.getByRole('link',{name:'질문·답변',exact:true})).toBeVisible();await expect(nav.getByRole('link',{name:'메시지',exact:true})).toHaveCount(0);await expect(nav.getByRole('link',{name:'내 자료실',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'이용 문의',exact:true})).toHaveCount(0);

 expect((await page.locator('summary').filter({hasText:'이전 메시지 기록'}).boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await page.locator('summary').filter({hasText:'이전 메시지 기록'}).click();await page.getByRole('button',{name:'내용 보기',exact:true}).click();await expect(page.getByText('이전 개인 대화')).toBeVisible();await expect(page.getByRole('button',{name:'답장 작성'})).toHaveCount(0);await expect(page.getByRole('textbox',{name:'메시지 내용'})).toHaveCount(0);
 await page.screenshot({path:info.outputPath('unified-member-questions.png'),fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('answered and closed questions explain their different meanings',async({page})=>{
 await backend(page);
 await page.route('**/api/platform/question-hub?mode=mine**',r=>r.fulfill({json:{questions:[{id:id(90),title:'답변을 받은 질문',content:'합성',status:'answered',is_resolved:false},{id:id(91),title:'종료한 질문',content:'합성',status:'answered',is_resolved:true}],hasMore:false}}));
 await page.goto('/question-hub-test');await page.getByRole('tab',{name:'내 질문',exact:true}).click();
 await expect(page.getByText('‘답변 있음’은 운영자가 답변을 남긴 질문', {exact:false})).toBeVisible();
 await page.getByRole('button',{name:'답변 있음',exact:true}).click();
 await expect(page.getByRole('heading',{name:'답변을 받은 질문'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'종료한 질문'})).toHaveCount(0);
 await page.getByRole('button',{name:'질문 종료',exact:true}).click();
 await expect(page.getByRole('heading',{name:'종료한 질문'})).toBeVisible();
});

test('the general inquiry link defaults to a private general inquiry',async({page})=>{
 await backend(page);
 await page.goto('/question-hub-test?view=general');
 await expect(page.getByRole('tab',{name:'질문하기',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByLabel('문의 종류')).toHaveValue('general');
 await expect(page.getByLabel('관련 학습')).toHaveCount(0);
 await expect(page.getByText('비밀 질문',{exact:true})).toBeVisible();
});

test('the mentor bell links to the expanded reply and clears the unread badge only after viewing it',async({page})=>{
 const questionId=id(9), answerId=id(10);
 let unread=0;
 const marks:Record<string,unknown>[]=[];
 await page.route('**/my/questions?**',async route=>{
  if(route.request().resourceType()!=='document')return route.fallback();
  await route.fulfill({response:await page.request.get('/question-hub-test?bell=1')});
 });
 await page.route('**/api/platform/lesson-questions?**',r=>r.fulfill({json:{questions:[],hasMore:false}}));
 await page.route('**/api/platform/question-hub**',r=>{
  if(r.request().method()==='POST'){
   marks.push(r.request().postDataJSON());
   unread=0;
   return r.fulfill({json:{ok:true}});
  }
  const params=new URL(r.request().url()).searchParams;
  if(params.get('mode')==='reply-notifications')return r.fulfill({json:{count:unread,questions:unread?[{id:questionId,title:'수업 중 남긴 질문',count:unread}]:[]}});
  if(params.get('question')===questionId)return r.fulfill({json:{questions:[{id:questionId,title:'수업 중 남긴 질문',content:'질문 본문',status:'answered'}],hasMore:false}});
  return r.fulfill({json:{questions:[],hasMore:false,contexts:[]}});
 });
 await page.route('**/api/platform/question-thread?**',r=>r.fulfill({json:{question:{id:questionId,status:'answered'},answers:[{id:answerId,content:'멘토가 남긴 새 답변',authorName:'멘토',source:'operator'}],nextCursor:null}}));
 await page.goto('/question-hub-test?lesson=1&bell=1');
 await page.getByRole('button',{name:'멘토 답변 알림',exact:true}).click();
 await expect(page.getByText('새 멘토 답변이 없어요.')).toBeVisible();
 await page.keyboard.press('Escape');
 unread=1;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.getByRole('button',{name:'멘토 답변 알림 1개'}).click();
 const panel=page.getByRole('region',{name:'멘토 답변 알림'});
 const box=await panel.boundingBox();
 expect(box!.x).toBeGreaterThanOrEqual(0);
 expect(box!.x+box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
 expect(marks).toHaveLength(0);
 await panel.getByRole('link',{name:/수업 중 남긴 질문/}).click();
 await expect(page).toHaveURL(new RegExp('question='+questionId));
 await expect(page.getByText('멘토가 남긴 새 답변',{exact:true})).toBeVisible();
 await expect.poll(()=>marks[0]).toEqual({action:'read-replies',questionId,answerIds:[answerId]});
 await expect(page.getByRole('button',{name:'멘토 답변 알림',exact:true})).toBeVisible();
});
