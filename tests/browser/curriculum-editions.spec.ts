import { test, expect } from '@playwright/test';

test('a learner can compare a released edition, follow its instructions and return to their own cohort', async ({
  page,
}) => {
  const writes: string[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') writes.push(request.method());
    const q = new URL(request.url()).searchParams;
    const base = q.get('edition') === 'base';
    const title = base ? '4기 질문 모으기' : '질문 출처 구분하기';
    const result = !q.has('edition')
      ? {
          editions: [
            { id: 'new', title: '질문 실습 개정판', baseline: false, notice_title: '새 실습 안내', notice_body: '첫 문단\n다음 문단' },
            { id: 'base', title: '4기 기본판', baseline: true },
          ],
        }
      : !q.has('lesson')
        ? {
            lessons: [
              { outline_notices:[{id:'start',placement:'before',kind:'notice',title:'시작 전 안내',body:'준비물'}, {id:'n',kind:'required',title:'실습 전 필독',body:'실습 안내 본문'}], lesson_id: 'ot', title: '시작 안내', week_number: 0, day_number: 1, summary: '', keep_work: '', apply_steps: '' },
              {
                outline_notices:[{id:'end',placement:'after',kind:'notice',title:'마무리 안내',body:'마무리'}],
                lesson_id: 'day27',
                title,
                week_number: 6,
                day_number: 27,
                summary: base ? '' : '실제 질문과 예상 질문을 구분합니다.\n\n✔ 실제 질문',
                keep_work: '작성한 질문 목록\n✔ 기존 사례',
                apply_steps: '기존 질문 옆에 출처를 적으세요.\n✔ 출처 확인',
              },
            ],
          }
        : {
            document: null,
            body: base ? '기존 질문을 모읍니다.' : '실제 질문에는 고객이 사용한 표현을 적습니다.',
            revision: null,
            resourceName: null,
          };
    await route.fulfill({ json: result });
  });
  await page.goto('/curriculum-edition-test');
  await expect(page.getByRole('heading', { name: '새 실습 안내' })).toBeVisible();
  await expect(page.getByText('첫 문단', {exact:false})).toHaveCSS('white-space', 'pre-line');
  await expect(page.getByRole('heading', { name: '수업 목록' })).toBeVisible();
  await expect(page.getByText('작성한 질문 목록', {exact:false})).toHaveCount(0);
  const order = await page.locator('.edition-outline').locator('summary, button').allTextContents();
  expect(order.map(text => text.trim())).toEqual([
    expect.stringContaining('시작 전 안내'), expect.stringContaining('시작 안내'), expect.stringContaining('실습 전 필독'),
    expect.stringContaining('질문 출처 구분하기'), expect.stringContaining('마무리 안내'),
  ]);
  await page.getByText('실습 전 필독', {exact:false}).click();
  await expect(page.getByText('실습 안내 본문')).toBeVisible();
  await page.getByRole('button',{name:'수업 목록으로 돌아가기'}).click();
  expect(writes).toEqual([]);
  await page.getByRole('button', {name:'0주차 OT · 시작 안내 열기'}).click();
  await expect(page.getByRole('button', {name:'← 이전 수업'}).first()).toBeDisabled();
  await page.getByRole('navigation', {name:'하단 수업 이동'}).getByRole('button',{name:'다음 수업 →'}).click();
  await expect(page.getByRole('heading',{name:'27일차 · 질문 출처 구분하기'})).toBeFocused();
  await expect(page.getByRole('button', {name:'다음 수업 →'}).first()).toBeDisabled();
  await expect(page.getByText('실제 질문에는 고객이 사용한 표현을 적습니다.')).toBeVisible();
  const guide = page.locator('details.edition-guide');
  const toggle = guide.locator('summary');
  const steps = guide.locator('p').last();
  await expect(toggle).toHaveText('무엇이 바뀌었고, 전에 하던 작업은 어떻게 이어가나요?');
  await expect(steps).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(steps).toBeVisible();
  await expect(steps).toHaveCSS('white-space', 'pre-line');
  for (const line of ['✔ 실제 질문', '✔ 기존 사례', '✔ 출처 확인']) {
    const paragraph = guide.locator('p').filter({hasText:line});
    await expect(paragraph).toHaveCSS('white-space','pre-line');
    expect(await paragraph.textContent()).toContain('\n'+line);
  }
  const bodyStyle = await page.locator('.lesson-text-links').evaluate(el => {
    const style = getComputedStyle(el);
    return { size: style.fontSize, color: style.color };
  });
  await expect(steps).toHaveCSS('font-size', bodyStyle.size);
  await expect(steps).toHaveCSS('color', bodyStyle.color);
  expect((await steps.boundingBox())!.y).toBeGreaterThanOrEqual((await toggle.boundingBox())!.y + (await toggle.boundingBox())!.height);
  await toggle.click();
  await expect(steps).toBeHidden();
  await page.getByRole('button', {name:'← 수업 목록'}).click();
  await page.getByRole('button', {name:'달라진 내용 보기'}).click();
  await expect(page.getByRole('button',{name:/0주차 OT.*열기/})).toHaveCount(0);
  await page.getByRole('button', {name:'27일차 · 질문 출처 구분하기 바뀐 내용 열기'}).click();
  await expect(steps).toBeVisible();
  await page.getByLabel('열람할 판').selectOption('base');
  await expect(page.getByText('실제 질문에는 고객이 사용한 표현을 적습니다.')).toHaveCount(0);
  await page.getByRole('button', { name: '27일차 · 4기 질문 모으기 열기' }).click();
  await expect(page.getByText('기존 질문을 모읍니다.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await expect(page.getByRole('link', { name: '내 학습으로 돌아가기' })).toHaveAttribute('href', '/my');
  expect(writes).toEqual([]);
});

test('the editor selects exact content, recipients and a practical transition guide', async ({ page }) => {
  const posts: Record<string, unknown>[] = [];
  await page.route('**/api/admin/curriculum-editions**', async (route) => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: 'new' } });
    }
    const draft = { id: 'revision', title: '질문 구분', updated: '2026-12-01' };
    return route.fulfill({ json: route.request().url().includes('lesson=') ? { draft } : { editions: [] } });
  });
  await page.goto('/edition-publish-test');
  await page.getByRole('combobox', { name: '공유할 수업이 있는 기수', exact: true }).selectOption('five');
  await page.getByLabel('학생에게 보일 제목').fill('질문 구분 개정판');
  await page.getByText('공지 추가 (선택)', {exact:true}).click();
  await page.getByLabel('공지 제목').fill('새 실습 안내');
  await page.getByLabel('공지 본문').fill('첫 문단\n다음 문단');
  await page.getByRole('checkbox', { name: '가상 4기' }).check();
  await page.getByRole('checkbox', { name: '가상 5기' }).check();
  for (const name of ['가상 4기','가상 5기']) {
    await page.getByRole('combobox',{name:name+' 공개 방식',exact:true}).selectOption('now');
  }
  await page.getByLabel('변경 안내를 작성할 수업').selectOption('lesson');
  await page.getByRole('checkbox', { name: /저장본/ }).check();
  const publish = page.getByRole('button', { name: '선택한 기수에 공유' });
  await expect(publish).toBeDisabled();
  await page.getByLabel('무엇이 바뀌었나요?').fill('질문을 나눕니다.');
  await page.getByLabel('기존 작업 중 그대로 쓸 수 있는 것').fill('기존 질문 목록');
  await page.getByLabel('바뀐 부분을 적용하는 순서').fill('출처를 표시하세요.');
  await publish.click();
  await expect(page.getByRole('status')).toContainText('새 내용을 공유했습니다');
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    source: 'five',
    noticeTitle: '새 실습 안내',
    noticeBody: '첫 문단\n다음 문단',
    baseline: false,
    audience: ['four', 'five'],
    notes: [{ lesson: 'lesson', authorRevision: 'revision' }],
  });
});

