import { test, expect, type Page } from '@playwright/test';

async function setup(page: Page, options: {fail?: boolean; blocks?: boolean; quiz?: boolean; cohorts?: {id:string; name:string; course_id:string}[]} = {}) {
  const writes: {section?:string; id?:string; values?:Record<string, unknown>}[] = [];
  const weeks = [{ id: 'week-one', course_id: 'course-one', week_number: 0, title: '온보딩', is_published: true }, {id:'week-two',course_id:'course-one',week_number:1,title:'회사의 두뇌 만들기',is_published:false}];
  const lessons = [{ id: 'lesson-one', week_id:'week-one',day_number:1,title:'학습 목적 이해하기',is_published:true,content_type:'text'}, {id:'lesson-two',week_id:'week-two',day_number:2,title:'AI에게 내 사업 알려주기',is_published:false,content_type:'text'}];
  const quizzes = options.quiz ? [{mission_id:'mission-one',revision:'revision-one',pass_percent:100,questions:[{id:'q1',prompt:'첫 질문',options:['답 A','답 B'],correctIndex:0}]}] : [];
  const contents = [{lesson_id:'lesson-one',body_text:'온보딩 본문'},{lesson_id:'lesson-two',body_text:'비공개 원문'}];
  await page.route('**/api/platform?**',route=> { const query=new URL(route.request().url()).searchParams;return route.fulfill({json:{data: query.get('record')==='course-two' ? {curriculum_weeks:[],curriculum_lessons:[],lesson_contents:[]} : {cohorts:options.cohorts || [],curriculum_weeks:weeks,curriculum_lessons:lessons,lesson_contents:contents,curriculum_missions: options.quiz ? [{id:'mission-one',lesson_id:'lesson-one',title:'첫 미션'}] : [],mission_quizzes:quizzes}}}); });
  await page.route('**/studio-save',async route=>{
    const body=route.request().postDataJSON();writes.push(body);
    if(options.fail) return route.fulfill({status:409,json:{error:'다른 관리자가 수정했습니다. 다시 확인해 주세요.'}});
    if(body.section==='learning') {
      const row=lessons.find(item=>item.id===body.id);
      if(row) Object.assign(row,body.values);
      else lessons.push({id:'lesson-new',...body.values});
    }
    if(body.action==='quiz') { expect(body.revision).toBe(quizzes[0].revision);Object.assign(quizzes[0],{revision:'revision-next',questions:body.quiz.questions}); }
    if(body.section==='contents') { const row=contents.find(item=>item.lesson_id===body.values.lesson_id); if(row) Object.assign(row,body.values); else contents.push(body.values); }
    await route.fulfill({json:{row:lessons.find(item=>item.id===body.id)||lessons.at(-1)}});
  });
  const blockWrites: unknown[] = [];
  let document = {schemaVersion:1,blocks:[{id:'intro',type:'text',content:'수업 문서 본문'},{id:'q-one',type:'question',question:{label:'오늘의 목표는?',kind:'text',required:true}},{id:'gen-one',type:'prompt-generator',content:'나의 목표: {goal}',fields:[{id:'field-goal',variable:'goal',label:'목표',placeholder:'',required:true,sensitive:false}]}],checklist:[],completion:{mode:'mentor',requireAnswers:true,requireQuizPass:false}};
  await page.route('**/api/platform/lesson-blocks**',async route=>{
    if(route.request().method()==='POST') { const body=route.request().postDataJSON();blockWrites.push(body);document=body.document;await route.fulfill({json:{revision:body.requestId}});return; }
    await route.fulfill({json:{document:options.blocks?document:null,revision:'bbbbbbbb-1111-4111-8111-111111111111',editable:true}});
  });
  return {writes,lessons,blockWrites};
}
async function openLesson(page:Page, second=false) {
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  await page.locator('.studio-week-disclosure > summary').nth(second?1:0).click();
  await page.getByRole('button',{name:second?'1일차 AI에게 내 사업 알려주기':'1일차 학습 목적 이해하기',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue(second?'AI에게 내 사업 알려주기':'학습 목적 이해하기');
}

test('product picker opens scoped document editing, full week rows work by keyboard and layout fits',async({page,viewport},info)=>{
  await setup(page);await page.goto('/curriculum-editor-test');await openLesson(page);
  await expect(page.getByRole('button', {name:'질문하기', exact:true})).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'학습 내용',exact:true})).toBeVisible();
  const header=page.locator('.studio-week-disclosure > summary').first();await header.focus();await page.keyboard.press('Enter');await expect(page.getByRole('button',{name:'1일차 학습 목적 이해하기'})).toBeHidden();await page.keyboard.press('Enter');
  const bounds=await header.boundingBox();expect(bounds!.height).toBeGreaterThanOrEqual(44);
  const layout=await page.evaluate(()=>{
    const workspace=document.querySelector<HTMLElement>('.curriculum-studio');
    const outline=document.querySelector<HTMLElement>('.curriculum-outline');
    const select=document.querySelector<HTMLElement>('.studio-product-bar select');
    const panel=document.querySelector<HTMLElement>('.studio-document-header');
    const style=workspace?getComputedStyle(workspace):null;
    return {fits:document.documentElement.scrollWidth<=innerWidth,columns:style?.gridTemplateColumns||'',gap:style?.columnGap||'',outlineWidth:Math.round(outline?.getBoundingClientRect().width||0),controlHeight:Math.round(select?.getBoundingClientRect().height||0),radius:panel?getComputedStyle(panel).borderRadius:''};
  });
  expect(layout.fits).toBe(true);expect(layout.controlHeight).toBe((page.viewportSize()?.width || 0)<=720?44:36);expect(layout.radius).toBe('10px');
  if(info.project.name==='desktop'){expect(layout.outlineWidth).toBe(320);expect(layout.gap).toBe('16px');expect(layout.columns.split(' ')).toHaveLength(2);}else{expect(layout.columns.split(' ')).toHaveLength(1);}
  await page.screenshot({path:info.outputPath('curriculum-studio.png'),fullPage:true});
});

