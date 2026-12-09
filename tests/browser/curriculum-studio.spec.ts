import { expect,test } from '@playwright/test';
test('compact outline supports contextual creation, preview and protects unsaved lesson content',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-week',course_id:'synthetic-course',week_number:1,title:'기존 합성 주차'}],curriculum_lessons:[{id:'one',week_id:'synthetic-week',day_number:1,title:'첫 학습',content_type:'text'},{id:'two',week_id:'synthetic-week',day_number:2,title:'둘째 학습',content_type:'text'}],lesson_contents:[{lesson_id:'one',body_text:'첫 본문'},{lesson_id:'two',body_text:'두번째 본문'}]}}}));
 await page.goto('/product-sale-test');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 await expect(page.locator('.editor-aside')).toBeHidden();await expect(page.getByRole('textbox',{name:'주차 제목',exact:true})).toBeHidden();
 const week=page.getByRole('region',{name:'1주차 기존 합성 주차'});
 await week.getByRole('button',{name:/^학습 편집 ·/}).nth(0).click();await page.getByRole('textbox',{name:'학습 본문'}).fill('수정 중 본문');
 await page.getByRole('button',{name:'학습 내용 미리보기',exact:true}).click();await expect(page.getByRole('region',{name:'학습 내용 미리보기'})).toContainText('수정 중 본문');
 page.once('dialog',d=>d.dismiss());await week.getByRole('button',{name:/^학습 편집 ·/}).nth(1).click();await expect(page.getByRole('textbox',{name:'학습 본문'})).toHaveText('수정 중 본문');
 page.once('dialog',d=>{expect(d.message()).toContain('저장하지 않은');return d.dismiss();});await page.getByRole('button',{name:'목록으로',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'학습 본문'})).toHaveText('수정 중 본문');
 await week.getByRole('button',{name:'＋ 학습 추가'}).click();await expect(week.getByRole('textbox',{name:'새 일차 제목'})).toBeVisible();
 await expect(page.getByLabel('합성 저장 횟수')).toHaveText('0');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('imported block lessons show registered content and open their full editor instead of an empty text field',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-week',course_id:'synthetic-course',week_number:1,title:'가져온 주차',is_published:true}],curriculum_lessons:[{id:'imported',week_id:'synthetic-week',day_number:1,title:'질문과 도구',content_type:'text',has_blocks:true}],lesson_contents:[]}}}));
 await page.goto('/product-sale-test');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 const week=page.getByRole('region',{name:'1주차 가져온 주차'});await expect(week).toContainText('내용 등록됨');await expect(week).not.toContainText('내용 없음');await week.getByRole('button',{name:/^학습 편집 ·/}).click();
 await expect(page.getByRole('link',{name:'학습 구성 편집·미리보기'})).toHaveAttribute('href','/admin/learning-editor?id=imported');await expect(page.getByRole('textbox',{name:'학습 본문'})).toHaveCount(0);
 await page.getByRole('checkbox',{name:'일차 공개'}).check();await page.getByRole('button',{name:'일차 저장',exact:true}).click();await expect(page.getByLabel('합성 커리큘럼 저장 횟수')).toHaveText('1');
 const mutation=JSON.parse(await page.getByLabel('합성 커리큘럼 요청').innerText());expect(mutation).toMatchObject({action:'save',section:'learning',id:'imported',values:{is_published:true}});
});

test('lesson removal uses a confirmation and the recoverable archive action',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-week',course_id:'synthetic-course',week_number:1,title:'보관 검수 주차'}],curriculum_lessons:[{id:'one',week_id:'synthetic-week',day_number:1,title:'보관 검수 학습',content_type:'text'}],lesson_contents:[{lesson_id:'one',body_text:'기록 보존 대상'}]}}}));
 await page.goto('/product-sale-test');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 const week=page.getByRole('region',{name:'1주차 보관 검수 주차'});
 page.once('dialog',dialog=>{expect(dialog.message()).toContain('학습 진도·미션 제출 기록·자료는 지우지 않고 보관');return dialog.accept();});
 await week.getByRole('button',{name:'보관 검수 학습 삭제',exact:true}).click();
 await expect(page.getByLabel('합성 보관 요청')).toContainText('"kind":"lesson"');
 await expect(page.getByLabel('합성 보관 요청')).toContainText('"archived":true');
});

test('new week reuses the lowest active number when only deleted week one remains',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-archived-week',course_id:'synthetic-course',week_number:1,title:'삭제된 첫 주차',archived_at:'2026-09-28T00:00:00Z'}],curriculum_lessons:[],lesson_contents:[]}}}));
 await page.goto('/product-sale-test?archivedFirst=1');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 await expect(page.getByText('먼저 주차를 추가해 주세요.')).toBeVisible();
 await page.getByRole('textbox',{name:'새 주차 제목'}).fill('새 첫 주차');
 await page.getByRole('button',{name:'주차 추가'}).click();
 await expect(page.getByLabel('합성 커리큘럼 저장 횟수')).toHaveText('1');
 const body=JSON.parse(await page.getByLabel('합성 커리큘럼 요청').innerText());
 expect(body).toMatchObject({action:'create-curriculum-week',title:'새 첫 주차',courseId:'synthetic-course'});
 expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);expect(body.week_number).toBeUndefined();
});