test('schedule management opens an existing date in Korean time without publishing again', async ({ page }) => {
  const writes: unknown[] = [];
  const available = '2027-01-04T01:30:00.000Z';
  await page.route('**/api/admin/curriculum-editions**', async route => {
    if (route.request().method() !== 'GET') {
      writes.push([route.request().method(), route.request().postDataJSON()]);
      return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:{editions:[{id:'shared',title:'6기 실습',baseline:false,
      source_cohort_id:'five',edu_curriculum_edition_audiences:[{cohort_id:'four',available_from:available}]}]}});
  });
  await page.goto('/edition-publish-test');
  await page.getByRole('combobox', {name:'할 일', exact:true}).selectOption('schedule');
  await expect(page.getByLabel('학생에게 보일 제목')).toBeHidden();
  await page.getByText('기수 추가·공개 일정 변경', {exact:true}).click();
  await page.getByRole('combobox', {name:'공개할 기수', exact:true}).selectOption('four');
  const time = page.getByLabel('공개 시간', {exact:false});
  await expect(time).toHaveValue('2027-01-04T10:30');
  await time.fill('2027-01-05T10:30');
  await page.getByRole('button',{name:'공개 예약 저장'}).click();
  await expect(page.getByRole('status')).toContainText('공개 일정을 저장했습니다');
  expect(writes).toEqual([['PATCH',{edition:'shared',cohort:'four',assigned:true,expected:available,opens:'2027-01-05T01:30:00.000Z'}]]);
});

