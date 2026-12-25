import { test, expect } from '@playwright/test';
import type { ManagedNotice } from '../../lib/curriculum-outline-notice';

test('write a required notice directly in the outline and drag it independently of numbered lessons',async({page,isMobile})=>{
  const weeks=[{id:'week',course_id:'course-one',week_number:1,title:'회사 소개'},{id:'empty',course_id:'course-one',week_number:2,title:'시작 전'}];
  const lessons=[{id:'one',week_id:'week',day_number:1,title:'첫 수업'},{id:'two',week_id:'week',day_number:2,title:'둘째 수업'}];
  const notices: ManagedNotice[]=[];
  const savedText='직원이 작성한 필독 본문 '.repeat(580);
  const rich='edu-lesson:v1\n'+JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:savedText,marks:[{type:'bold'}]}]}]});
  await page.route('**/api/admin/lesson-author?lesson=two',r=>r.fulfill({json:{revision:'saved',
    payload:{form:{basic:{title:'기존 필독 원고'},format:'text',bodyText:'이전 본문'},blocks:{active:true,document:{checklist:[],blocks:[{type:'text',content:rich}]}}}}}));
  const moves: string[][]=[];
  await page.route('**/api/platform?**',r=>r.fulfill({json:{data:{curriculum_weeks:weeks,curriculum_lessons:lessons,cohorts:[{id:'cohort',course_id:'course-one',name:'가상 6기'}]}}}));
  await page.route('**/api/admin/outline-notices**',r=>{
    if(r.request().method()==='POST') {
      const input=r.request().postDataJSON();
      const saved={...input,version:input.version+1};
      const index=notices.findIndex(n=>n.id===saved.id);
      if(index<0)notices.push(saved);else notices[index]=saved;
      return r.fulfill({json:{id:saved.id,version:saved.version,published:saved.published}});
    }
    return r.fulfill({json:{notices}});
  });
  await page.route('**/api/admin/curriculum-outline-order',r=>{
    const {after}=r.request().postDataJSON(); moves.push(after.week);
    for (const [week,items] of Object.entries(after) as [string,string[]][]) {
      let day=0;
      for (const [i,id] of items.entries()) {
        const lesson=lessons.find(l=>l.id===id);
        if(lesson) {lesson.week_id=week;lesson.day_number=++day;continue;}
        const n=notices.find(n=>n.id===id)!;
        const prev=items.slice(0,i).reverse().find(key=>lessons.some(l=>l.id===key));
        const next=items.slice(i+1).find(key=>lessons.some(l=>l.id===key));
        n.lesson_id=prev || next || null;n.week_id=n.lesson_id?null:week;n.placement=prev?'after':'before';
      }
    }
    return r.fulfill({json:{ok:true}});
  });
  await page.goto('/curriculum-editor-test');
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  const week=page.getByRole('region',{name:'1주차 회사 소개',exact:true});
  await week.locator('summary').first().click();
  await week.getByRole('button',{name:'＋ 필독글·주말 부록 쓰기'}).click();
  const dialog=page.getByRole('dialog',{name:'목차 글 작성'});
  await dialog.getByLabel('제목').fill('시작 전 안내');
  await dialog.locator('[data-lesson-text] p').first().click();
  await page.keyboard.insertText('기존 일차 사이에 들어가는 안내');
  await dialog.getByRole('button',{name:'발행',exact:true}).click();
  const notice=week.locator('li.outline-placement-notice');
  await expect(notice).toContainText('필독글 · 공개');
  const grip=notice.getByRole('button',{name:/순서 변경/});
  const first=week.locator('li[data-reorder-id="one"]');
  if (isMobile) {
    await first.scrollIntoViewIfNeeded();
    const from=await grip.boundingBox(),to=await first.boundingBox();
    const touch=await page.context().newCDPSession(page);
    const start={x:from!.x+from!.width/2,y:from!.y+from!.height/2};
    const end={x:to!.x+to!.width/2,y:to!.y+to!.height/2};
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[end]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await grip.dragTo(first);
  }
  await expect.poll(()=>moves.length).toBe(1);
  expect(moves[0]).toEqual(['one',notices[0].id,'two']);
  await expect(first).toContainText('1일차');
  const second=week.locator('li[data-reorder-id="two"]');
  await expect(second).toContainText('2일차');
  await second.getByRole('button',{name:/순서 변경/}).dragTo(first);
  await expect.poll(()=>moves.length).toBe(2);
  await expect(second).toContainText('1일차');
  await expect(first).toContainText('2일차');
  await week.locator('ul:has(> li[data-reorder-id="two"])').screenshot({path:test.info().outputPath('목차-배치.png')});
  const write=week.getByRole('button',{name:'＋ 필독글·주말 부록 쓰기'});
  await expect(write).toBeEnabled();
  const writeTarget=week.locator('[data-reorder-id="write:week"]');
  await second.getByRole('button',{name:/순서 변경/}).dragTo(writeTarget);
  await expect(dialog.getByLabel('제목')).toHaveValue('기존 필독 원고');
  await expect(dialog.locator('[contenteditable=true]')).toContainText('직원이 작성한 필독 본문');
  await dialog.getByRole('button',{name:'발행',exact:true}).click();
  await expect.poll(()=>notices.length).toBe(2);
  expect(notices[1].source_lesson_id).toBe('two');
  expect(notices[1].body).toBe(rich);
  const empty=page.getByRole('region',{name:'2주차 시작 전',exact:true});
  await empty.locator('summary').first().click();
  await empty.getByRole('button',{name:'＋ 필독글·주말 부록 쓰기'}).click();
  await dialog.getByRole('radio',{name:'주말 부록'}).check();
  await dialog.getByLabel('제목').fill('수업 전 읽을 글');
  await expect(dialog).toContainText('2주차');
  await dialog.locator('[data-lesson-text] p').first().click();
  await page.keyboard.insertText('수업을 만들기 전에 발행합니다.');
  await dialog.getByRole('button',{name:'발행',exact:true}).click();
  await expect(empty.getByRole('button',{name:/주말 부록 · 공개 수업 전 읽을 글/})).toBeVisible();
  expect(notices[2]).toMatchObject({week_id:'empty',lesson_id:null,kind:'appendix',independent:true});
  await first.getByRole('button',{name:/순서 변경/}).dragTo(empty.locator('summary').first());
  await expect(empty.locator('li[data-reorder-id="one"]')).toContainText('2일차');
  await expect(week.locator('li[data-reorder-id="two"]')).toContainText('1일차');

});

