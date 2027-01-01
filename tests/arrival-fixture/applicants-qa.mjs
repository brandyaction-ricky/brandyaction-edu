import {chromium, webkit, expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';

const base = new URL('/experience/moonshot', process.env.ARRIVAL_QA_URL ?? 'http://127.0.0.1:4619');
const output = process.env.ARRIVAL_QA_SCREENSHOTS;
if (output) await mkdir(output, {recursive:true});

async function inspect(browserType, width, height) {
  const mobile = width <= 430;
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({
      viewport:{width,height}, isMobile:mobile, hasTouch:mobile, timezoneId:'Asia/Seoul',
      ...(browserType === chromium ? {permissions:['clipboard-read','clipboard-write']} : {}),
    });
    const errors = [], posts = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(6500);
    let status = 200;
    // Isolate the preview from actual registrations, even on a deployed QA link.
    await page.route('**/api/campus/arrival/live-reminder', async route => {
      const req = route.request();
      posts.push({url:req.url(), origin:req.headers().origin, body:req.postDataJSON()});
      await route.fulfill({status, json:status === 200 ? {registered:true} : {error:'test'}});
    });
    const snap = async name => {
      if (output && [390,1280].includes(width)) {
        await page.waitForTimeout(500);
        await page.screenshot({path:output+'/'+width+'-'+name+'.png'});
      }
    };
    await page.clock.setFixedTime(new Date(Math.min(Date.now(), Date.parse('2027-01-08T12:00:00+09:00'))));
    const res = await page.goto(base.href+'?utm_source=kakao', {waitUntil:'domcontentloaded'});
    expect(res.status()).toBe(200);
    await expect(page.locator('#rmForm')).toHaveAttribute('data-endpoint','/api/campus/arrival/live-reminder');
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return {font:[...document.fonts].filter(f=>f.status==='loaded')[0]?.family, photos:[...document.images].filter(i=>i.naturalWidth).length};
    });
    await expect(page.locator('a.yt-c')).toHaveCount(4);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const video = page.locator('#sheet-v1');
    const youtube = 'https://www.youtube.com/watch?v=WxcgM0hsF24';
    const checkIntro = async () => {
      await expect(video).toBeVisible();
      await expect(page.locator('#vdImg')).toHaveJSProperty('complete', true);
      expect(await page.locator('#vdImg').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
      expect(await video.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
      expect(new URL(page.url()).hash).toBe('');
    };
    await checkIntro();
    await snap('video');
    if (width===390 || width===1280) {
      // Exercise both links in a real new tab without visiting YouTube in automated QA.
      await page.context().route('https://www.youtube.com/**', r=>r.fulfill({contentType:'text/html', body:'<title>video</title>'}));
      for (const selector of ['#vdA', '#vdBtn']) {
        const link = page.locator(selector);
        await expect(link).toHaveAttribute('href',youtube);
        const [tab] = await Promise.all([page.waitForEvent('popup'), mobile ? link.tap() : link.click()]);
        await tab.waitForURL(youtube);
        expect(await tab.evaluate(()=>window.opener===null)).toBe(true);
        await tab.close();
      }
    }
    const skip = video.getByRole('button',{name:'무료 자료 먼저 보기'});
    if (mobile) await skip.tap(); else await skip.click();
    await expect(video).toBeHidden();
    expect(page.url()).toBe(base.href+'?utm_source=kakao');
    await snap('intro');
    for (let i=1; i<=3; i++) {
      const sheet = page.locator('#sheet-m'+i);
      await page.locator('[data-open="m'+i+'"]').click();
      await expect(sheet).toBeVisible();
      await snap('item'+i);
      const value = '테스트 상품 '+i;
      await sheet.locator('textarea:not([readonly])').first().fill(value);
      await sheet.locator('[data-copy]').click();
      await expect(sheet.locator('#cpM'+i)).toBeVisible();
      expect(await sheet.locator('#pv'+i).inputValue()).toContain(value);
      if(browserType === chromium) expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain(value);
      await expect(sheet.locator('[data-copy]')).toHaveText('다시 복사하기');
      expect(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
      await sheet.locator('button[data-close]').first().click();
      await expect(sheet).toBeHidden();
    }
    for (const item of ['s1','s2']) {
      await page.locator('[data-item="'+item+'"]').click();
      await page.fill('#pwCode','000000');
      await page.click('#pwBtn');
      await expect(page.locator('#pwErr')).toContainText('라이브가 시작되면');
      await page.click('#sheet-pw button[data-close]');
      await expect(page.locator('#sheet-pw')).toBeHidden();
    }
    await page.locator('#remind').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await snap('reminder');
    await page.click('#rmBtn');
    await expect(page.locator('#rmErr')).toContainText('휴대폰 번호');
    await page.fill('#rmPhone','010-0000-0042');
    await page.click('#rmBtn');
    await expect(page.locator('#rmErr')).toContainText('체크');
    expect(posts).toHaveLength(0);
    await page.check('#rmConsent');
    for (const [result, message] of [[503,'다시 시도'],[400,'휴대폰 번호'],[200,'신청했습니다']]) {
      status = result;
      await page.click('#rmBtn');
      await expect(page.locator(status===200?'#rmOk':'#rmErr')).toContainText(message);
      if (status!==200) await expect(page.locator('#rmOk')).toBeHidden();
    }
    expect(posts).toHaveLength(3);
    for(const post of posts) {
      expect(post).toEqual({url:base.origin+'/api/campus/arrival/live-reminder',origin:base.origin,body:{phone:'010-0000-0042',consent:true,consentVersion:3}});
    }
    await expect(page.locator('#rmMock')).toBeHidden();
    const gcal = new URL(await page.locator('#gcal').getAttribute('href'));
    expect(gcal.searchParams.get('dates')).toBe('20270119T120000Z/20270119T140000Z');
    const calendar = await page.request.get(new URL(await page.locator('#icsBtn').getAttribute('href'),base).href);
    expect(calendar.headers()['content-type']).toContain('text/calendar');
    expect(await calendar.text()).toContain('DTSTART:20270119T120000Z\r\nDTEND:20270119T140000Z');
    if (width===390 || width===1280) {
      for(const [result,message] of [[409,'새로고침'],[410,'마감']]){
        status=result;
        await page.goto(base.href+'?test='+result+'#remind',{waitUntil:'domcontentloaded'});
        await expect(video).toBeHidden();
        await page.fill('#rmPhone','01000000042');
        await page.check('#rmConsent');
        await page.click('#rmBtn');
        await expect(page.locator('#rmErr')).toContainText(message);
      }
      for(const [suffix,id] of [['?d=1','m1'],['?d=2','m2'],['?d=3','m3'],['#m1','m1'],['#m2','m2'],['#m3','m3'],['#pw','pw']]){
        // Use a new document for each deep link, including fragment-only links.
        await page.goto('about:blank');
        await page.goto(base.href+suffix,{waitUntil:'domcontentloaded'});
        await expect(video).toBeHidden();
        await expect(page.locator('#sheet-'+id)).toBeVisible();
      }
      await page.goto(base.href+'#remind',{waitUntil:'domcontentloaded'});
      await expect(video).toBeHidden();
      await expect(page.locator('#rmPhone')).toBeVisible();
      await page.clock.setFixedTime(new Date('2027-01-19T20:59:59+09:00'));
      for (const method of ['x','backdrop','escape']) {
        await page.goto('about:blank');
        await page.goto(base.href,{waitUntil:'domcontentloaded'});
        await checkIntro();
        if(method==='escape') await page.keyboard.press('Escape');
        if(method==='x') await video.getByRole('button',{name:'닫기'}).click();
        if(method==='backdrop') {
          if(mobile) await page.touchscreen.tap(4,4); else await page.mouse.click(4,4);
        }
        await expect(video).toBeHidden();
        expect(page.url()).toBe(base.href);
      }
      const before = new Date('2027-01-19T20:59:59+09:00');
      const start = new Date('2027-01-19T21:00:00+09:00');
      await page.reload({waitUntil:'domcontentloaded'});
      await checkIntro();
      await page.clock.setFixedTime(start);
      await expect(video).toBeHidden();
      await expect(page.locator('#liveState')).toBeVisible();
      await page.reload({waitUntil:'domcontentloaded'});
      await expect(page.locator('#rmBtn')).toBeHidden();
      await expect(video).toBeHidden();
      await page.goto(base.href+'?test=late#v1',{waitUntil:'domcontentloaded'});
      await expect(video).toBeHidden();
      await page.clock.setFixedTime(before);
      await page.goto(base.href+'?d=1',{waitUntil:'domcontentloaded'});
      await expect(page.locator('#sheet-m1')).toBeVisible();
      await page.clock.setFixedTime(start);
      await expect(page.locator('html')).toHaveClass(/live-on/);
      await expect(page.locator('#sheet-m1')).toBeVisible();
      await page.goto(base.href+'#pw',{waitUntil:'domcontentloaded'});
      await page.fill('#pwCode',await page.locator('#pwForm').getAttribute('data-code'));
      await page.click('#pwBtn');
      await expect(page.locator('#pwErr')).toContainText('비밀번호가 맞습니다');
    }
    expect(errors).toEqual([]);
    console.log('PASS',browserType.name(),width,loaded);
  } finally {
    await browser.close();
  }
}

for(const [engine,width,height] of [[chromium,1280,900],[webkit,390,844],[chromium,320,700],[chromium,360,800],[chromium,430,932],[webkit,768,1024]]) {
  await inspect(engine,width,height);
}