test('all 31 released lessons open in order and the outline restores focus', async ({ page }) => {
  const lessons = Array.from({ length: 31 }, (_, index) => ({
    lesson_id: 'id-' + index,
    title: '수업 ' + index,
    week_number: Math.ceil(index / 5),
    day_number: index || 1,
    summary: '', keep_work: '', apply_steps: '',
  }));
  await page.route('**/api/platform/curriculum-editions?**', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const lesson = query.get('lesson');
    if (lesson) return route.fulfill({ json: { body: '읽는 본문 ' + lesson, document: null } });
    if (query.has('edition')) return route.fulfill({ json: { lessons } });
    return route.fulfill({ json: { editions: [{ id: 'ref', title: '참고판', baseline: false }] } });
  });
  await page.goto('/curriculum-edition-test');
  const outline = page.getByRole('list');
  await expect(outline.getByRole('button')).toHaveCount(31);
  await outline.getByRole('button').first().click();
  for (const [index, lesson] of lessons.entries()) {
    await expect(page.getByText('읽는 본문 ' + lesson.lesson_id, {exact:true})).toBeVisible();
    const next = page.getByRole('navigation', {name: index % 2 ? '상단 수업 이동' : '하단 수업 이동'})
      .getByRole('button', {name:'다음 수업 →'});
    if (index === lessons.length - 1) await expect(next).toBeDisabled();
    else await next.click();
  }
  await page.getByRole('navigation', {name:'하단 수업 이동'}).getByRole('button', {name:'← 이전 수업'}).click();
  await expect(page.getByText('읽는 본문 id-29', {exact:true})).toBeVisible();
  await page.getByRole('button',{name:'← 수업 목록'}).click();
  await expect(outline.getByRole('button', {name:'29일차 · 수업 29 열기'})).toBeFocused();
});

test('edition questions keep the open edition and lesson on retries and return to reading', async ({page}) => {
  const posts: Record<string,unknown>[] = [];
  await page.route('**/api/platform/curriculum-editions**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'POST') {
      posts.push(req.postDataJSON());
      return route.fulfill(posts.length === 1 ? {status:503,json:{error:'등록 결과를 다시 확인해 주세요.'}} : {json:{question:{id:'saved'}}});
    }
    const result = url.searchParams.has('lesson') ? {body:'수업 본문',document:null}
      : url.searchParams.has('edition') ? {lessons:[{lesson_id:'test-lesson',week_number:0,day_number:1,title:'시작하기'}]}
      : {editions:[{id:'new-edition',title:'새 실습판',baseline:false}]};
    return route.fulfill({json:result});
  });
  await page.goto('/curriculum-edition-test');
  await page.getByRole('heading',{name:'수업 목록'}).waitFor();
  const trigger = page.getByRole('button',{name:'질문하기',exact:true});
  await expect(trigger).toHaveCount(0);
  await page.getByRole('button',{name:'0주차 OT · 시작하기 열기'}).click();
  await expect(trigger).toBeInViewport();
  await trigger.click();
  const dialog = page.getByRole('dialog',{name:'이 수업에 질문하기'});
  await expect(dialog.getByText('새 실습판 · 0주차 OT · 시작하기')).toBeVisible();
  await dialog.getByLabel('질문 내용').fill('시작할 때 어떤 자료를 보나요?');
  await dialog.getByRole('button',{name:'질문 등록'}).click();
  await dialog.getByRole('button',{name:'등록 결과 다시 확인'}).click();
  await expect(dialog.getByRole('status')).toContainText('질문을 등록했어요');
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(posts[1]);
  expect(posts[0]).toMatchObject({editionId:'new-edition',lessonId:'test-lesson',content:'시작할 때 어떤 자료를 보나요?'});
  await dialog.getByRole('button',{name:'수업 계속 보기'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('수업 본문')).toBeVisible();
});