test('필독글 본문에 넣은 이미지와 서식을 저장하고 관리자와 독자가 같은 순서로 본다', async ({page}) => {
  const imageId = 'aa000000-0000-4000-8000-000000000001';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5xkAAAAASUVORK5CYII=', 'base64');
  let saved: ManagedNotice | undefined;
  await page.route('**/api/platform?**', r => r.fulfill({json:{data:{
    curriculum_weeks:[{id:'w',course_id:'course-one',week_number:1,title:'안내'}],
    curriculum_lessons:[{id:'l',week_id:'w',day_number:1,title:'수업'}],
    cohorts:[{id:'c',course_id:'course-one',name:'검수 기수'}],
  }}}));
  await page.route('**/api/admin/outline-notices**', r => {
    if (r.request().method() === 'POST') saved = {...r.request().postDataJSON(),version:r.request().postDataJSON().version+1};
    return r.fulfill({json:r.request().method() === 'POST' ? {id:saved!.id,version:saved!.version,published:saved!.published} : {notices:saved?[saved]:[]}});
  });
  await page.route('https://example.org/notice.mp4', r => r.fulfill({path:'tests/browser/fixture/media/video-preview.mp4',contentType:'video/mp4'}));
  const calls: string[] = [];
  await page.route('**/api/platform/lesson-media**', r => {
    if (r.request().method()==='GET') return r.fulfill({body:png,contentType:'image/png'});
    const body = r.request().postDataJSON();
    calls.push(body.action);
    if (body.action==='prepare') expect(body.courseId).toBe('course-one');
    return r.fulfill({json:{id:imageId, signedUrl:'/fixture/upload', contentType:'image/png'}});
  });
  await page.route('**/fixture/upload', r => r.fulfill({status:200}));
  await page.goto('/curriculum-editor-test');
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  const week = page.getByRole('region',{name:'1주차 안내',exact:true});
  await week.locator('summary').first().click();
  await week.getByRole('button',{name:'＋ 필독글·주말 부록 쓰기'}).click();
  const dialog = page.getByRole('dialog',{name:'목차 글 작성'});
  await dialog.getByLabel('제목').fill('그림 안내');
  const body = dialog.getByRole('textbox',{name:'본문',exact:true});
  await body.locator('p').first().click();
  await page.keyboard.type('/');
  await dialog.getByRole('group',{name:'문서에 넣을 항목'}).getByRole('button',{name:'닫기'}).click();
  await page.keyboard.insertText('설치 위치');
  await body.press('Shift+Home');
  await dialog.getByRole('button',{name:'굵게',exact:true}).click();
  await body.press('ControlOrMeta+End');
  const add = dialog.getByRole('button',{name:'+ 현재 위치에 추가',exact:true});
  const menuItems = dialog.getByRole('group',{name:'문서에 넣을 항목'});
  await add.click();
  await expect(menuItems.getByRole('button')).toHaveText([
    '큰 제목','작은 제목','본문','이미지','파일 첨부','음성','영상','중간 질문','외부 링크','복사할 프롬프트',
    '프롬프트 생성기','확인 문제','구분선','페르소나 생성기','랜딩페이지 기획 문답','레시피 실행 계산기','마진 계산기','마케팅 퍼널','닫기',
  ]);
  await menuItems.getByRole('button',{name:'이미지',exact:true}).click();
  await dialog.getByLabel('이미지 파일 선택').setInputFiles({name:'step.png',mimeType:'image/png',buffer:png});
  await expect(body.locator('img')).toBeVisible();
  await dialog.getByRole('button',{name:'설정 닫기'}).click();
  await add.click();
  await menuItems.getByRole('button',{name:'영상',exact:true}).click();
  await dialog.getByPlaceholder('https://').fill('https://example.org/notice.mp4');
  await dialog.getByRole('button',{name:'설정 닫기'}).click();
  await add.click();
  await menuItems.getByRole('button',{name:'구분선',exact:true}).click();
  await dialog.getByRole('button',{name:'설정 닫기'}).click();
  const dialogBounds = await dialog.boundingBox();
  const saveBounds = await dialog.getByRole('button',{name:'발행',exact:true}).boundingBox();
  expect(saveBounds!.y + saveBounds!.height).toBeLessThanOrEqual(dialogBounds!.y + dialogBounds!.height + 1);
  await dialog.screenshot({path:test.info().outputPath('필독글-작성.png')});
  await dialog.getByRole('button',{name:'발행',exact:true}).click();
  const edit = week.getByRole('button',{name:/필독글 · 공개 그림 안내/});
  await edit.click();
  await expect(body.locator('[data-lesson-text] strong')).toHaveText('설치 위치');
  await expect(body.locator('img')).toHaveCount(1);
  expect(calls).toEqual(['prepare','complete']);
  expect(saved!.body).toContain(imageId);
  expect(saved!.body).not.toContain('/fixture/upload');
  await page.route('**/api/platform/curriculum-review?**',r=>{
    const q = new URL(r.request().url()).searchParams;
    if(q.has('noticeMedia')) {
      expect(q.get('notice')).toBe(saved!.id);
      expect(q.get('noticeMedia')).toBe(imageId);
      return r.fulfill({body:png,contentType:'image/png'});
    }
    if(q.has('lesson')) return r.fulfill({json:{document:null,body:'다음 수업'}});
    return r.fulfill({json:{cohortId:'c',cohorts:[{id:'c',courseId:'course-one',title:'검수'}],lessons:[
      {id:'l',title:'수업',week:1,day:1,weekTitle:'안내',studentUnlocked:true,notices:[saved]}]}});
  });
  await page.goto('/staff-curriculum-review-test');
  const menu = page.getByRole('button',{name:'학습 목록',exact:true});
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded')==='false') await menu.click();
  await page.getByRole('button',{name:/필독.*그림 안내/}).click();
  const article=page.getByRole('article',{name:'그림 안내'});
  await expect(article.locator('p strong')).toHaveText('설치 위치');
  await expect.poll(()=>article.locator('img').evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(1);
  await expect(article.locator('video')).toHaveAttribute('src','https://example.org/notice.mp4');
  await expect(article.locator('hr')).toBeVisible();
  const video = article.locator('video');
  await video.evaluate((el: HTMLVideoElement) => { el.muted = true; return el.play(); });
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0);
  await article.getByRole('button',{name:/크게 보기/}).click();
  await expect(page.getByRole('dialog',{name:'이미지 크게 보기'})).toBeVisible();
});