test('restoring a reused week number asks before moving the archived week',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-active-week',course_id:'synthetic-course',week_number:1,title:'현재 사용 중인 주차'},{id:'synthetic-archived-week',course_id:'synthetic-course',week_number:1,title:'복구할 기존 주차',archived_at:'2026-09-28T00:00:00Z'}],curriculum_lessons:[],lesson_contents:[]}}}));
 await page.goto('/product-sale-test?archiveCollision=1');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 await page.locator('.curriculum-archive > summary').click();
 page.once('dialog',dialog=>{expect(dialog.message()).toContain('1주차 번호는 이미 사용 중');expect(dialog.message()).toContain('학습 기록과 연결은 그대로 유지');return dialog.accept();});
 await page.getByRole('button',{name:'주차 복구'}).click();
 await expect(page.getByLabel('합성 보관 시도')).toHaveText('1');
 await expect(page.getByLabel('합성 보관 요청')).toContainText('"reassignOnConflict":true');
});

test('restoring a reused week number can be cancelled without changing it',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-active-week',course_id:'synthetic-course',week_number:1,title:'현재 사용 중인 주차'},{id:'synthetic-archived-week',course_id:'synthetic-course',week_number:1,title:'복구할 기존 주차',archived_at:'2026-09-28T00:00:00Z'}],curriculum_lessons:[],lesson_contents:[]}}}));
 await page.goto('/product-sale-test?archiveCollision=1');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 await page.locator('.curriculum-archive > summary').click();
 page.once('dialog',dialog=>{expect(dialog.message()).toContain('1주차 번호는 이미 사용 중');return dialog.dismiss();});
 await page.getByRole('button',{name:'주차 복구'}).click();
 await expect(page.getByRole('button',{name:'주차 복구'})).toBeVisible();
 await expect(page.getByLabel('합성 보관 요청')).toHaveText('null');
});

test('a restore conflict discovered during the request asks before retrying in another free slot',async({page})=>{
 await page.route('**/api/platform?**part=curriculum',r=>r.fulfill({json:{data:{curriculum_weeks:[{id:'synthetic-archived-week',course_id:'synthetic-course',week_number:1,title:'복구할 기존 주차',archived_at:'2026-09-28T00:00:00Z'}],curriculum_lessons:[],lesson_contents:[]}}}));
 await page.goto('/product-sale-test?archivedFirst=1&restoreRace=1');await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
 await page.locator('.curriculum-archive > summary').click();
 page.once('dialog',dialog=>{expect(dialog.message()).toContain('복구 중 1주차 번호가 다른 주차에 배정');return dialog.accept();});
 await page.getByRole('button',{name:'주차 복구'}).click();
 await expect(page.getByLabel('합성 보관 시도')).toHaveText('2');
 await expect(page.getByLabel('합성 보관 요청')).toContainText('"reassignOnConflict":true');
});

test('a cohort notice can be inserted, moved, and unpublished independently of lesson numbers', async ({page}) => {
  const lessons=['첫 수업','두 번째 수업'].map((title,i)=>({id:'lesson'+i,week_id:'w',day_number:i+1,title,content_type:'text'}));
  await page.route('**/api/platform?**part=curriculum',route=>route.fulfill({json:{data:{
    cohorts:[{id:'cohort',name:'가상 기수',course_id:'synthetic-course'}],
    curriculum_weeks:[{id:'w',course_id:'synthetic-course',week_number:1,title:'첫 주'}],curriculum_lessons:lessons
  }}}));
  let notices:Record<string,unknown>[]=[];
  await page.route('**/api/admin/outline-notices**',async route=>{
    if (route.request().method()==='GET') return route.fulfill({json:{notices}});
    const draft=route.request().postDataJSON();
    expect(draft.cohort).toBe('cohort');
    notices=[{...draft,version:draft.version+1}];
    return route.fulfill({json:{id:draft.id}});
  });
  await page.goto('/product-sale-test');
  await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
  await page.getByText('목차 공지·필독글 관리',{exact:true}).click();
  await page.getByRole('button',{name:'공지·필독글 추가'}).click();
  const panel=page.getByRole('group',{name:'새 공지'});
  await panel.getByLabel('종류').selectOption('required');
  await panel.getByLabel('제목').fill('실습 준비물');
  await panel.getByRole('textbox',{name:'본문',exact:true}).fill('실습 전에 읽어 주세요.');
  await panel.getByRole('checkbox').check();
  await panel.getByRole('button',{name:'저장',exact:true}).click();
  await page.getByRole('button',{name:'공개 · 필독 · 실습 준비물',exact:true}).click();
  const edit=page.getByRole('group',{name:'공지 수정'});
  await edit.getByLabel('표시 위치').selectOption('before');
  await edit.getByLabel('기준 수업').selectOption('lesson1');
  await edit.getByRole('checkbox').uncheck();
  await edit.getByRole('button',{name:'저장',exact:true}).click();
  await expect(page.getByRole('button',{name:'비공개 · 필독 · 실습 준비물',exact:true})).toBeVisible();
  expect(notices[0].lesson_id).toBe('lesson1');
  expect(notices[0].placement).toBe('before');
});

