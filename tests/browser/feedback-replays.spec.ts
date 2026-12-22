import { expect, test, type Page } from '@playwright/test';

const samples = Array.from({length: 12}, (_,index) => ({
  id: 'replay-' + index, revision: 'version-' + index, published: true,
  title: ['랜딩페이지 첫 화면 피드백','광고 소재 5개 함께 보기','퍼널 숫자 읽는 법','상세페이지 신청 버튼 위치 점검','첫 3초 문구 고치기'][index] || '녹화본 ' + (index+1),
  topic: ['제목 문구와 신청 버튼','첫 3초와 후킹 문구','문의에서 결제까지','신청 버튼과 가격 안내','광고 첫 장면'][index] || '',
  live_date: index < 3 ? '2026-12-' + [20,13,6][index].toString().padStart(2,'0') : '2026-11-' + (32-index),
  minutes: index ? 90 : 102,
  video_url: index === 1 ? 'https://vimeo.com/123456789/0abf51236e' : index === 3 ? 'https://us02web.zoom.us/rec/share/fixtureDemo?pwd=demo' : 'https://youtu.be/M7lc1UVf-VE',
}));

async function fixture(page: Page) {
  await page.route('https://www.youtube-nocookie.com/**', r => r.fulfill({contentType:'text/html', body:'<meta charset="utf-8"><body style="margin:0;height:100vh;background:#14171d;color:white;display:grid;place-content:center;font:40px sans-serif;text-align:center"><div>&#9654;</div><small style="font-size:14px;margin-top:15px">재생 화면 예시</small></body>'}));
  await page.route('https://player.vimeo.com/**', r => r.fulfill({contentType:'text/html', body:'Vimeo'}));
  let items = samples.map(r => ({ ...r }));
  items[9].title = 'A'.repeat(120);
  items[9].topic = 'B'.repeat(200);
  const saves: string[] = [];
  await page.route('**/api/live-feedback/replays*', async r => {
    if (r.request().method() === 'POST') {
      const data = r.request().postDataJSON();
      saves.push(data.action);
      if(data.action === 'create') items = [{ ...data, id:'new', revision:'new' }, ...items];
      else if(data.action === 'delete') items = items.filter(row => row.id !== data.id);
      else items = items.map(row => row.id !== data.id ? row : data.action === 'hide' ? { ...row, published:false } : { ...row, ...data });
      return r.fulfill({json:{ id:data.id || 'new' }});
    }
    const mode = new URL(r.request().url()).searchParams.get('mode');
    const rows = mode === 'manage' ? items : items.filter(row => row.published);
    return r.fulfill({json:{items:mode === 'latest' ? rows.slice(0,1) : rows}});
  });
  return { saves, clear: () => { items = []; } };
}
async function capture(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.REPLAY_QA) await page.screenshot({ fullPage: label === 'admin' && page.viewportSize()!.width < 840, path: process.env.REPLAY_QA + '/' + label + '-' + page.viewportSize()?.width + '.png' });
}

test('member card appears between feedback and diagnosis, hides with menu when empty', async ({ page }) => {
  const data = await fixture(page);
  await page.goto('/live-feedback-test?member=expired');
  const card = page.getByRole('region',{name:'피드백 라이브 다시보기'});
  await expect(card).toContainText('랜딩페이지 첫 화면 피드백');
  await expect(card).toContainText('1시간 42분');
  await expect(card.getByRole('link')).toHaveAttribute('href','/live-feedback/replays');
  await expect(page.locator('a[href="/live-feedback/replays"]')).toHaveCount(2);
  await card.scrollIntoViewIfNeeded();
  await capture(page, 'card');
  data.clear();
  await page.reload();
  await expect(page.getByRole('heading',{name:'수강생 피드백 라이브'})).toBeVisible();
  await expect(page.locator('a[href="/live-feedback/replays"]')).toHaveCount(0);
});

