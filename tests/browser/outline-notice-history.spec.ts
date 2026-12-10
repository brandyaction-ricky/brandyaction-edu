import {test,expect} from '@playwright/test';

test('공개 글을 고쳐 기기에서 복구하고 저장 메모와 과거 본문을 확인한 뒤 학생에게 반영한다',async({page})=>{
  const initial={id:'notice',title:'기존 필독글',kind:'required',body:'기존 본문',week_id:'w',lesson_id:null,
    placement:'before',independent:true,published:true,version:1};
  let editable={...initial}, student={...initial}, denyNetwork=false;
  const history=[{revision:'initial',createdAt:'2026-12-10T01:00:00Z',createdBy:'operator',editor:'검수 직원',
    source:'baseline',title:initial.title,note:'기존 공개 글',baseline:true,published:false}];
  const actions:string[]=[];
  await page.route('**/api/platform?**',r=>r.fulfill({json:{data:{
    curriculum_weeks:[{id:'w',course_id:'course-one',week_number:1,title:'학습 안내'}],
    curriculum_lessons:[],cohorts:[{id:'c',course_id:'course-one',name:'가상 기수'}],
  }}}));
  await page.route('**/api/admin/outline-notices**',r=>{
    const query=new URL(r.request().url()).searchParams;
    if(r.request().method()==='POST'){
      if(denyNetwork)return r.abort();
      const d=r.request().postDataJSON();
      expect(d.version).toBe(editable.version);
      editable={...editable,kind:d.kind,body:d.body,title:d.title,version:editable.version+1};
      if(d.action==='publish')student={...editable};
      actions.push(d.action);
      history.unshift({...history[0],revision:String(editable.version),source:d.action,title:d.title,note:d.note,
        baseline:false,published:d.action==='publish'});
      return r.fulfill({json:{id:editable.id,version:editable.version,published:true}});
    }
    if(query.has('version'))return r.fulfill({json:initial});
    if(query.has('notice'))return r.fulfill({json:{rows:history.filter(h=>query.get('mode')==='all'||h.source!=='autosave'),next:null}});
    return r.fulfill({json:{notices:[editable]}});
  });
  await page.goto('/curriculum-editor-test');
  await page.getByRole('button',{name:'AI 문샷 챌린지 커리큘럼 열기'}).click();
  const week=page.getByRole('region',{name:'1주차 학습 안내',exact:true});
  await week.locator('summary').first().click();
  const open=()=>week.getByRole('button',{name:/필독글 · 공개/}).click();
  const dialog=page.getByRole('dialog',{name:'목차 글 작성'});
  await open();
  denyNetwork=true;
  await dialog.getByLabel('제목').fill('오프라인 수정');
  await expect(dialog.getByRole('status')).toBeVisible();
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
  await open();
  await expect(dialog.getByLabel('제목')).toHaveValue('오프라인 수정');
  denyNetwork=false;
  await expect.poll(()=>actions).toContain('autosave');
  expect(student.title).toBe(initial.title);
  await dialog.getByText('저장 메모 남기기 (선택)',{exact:true}).click();
  await dialog.getByLabel('이번 수정 메모').fill('용어 확인');
  await dialog.getByRole('button',{name:'지금 저장'}).click();
  await expect.poll(()=>actions).toContain('manual');
  await dialog.getByText('저장 기록 · 이전 편집본 복구',{exact:true}).click();
  await expect(dialog.getByText('용어 확인',{exact:true})).toBeVisible();
  await dialog.getByLabel('기록 종류').selectOption('all');
  await dialog.getByRole('button',{name:'기록 찾기'}).click();
  await expect(dialog.getByText('자동저장',{exact:true})).toBeVisible();
  await dialog.locator('.lesson-author-history').filter({hasText:'기존 공개 글'}).getByRole('button',{name:'이 내용 불러오기'}).click();
  await expect(dialog.getByLabel('제목')).toHaveValue(initial.title);
  await expect(dialog.getByRole('textbox',{name:'본문',exact:true})).toContainText(initial.body);
  await dialog.getByLabel('제목').fill('확정 안내');
  expect(student.title).toBe(initial.title);
  await dialog.getByRole('button',{name:'학생 화면에 반영'}).click();
  await expect(dialog).toHaveCount(0);
  expect(student.title).toBe('확정 안내');

  const create=week.getByRole('button',{name:'＋ 필독글·주말 부록 쓰기'});
  await create.click();
  await dialog.getByRole('radio',{name:'주말 부록'}).check();
  await dialog.getByLabel('제목').fill('작성 중인 주말 읽을거리');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
  await create.click();
  await expect(dialog.getByRole('radio',{name:'주말 부록'})).toBeChecked();
  await expect(dialog.getByLabel('제목')).toHaveValue('작성 중인 주말 읽을거리');
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();
});
