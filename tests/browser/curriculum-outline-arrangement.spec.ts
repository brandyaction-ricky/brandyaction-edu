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
      notices.push({...r.request().postDataJSON(),version:1});
      return r.fulfill({json:{id:notices[0].id}});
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
  await week.getByRole('button',{name:'＋ 필독글 쓰기'}).click();
  const dialog=page.getByRole('dialog',{name:'목차 글 작성'});
  await dialog.getByLabel('제목').fill('시작 전 안내');
  await dialog.getByLabel('본문').fill('기존 일차 사이에 들어가는 안내');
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
  const write=week.getByRole('button',{name:'＋ 필독글 쓰기'});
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
  await empty.getByRole('button',{name:'＋ 필독글 쓰기'}).click();
  await dialog.getByLabel('제목').fill('수업 전 읽을 글');
  await dialog.getByLabel('본문').fill('수업을 만들기 전에 발행합니다.');
  await dialog.getByRole('button',{name:'발행',exact:true}).click();
  await expect(empty.getByRole('button',{name:/필독글 · 공개 수업 전 읽을 글/})).toBeVisible();
  expect(notices[2]).toMatchObject({week_id:'empty',lesson_id:null});
  await first.getByRole('button',{name:/순서 변경/}).dragTo(empty.locator('summary').first());
  await expect(empty.locator('li[data-reorder-id="one"]')).toContainText('2일차');
  await expect(week.locator('li[data-reorder-id="two"]')).toContainText('1일차');

});
