import { test, expect, type Page } from '@playwright/test';
// CEO 2026-10-15: EDU reports get MYIN's scroll emphasis in the open reader only. Synthetic redesign-shaped HTML:
// the motion attaches only when the issued report carries the redesign style, and never inside the frame's own scripts.
const submitted={state:'submitted',revision:8,answers:[],submittedAt:'2026-10-01T00:00:00Z',needsReview:false,survey:{code:'needs6_n30',version:'synthetic',title:'합성 N6 검사',coreQuestionCount:0,questions:[]}};
const steps='<div class="v-flow"><div class="v-step"><span class="v-step-no">01</span><strong>조건 적기</strong></div><div class="v-step"><span class="v-step-no">02</span><strong>확인 나누기</strong></div><div class="v-step"><span class="v-step-no">03</span><strong>작게 시험하기</strong></div></div>';
const html=`<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style data-visual-redesign="v1">.v-flow{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.v-step{border:1px solid #ddd;padding:12px}</style></head><body><h1>합성 정밀 보고서</h1><div style="height:1500px"></div><section id="s3">${steps}</section><div style="height:1500px"></div><script>window.reportExecuted=true</script></body></html>`;
async function open(page:Page){
  await page.route('**/api/platform/diagnosis/session',r=>r.fulfill({json:submitted}));
  await page.context().addCookies([{name:'diagnosis_download_fixture',value:'original',url:`http://127.0.0.1:${process.env.FIXTURE_PORT || 4173}`}]);
  await page.context().route('**/api/platform/diagnosis/report*',r=>new URL(r.request().url()).searchParams.has('html')
    ?r.fulfill({contentType:'text/html; charset=utf-8',body:html}):r.fulfill({json:{state:'ready',updatedAt:'2026-10-01T00:00:00.000Z',canRetry:false,downloadAvailable:true}}));
  await page.goto('/diagnosis-test?reports');
  await page.getByRole('button',{name:'보고서 열기',exact:true}).click();
  const frame=page.frameLocator('iframe[title="나의 N6 정밀 보고서"]');
  await expect(frame.getByRole('heading',{name:'합성 정밀 보고서'})).toBeVisible();
  return frame;
}

test('scroll emphasis starts once a diagram scrolls in, the text stays and no script runs in the report',async({page})=>{
  const frame=await open(page),flow=frame.locator('.v-flow');
  await expect(flow).toHaveAttribute('data-myin-motion-state','ready');
  await expect(frame.locator('#myin-precision-motion')).toHaveCount(1);
  await flow.evaluate(el=>el.ownerDocument.defaultView!.scrollTo(0,el.getBoundingClientRect().top+el.ownerDocument.defaultView!.scrollY-100));
  await expect(frame.locator('.v-step[data-myin-motion-play="playing"]').first()).toBeAttached();
  await expect(frame.locator('.v-step')).toHaveText(['01조건 적기','02확인 나누기','03작게 시험하기']);
  expect(await frame.locator('body').evaluate(()=>Object.hasOwn(window,'reportExecuted'))).toBe(false);
  await page.getByRole('button',{name:'보고서 닫기'}).click();
  await expect(page.getByRole('region',{name:'나의 정밀 보고서',exact:true})).toHaveCount(0);
});

test('reduced motion keeps the report static',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const frame=await open(page);
  await expect(frame.locator('#myin-precision-motion')).toHaveCount(0);
  await expect(frame.locator('[data-myin-motion]')).toHaveCount(0);
});

test('the reader remembers the chapter being read and offers to continue there next time',async({page})=>{
  const withId=html.replace('<head>','<head><meta name="report-id" content="00000000-0000-4000-8000-000000000003">').replace('<section id="s3">','<section id="s3"><span class="sec-no">03</span><h2>핵심 욕구 해설</h2>');
  await page.route('**/api/platform/diagnosis/session',r=>r.fulfill({json:submitted}));
  await page.context().addCookies([{name:'diagnosis_download_fixture',value:'original',url:`http://127.0.0.1:${process.env.FIXTURE_PORT || 4173}`}]);
  await page.context().route('**/api/platform/diagnosis/report*',r=>new URL(r.request().url()).searchParams.has('html')
    ?r.fulfill({contentType:'text/html; charset=utf-8',body:withId}):r.fulfill({json:{state:'ready',updatedAt:'2026-10-01T00:00:00.000Z',canRetry:false,downloadAvailable:true}}));
  await page.goto('/diagnosis-test?reports');
  await page.getByRole('button',{name:'보고서 열기',exact:true}).click();
  let frame=page.frameLocator('iframe[title="나의 N6 정밀 보고서"]');
  await frame.locator('#s3 h2').evaluate(el=>el.ownerDocument.defaultView!.scrollTo(0,el.getBoundingClientRect().top+el.ownerDocument.defaultView!.scrollY-40));
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('myin_reader_last:00000000-0000-4000-8000-000000000003'))).toBe('s3');
  await page.getByRole('button',{name:'보고서 닫기'}).click();
  await page.getByRole('button',{name:'보고서 열기',exact:true}).click();
  frame=page.frameLocator('iframe[title="나의 N6 정밀 보고서"]');
  await expect(frame.locator('#myin-resume')).toContainText('지난번 읽던 곳 · 03 핵심 욕구 해설');
  await expect(frame.locator('#myin-resume a')).toHaveAttribute('href','about:srcdoc#s3');
});