test('unsaved document stays on cancel, saves before switching and never publishes a hidden lesson',async({page})=>{
  const {writes}=await setup(page);await page.goto('/curriculum-editor-test');await openLesson(page,true);
  await page.getByRole('textbox',{name:'수업 제목',exact:true}).fill('비공개 수업 수정');
  await page.locator('.studio-week-disclosure > summary').first().click();
  await page.getByRole('button',{name:'1일차 학습 목적 이해하기'}).click();
  await page.getByRole('button',{name:'계속 작성',exact:true}).click();await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue('비공개 수업 수정');expect(writes).toHaveLength(0);
  await page.getByRole('button',{name:'1일차 학습 목적 이해하기'}).click();await page.getByRole('button',{name:'저장하고 이동',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue('학습 목적 이해하기');
  expect(writes.find(body=>body.section==='learning')).toMatchObject({id:'lesson-two',values:{title:'비공개 수업 수정',is_published:false,week_id:'week-two'}});
});

test('failed save keeps edits and course selection, then refresh resumes last saved location only for this actor',async({page})=>{
  const {writes}=await setup(page,{fail:true});await page.goto('/curriculum-editor-test');await openLesson(page);
  await page.getByRole('textbox',{name:'수업 제목',exact:true}).fill('저장 전 제목');await page.getByRole('combobox',{name:'편집할 상품'}).selectOption('course-two');
  await page.getByRole('button',{name:'저장하고 이동'}).click();await expect(page.getByRole('alert').filter({hasText:'현재 수업을 유지'})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue('저장 전 제목');await expect(page.getByRole('combobox',{name:'편집할 상품'})).toHaveValue('course-one');expect(writes).toHaveLength(1);
  await page.goto('/curriculum-editor-test?actor=other');await expect(page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'})).toBeVisible();
});

test('new lesson keeps chosen week and is private; recent selection opens directly after reload',async({page})=>{
  const {writes}=await setup(page);await page.goto('/curriculum-editor-test');await openLesson(page,true);
  const week=page.getByRole('region',{name:'1주차 회사의 두뇌 만들기'});await week.getByRole('button',{name:'＋ 학습 추가'}).click();await week.getByRole('textbox',{name:'새 일차 제목'}).fill('새로운 연습');await week.getByRole('button',{name:'일차 추가',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue('새로운 연습');expect(writes[0]).toMatchObject({section:'learning',values:{week_id:'week-two',is_published:false,is_preview:false}});
  await page.reload();await expect(page.getByRole('textbox',{name:'수업 제목',exact:true})).toHaveValue('새로운 연습');
});

test('continuous document opens directly and saving keeps question, generator and mentor-review identity',async({page},info)=>{
 const {blockWrites}=await setup(page,{blocks:true});await page.goto('/curriculum-editor-test?blocks=1');await openLesson(page,true);
 await expect(page.getByText('1 · 수업 정보',{exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'2 · 학습 구성'})).toBeVisible();
 await expect(page.getByText('3 · 반복 학습 운영',{exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'4 · 확인 퀴즈'})).toBeVisible();await expect(page.getByText('저장 기록 · 이전 편집본 복구',{exact:true})).toBeVisible();
 const editorDocument=page.getByRole('textbox',{name:'수업 문서',exact:true});await expect(editorDocument).toBeVisible();await expect(editorDocument).toContainText('오늘의 목표는?');
 await expect(page.getByRole('link',{name:'학습 구성 편집·미리보기'})).toHaveCount(0);
 await editorDocument.locator('[data-author-block="intro"] p').click();await page.keyboard.press('End');await page.keyboard.type(' 수정한 문장');
 await page.getByRole('button',{name:'학습 저장',exact:true}).first().click();await expect(page.getByText('학습 기본 정보와 콘텐츠를 저장했습니다.',{exact:true})).toBeVisible();
 expect(blockWrites[0]).toMatchObject({document:{blocks:expect.arrayContaining([{id:'q-one',type:'question',question:{label:'오늘의 목표는?',kind:'text',required:true}},{id:'gen-one',type:'prompt-generator',content:'나의 목표: {goal}',fields:[{id:'field-goal',variable:'goal',label:'목표',placeholder:'',required:true,sensitive:false}]}]),completion:{mode:'mentor',requireAnswers:true,requireQuizPass:false}}});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('curriculum-document.png'),fullPage:true});
});

test('quiz drafts block lesson changes and a second quiz save uses the refreshed revision',async({page})=>{
 await setup(page,{quiz:true});await page.goto('/curriculum-editor-test');await openLesson(page);
 await page.getByRole('textbox',{name:'1번 문제',exact:true}).fill('수정한 질문');
 await page.getByRole('combobox',{name:'편집할 상품'}).selectOption('course-two');await page.getByRole('button',{name:'저장하고 이동'}).click();
 await expect(page.getByText('아래 확인 퀴즈의 변경사항을 먼저 저장해 주세요.')).toBeVisible();await expect(page.getByRole('textbox',{name:'1번 문제',exact:true})).toHaveValue('수정한 질문');
 await page.getByRole('button',{name:'퀴즈 저장',exact:true}).click();await expect(page.getByRole('button',{name:'퀴즈 저장',exact:true})).toBeDisabled();
 await page.getByRole('textbox',{name:'1번 문제',exact:true}).fill('다시 수정한 질문');await page.getByRole('button',{name:'퀴즈 저장',exact:true}).click();await expect(page.getByRole('button',{name:'퀴즈 저장',exact:true})).toBeDisabled();
});

test('outline search keeps unsaved week settings and blocks leaving until they are saved',async({page})=>{
 await setup(page);await page.goto('/curriculum-editor-test');await openLesson(page);
 const week=page.getByRole('region',{name:'0주차 온보딩'});await week.getByText('주차 설정',{exact:true}).click();await week.getByRole('textbox',{name:'주차 제목',exact:true}).fill('수정 중인 온보딩');
 await page.getByRole('searchbox',{name:'수업 찾기'}).fill('회사의');await expect(week).toBeHidden();await page.getByRole('searchbox',{name:'수업 찾기'}).fill('');await expect(week.getByRole('textbox',{name:'주차 제목',exact:true})).toHaveValue('수정 중인 온보딩');
 await page.getByRole('combobox',{name:'편집할 상품'}).selectOption('course-two');await expect(page.getByRole('alert').filter({hasText:'주차 설정을 먼저 저장'})).toBeVisible();await expect(page.getByRole('combobox',{name:'편집할 상품'})).toHaveValue('course-one');
});

test('curriculum day labels continue across weeks in the outline, header, preview and order dialog',async({page})=>{
 const weeks=[{id:'intro',course_id:'course-one',week_number:0,title:'준비',is_published:true},{id:'w1',course_id:'course-one',week_number:1,title:'첫 주',is_published:true},{id:'w2',course_id:'course-one',week_number:2,title:'둘째 주',is_published:true}];
 const lessons=[{id:'intro-lesson',week_id:'intro',day_number:1,title:'준비 수업',content_type:'text'},...Array.from({length:5},(_,i)=>({id:'one-'+i,week_id:'w1',day_number:i+1,title:'첫 주 수업 '+(i+1),content_type:'text'})),{id:'six',week_id:'w2',day_number:1,title:'이어지는 수업',content_type:'text'},{id:'seven',week_id:'w2',day_number:2,title:'다음 수업',content_type:'text'}];
 const data={curriculum_weeks:weeks,curriculum_lessons:lessons,lesson_contents:lessons.map(l=>({lesson_id:l.id,body_text:'검수 본문'}))};
 await page.route('**/api/platform?**',r=>r.fulfill({json:{data}}));
 await page.goto('/curriculum-editor-test');await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
 await page.locator('.studio-week-disclosure > summary').filter({hasText:'2주차'}).click();
 await page.getByRole('button',{name:'6일차 이어지는 수업',exact:true}).click();
 await expect(page.locator('.studio-document-heading')).toContainText('2주차 · 6일차');
 await page.getByRole('button',{name:'학습자 미리보기',exact:true}).click();await expect(page.locator('.learning-preview-badges')).toContainText('DAY 6');
 const region=page.getByRole('region',{name:'2주차 둘째 주'});
 await region.getByRole('button',{name:'수업 순서 바꾸기'}).click();
 const dialog=page.getByRole('dialog');await expect(dialog.locator('li').first()).toContainText('6일차');
 await dialog.getByRole('button',{name:'다음 수업 위로'}).click();await expect(dialog.locator('li').first()).toContainText('현재 7일차 → 6일차');
});

test('focus mode preserves unsaved text while hiding only navigation and management', async ({page}, info) => {
  const {writes}=await setup(page); await page.goto('/curriculum-editor-test'); await openLesson(page);
  const editor=page.getByRole('textbox',{name:'학습 내용',exact:true});
  await editor.fill('저장 전 작성 내용 가나다');
  await page.getByRole('button',{name:'수업 작성에 집중',exact:true}).click();
  await expect(page.locator('.curriculum-outline')).toBeHidden();
  await expect(page.locator('.studio-management-bar')).toBeHidden();
  await expect(editor).toHaveText('저장 전 작성 내용 가나다');
  await expect(editor).toBeVisible();
  await page.screenshot({path:info.outputPath('focus-mode.png'),fullPage:true});
  await page.getByRole('button',{name:'목차·설정 다시 보기',exact:true}).click();
  await expect(page.locator('.curriculum-outline')).toBeVisible();
  await expect(editor).toHaveText('저장 전 작성 내용 가나다');
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('lesson search handles case, hides nonmatching lessons, and recovers from no result',async({page})=>{
  const {lessons}=await setup(page);
  lessons.push({id:'lesson-three',week_id:'week-two',day_number:3,title:'고객 인터뷰 준비하기',is_published:false,content_type:'text'});
  await page.goto('/curriculum-editor-test');
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  await page.getByRole('searchbox',{name:'수업 찾기'}).fill('ai');
  await expect(page.locator('.studio-lesson-link').filter({hasText:'AI에게 내 사업 알려주기'})).toBeVisible();
  await expect(page.locator('.studio-lesson-link').filter({hasText:'고객 인터뷰 준비하기'})).toBeHidden();
  await page.getByRole('searchbox',{name:'수업 찾기'}).fill('없는 제목');
  await expect(page.getByText('검색한 수업이 없습니다.')).toBeVisible();
  await page.getByRole('button',{name:'검색 지우기'}).click();
  await expect(page.getByRole('searchbox',{name:'수업 찾기'})).toHaveValue('');
});

test('place and edit a required notice beside the selected lesson order', async ({ page }) => {
  const { writes } = await setup(page, { cohorts: [
    { id: 'four', course_id: 'course-one', name: '4기' },
    { id: 'six', course_id: 'course-one', name: '6기' },
  ] });
  const notices = [{ id: 'old', lesson_id: 'lesson-one', kind: 'notice', placement: 'after',
    title: '다른 수업 공지', body: '이전 글', published: false, version: 1 }];
  await page.route('**/api/admin/outline-notices**', async route => {
    if (route.request().method() === 'GET') {
      expect(new URL(route.request().url()).searchParams.get('cohort')).toBe('six');
      return route.fulfill({ json: { notices } });
    }
    const draft = route.request().postDataJSON();
    expect(draft).toMatchObject({ cohort: 'six', lesson_id: 'lesson-two', kind: 'required', title: '도구 준비' });
    notices.splice(1, 1, { ...draft, version: draft.version + 1 });
    return route.fulfill({ json: { id: draft.id } });
  });
  await page.goto('/curriculum-editor-test');
  await openLesson(page, true);
  await page.locator('.studio-lesson-settings > summary').click();
  await page.getByText('이 수업 앞뒤에 공지·필독글 배치', { exact: true }).click();
  await expect(page.getByLabel('공지할 기수')).toHaveValue('');
  await page.getByLabel('공지할 기수').selectOption('six');
  await expect(page.getByRole('button', { name: /다른 수업 공지/ })).toHaveCount(0);
  await page.getByRole('button', { name: '공지·필독글 추가' }).click();
  const panel = page.getByRole('group', { name: '새 공지', exact: true });
  await expect(panel.getByText(/기준 수업 · .*AI에게 내 사업 알려주기/)).toBeVisible();
  await panel.getByLabel('제목').fill('도구 준비');
  await panel.getByLabel('제목').press('Enter');
  await panel.getByRole('textbox',{name:'본문',exact:true}).fill('수업 전에 읽어 주세요.');
  await panel.getByLabel('표시 위치').selectOption('before');
  await panel.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByRole('button', { name: '수업 앞 · 비공개 · 필독 · 도구 준비' }).click();
  const edit = page.getByRole('group', { name: '공지 수정' });
  await edit.getByLabel('표시 위치').selectOption('after');
  await edit.getByRole('checkbox').check();
  await edit.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '수업 뒤 · 공개 · 필독 · 도구 준비' })).toBeVisible();
  await expect(page.getByLabel('주차 안 수업 순서', { exact: false })).toHaveValue('2');
  expect(writes).toHaveLength(0);
});