test('select and edit a separate regular curriculum, assign its cohort and schedule reference reading', async ({page}) => {
  const course = 'synthetic-course';
  const cohorts = [{id:'fourth',course_id:course,name:'4기'}, {id:'fifth',course_id:course,name:'5기'}, {id:'sixth',course_id:course,name:'6기'}];
  const track = {id:'new-track',title:'신규 정규판'};
  const weeks = ['기존 주차','신규 주차'].map((title,index) => ({
    id:'week-'+index, course_id:course, curriculum_track_id:index ? track.id : null, week_number:1, title, is_published:true,
  }));
  const lessons = weeks.map((week,index) => ({id:'lesson-'+index,week_id:week.id,title:week.title+' 수업',day_number:1,is_published:true}));
  await page.route('**/api/platform?**part=curriculum',r => r.fulfill({json:{data:{cohorts,curriculum_weeks:weeks,curriculum_lessons:lessons,
    edu_cohort_week_visibility:[{cohort_id:'sixth',week_id:'week-1',is_published:true}],edu_cohort_lesson_visibility:[{cohort_id:'sixth',lesson_id:'lesson-1',is_published:true}]}}}));
  await page.route('**/api/admin/curriculum-tracks**',async r => {
    if (r.request().method()==='GET') return r.fulfill({json:{tracks:[track],editions:[]}});
    const body=r.request().postDataJSON();
    expect(body).toMatchObject({action:'assign',cohort:'sixth',track:'new-track',expected:null});
    await r.fulfill({json:{ok:true}});
  });
  await page.route('**/api/admin/curriculum-editions**',async r => {
    if (r.request().method()==='GET') return r.fulfill({json:{editions:[],draft:null}});
    expect(r.request().postDataJSON()).toMatchObject({source:'sixth',audience:['fourth','fifth'],schedule:{fourth:'2027-01-04T01:30:00.000Z',fifth:'2027-02-05T02:00:00.000Z'}});
    await r.fulfill({json:{id:'published'}});
  });
  await page.goto('/product-sale-test');
  await page.getByRole('tab',{name:'커리큘럼',exact:true}).click();
  await page.getByLabel('편집할 커리큘럼').selectOption(track.id);
  await expect(page.getByRole('region',{name:'1주차 신규 주차'})).toBeVisible();
  await expect(page.getByRole('region',{name:'1주차 기존 주차'})).toHaveCount(0);
  await page.getByRole('button',{name:'기수별 수업 연결',exact:true}).click();
  await page.getByLabel('수업을 들을 기수').selectOption('sixth');
  await page.getByRole('button',{name:'선택한 기수에 연결'}).click();
  await expect(page.getByText('선택한 기수에 수업을 연결했습니다.')).toBeVisible();
  await page.getByRole('button',{name:'변경 내용 공유',exact:true}).click();
  await page.getByRole('combobox',{name:'공유할 수업이 있는 기수',exact:true}).selectOption('sixth');
  await page.getByLabel('학생에게 보일 제목').fill('6기 참고판');
  await page.getByRole('button',{name:'수업 편집',exact:true}).click();
  await expect(page.getByLabel('학생에게 보일 제목')).toBeHidden();
  await page.getByRole('button',{name:'변경 내용 공유',exact:true}).click();
  await expect(page.getByLabel('학생에게 보일 제목')).toHaveValue('6기 참고판');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole('checkbox',{name:'4기',exact:true}).check();
  await page.getByRole('checkbox',{name:'5기',exact:true}).check();
  for (const name of ['4기','5기']) await page.getByRole('combobox',{name:name+' 공개 방식',exact:true}).selectOption('scheduled');
  await page.getByLabel('4기 공개 시간',{exact:false}).fill('2027-01-04T10:30');
  await page.getByLabel('변경 안내를 작성할 수업').selectOption('lesson-1');
  await page.getByLabel('무엇이 바뀌었나요?').fill('실습 파일 변경');
  await page.getByLabel('기존 작업 중 그대로 쓸 수 있는 것').fill('작성한 목록');
  await page.getByLabel('바뀐 부분을 적용하는 순서').fill('목록을 새 파일에 붙여 넣으세요.');
  const publish = page.getByRole('button',{name:'공개 일정 저장'});
  await expect(publish).toBeDisabled();
  await page.getByLabel('5기 공개 시간').fill('2027-02-05T11:00');
  await page.getByRole('button',{name:'수업 편집',exact:true}).click();
  await page.getByRole('button',{name:'변경 내용 공유',exact:true}).click();
  await expect(page.getByLabel('4기 공개 시간')).toHaveValue('2027-01-04T10:30');
  await expect(page.getByLabel('5기 공개 시간')).toHaveValue('2027-02-05T11:00');
  await publish.click();
  await expect(page.getByText('기수별 공개 일정을 저장했습니다.')).toBeVisible();
});