test('N6 5.0 shares the reading position across both views and keeps the appendix outside the seven chapters', async ({page}) => {
  const reportId = '00000000-0000-4000-8000-000000000050';
  const key = 'myin_reader_last:' + reportId;
  const chapters = ['c1','c2','c3','c4','c5','c6','c7','s0'];
  const documentFor = (readable: boolean) =>
    `<!doctype html><html lang="ko"><head><meta name="report-id" content="${reportId}"></head><body>` +
    chapters.map((id,i) => {
      const no = id === 's0' ? '부록' : '0' + (i+1);
      const heading = id === 's0' ? '해석 안내' : '내용 ' + (i+1);
      return `<section class="${readable ? 'rv-sec' : 'section'}" id="${id}" style="min-height:140vh">` +
        (readable ? `<h2 class="rv-ch"><span>${no}장</span>${heading}</h2>` : `<span class="sec-no">${no}</span><h2>${heading}</h2>`) + '</section>';
    }).join('') + '</body></html>';
  await page.route('**/api/platform/diagnosis/session', r => r.fulfill({json:submitted}));
  await page.context().addCookies([{name:'diagnosis_download_fixture',value:'original',url:`http://127.0.0.1:${process.env.FIXTURE_PORT || 4173}`}]);
  await page.context().route('**/api/platform/diagnosis/report*', r => {
    const params = new URL(r.request().url()).searchParams;
    return params.has('html') || params.has('readable')
      ? r.fulfill({contentType:'text/html; charset=utf-8',body:documentFor(params.has('readable'))})
      : r.fulfill({json:{state:'ready',updatedAt:'2026-10-01T00:00:00.000Z',canRetry:false,downloadAvailable:true}});
  });
  await page.goto('/diagnosis-test?reports');
  await page.evaluate(k => localStorage.setItem(k,'c1'),key);
  await page.getByRole('button',{name:'보고서 열기',exact:true}).click();
  const reader = page.frameLocator('iframe[title="나의 N6 정밀 보고서"]');
  const stored = () => page.evaluate(k => localStorage.getItem(k),key);
  await expect(reader.locator('.myin-next a')).toHaveCount(7);
  await expect(reader.locator('#myin-resume')).toHaveCount(0);
  await reader.locator('#c4 h2').evaluate(el => el.scrollIntoView());
  await expect.poll(stored).toBe('c4');
  await page.getByRole('button',{name:'보고서 닫기'}).click();
  await page.getByRole('button',{name:'읽기 쉬운 버전으로 보기'}).click();
  await expect(reader.locator('#myin-resume')).toContainText('지난번 읽던 곳 · 04 내용 4');
  await expect(reader.locator('#myin-progress')).toHaveText('1 / 7장');
  expect(await stored()).toBe('c4');
  await page.getByRole('button',{name:'보고서 닫기'}).click();
  await page.getByRole('button',{name:'읽기 쉬운 버전으로 보기'}).click();
  await reader.locator('#myin-resume a').click();
  await expect(reader.locator('#c4 h2')).toBeInViewport();
  await reader.locator('#c4 .myin-next a').click();
  await expect(reader.locator('#c5 h2')).toBeInViewport();
  await expect(reader.locator('#myin-progress')).toHaveText('5 / 7장');
  await expect.poll(stored).toBe('c5');
  await reader.locator('#c7 .myin-next a').click();
  await expect(reader.locator('#s0 h2')).toBeInViewport();
  await expect(reader.locator('#myin-progress')).toHaveText('부록');
  await expect(reader.locator('#s0 .myin-next')).toHaveCount(0);
  await page.getByRole('button',{name:'보고서 닫기'}).click();
  await page.getByRole('button',{name:'보고서 열기',exact:true}).click();
  await expect(reader.locator('#myin-resume a')).toHaveAttribute('href','about:srcdoc#s0');
});