test('공개 필독글과 비공개 부록을 목록과 수정 창에서 확인 후 삭제한다', async ({page}) => {
  const notices = [
    {id:'required', kind:'required', title:'공개 안내', published:true},
    {id:'appendix', kind:'appendix', title:'비공개 읽을거리', published:false},
  ].map(n=>({...n,week_id:'w',independent:true,placement:'before',body:'본문',version:2}));
  const deletes: string[] = [];
  await page.route('**/api/platform?**', r=>r.fulfill({json:{data:{
    curriculum_weeks:[{id:'w',course_id:'course-one',week_number:1,title:'안내'}],
    curriculum_lessons:[{id:'l',week_id:'w',day_number:1,title:'기존 수업'}],
    cohorts:[{id:'c',course_id:'course-one',name:'검수 기수'}],
  }}}));
  await page.route('**/api/admin/outline-notices**', r=>{
    if (r.request().method()==='GET') return r.fulfill({json:{notices}});
    expect(r.request().method()).toBe('DELETE');
    const data=r.request().postDataJSON();
    const index=notices.findIndex(n=>n.id===data.id);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(data).toEqual({id:notices[index].id,version:2,cohort:'c'});
    deletes.push(data.id);
    notices.splice(index,1);
    return r.fulfill({json:{id:data.id}});
  });
  await page.goto('/curriculum-editor-test');
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  const week=page.getByRole('region',{name:'1주차 안내',exact:true});
  await week.locator('summary').first().click();
  const listDelete=week.getByRole('button',{name:'공개 안내 삭제',exact:true});
  const messages: string[] = [];
  async function chooseDeletion(button: string) {
    const dialog = page.getByRole('dialog', { name: '목차 글 삭제' });
    messages.push(await dialog.locator('.admin-dialog-body').textContent() ?? '');
    await dialog.getByRole('button', { name: button, exact: true }).click();
  }
  await listDelete.click();
  await chooseDeletion('취소');
  await expect(listDelete).toBeVisible();
  expect(deletes).toEqual([]);
  await listDelete.click();
  await chooseDeletion('삭제');
  await expect(listDelete).toHaveCount(0);
  await week.getByRole('button',{name:'주말 부록 · 비공개 비공개 읽을거리',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'목차 글 작성'});
  await editor.getByRole('button',{name:'삭제',exact:true}).click();
  await chooseDeletion('삭제');
  await expect(editor).toHaveCount(0);
  await expect(week.getByText('비공개 읽을거리',{exact:true})).toHaveCount(0);
  await expect(week.locator('[data-reorder-id="l"]')).toContainText('1일차');
  expect(deletes).toEqual(['required','appendix']);
  expect(messages).toEqual([
    '공개 안내\n학생에게 보이는 글입니다.\n이 글을 삭제할까요?',
    '공개 안내\n학생에게 보이는 글입니다.\n이 글을 삭제할까요?',
    '비공개 읽을거리\n이 글을 삭제할까요?',
  ]);
});