test('library plays inline, groups by month, searches all titles and topics, links Zoom externally',async ({page})=>{
  await fixture(page);
  await page.goto('/live-feedback-test?replays');
  const frame = page.locator('iframe');
  await expect(frame).toHaveAttribute('src',/youtube-nocookie.*autoplay=1/);
  await expect(page.getByText('2026년 12월')).toBeVisible();
  await expect(page.getByText('2026년 11월')).toBeVisible();
  await expect(page.getByText('녹화본 11')).toHaveCount(0);
  await expect(page.frameLocator('iframe').getByText('재생 화면 예시')).toBeVisible();
  await capture(page, 'student');
  await page.getByText('더 보기').click();
  await expect(page.getByText('녹화본 12')).toBeVisible();
  await page.getByRole('button',{name:/광고 소재 5개/}).click();
  await expect(frame).toHaveAttribute('src',/player.vimeo.com.*h=0abf51236e&autoplay=1/);
  await expect(page.getByRole('link',{name:/줌에서 보기/})).toHaveAttribute('target','_blank');
  const search = page.getByRole('searchbox');
  await search.fill('결제까지');
  await expect(page.getByRole('button',{name:/퍼널 숫자/})).toBeVisible();
  await search.fill('녹화본 12');
  await expect(page.getByText('녹화본 12')).toBeVisible();
  await search.fill('없는주제');
  await expect(page.getByText('검색 결과가 없습니다')).toBeVisible();
  await expect(frame).toHaveAttribute('title','광고 소재 5개 함께 보기');
});

test('manager registers, confirms privacy for publication, edits, hides and confirms removal',async ({page})=>{
  const data = await fixture(page);
  if (page.viewportSize()!.width >= 1200) await page.setViewportSize({ width: 1280, height: 1180 });
  await page.goto('/live-feedback-test?admin=1');
  await page.getByRole('tab',{name:'녹화본'}).click();
  await expect(page.getByText('전체 12개 · 공개 12개')).toBeVisible();
  await capture(page, 'list');
  await page.getByRole('button',{name:'녹화본 등록'}).click();
  const form = page.getByRole('form');
  await form.getByLabel(/라이브 날짜/).fill('2026-12-27');
  await form.getByLabel(/제목/).fill('고객의 시선을 잡는 첫 문장');
  await form.getByLabel(/주제/).fill('첫 화면 카피와 전환율');
  await form.getByLabel(/영상 링크/).fill('https://other.test/video');
  await form.getByText('저장하기').click();
  await expect(form.getByRole('alert')).toContainText('유튜브');
  await form.getByLabel(/영상 링크/).fill('https://youtu.be/M7lc1UVf-VE');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await form.getByRole('spinbutton',{name:'시간'}).fill('1');
  await form.getByRole('spinbutton',{name:'분'}).fill('42');
  await form.getByText('수강생에게 공개').click();
  await form.getByText('저장하기').click();
  expect(data.saves).toEqual([]);
  await form.getByRole('checkbox').check();
  await expect(form.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0,0));
  await capture(page, 'admin');
  await form.getByText('저장하기').click();
  const row=page.getByRole('article').filter({hasText:'고객의 시선'});
  await expect(row).toContainText('1시간 42분');
  await row.getByText('수정').click();
  await expect(form.getByRole('checkbox')).not.toBeChecked();
  await form.getByLabel(/영상 링크/).fill('https://vimeo.com/123456789');
  await form.getByRole('checkbox').check();
  await form.getByText('저장하기').click();
  await expect(row).toContainText('Vimeo');
  await row.getByText('비공개로').click();
  await expect(row.getByText('비공개',{exact:true})).toBeVisible();
  page.once('dialog',d=>d.dismiss());
  await row.getByText('삭제').click();
  expect(data.saves).toEqual(['create','update','hide']);
  page.once('dialog',d=>d.accept());
  await row.getByText('삭제').click();
  await expect(row).toHaveCount(0);
  expect(data.saves).toEqual(['create','update','hide','delete']);
});
