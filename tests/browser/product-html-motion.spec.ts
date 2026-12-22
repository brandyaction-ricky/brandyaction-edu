import { test, expect, type Page } from '@playwright/test';
// Uploaded product pages keep script-src 'none' and the sandbox. The parent page only adds the classes the page's own
// CSS already understands, and only when the page carries the whole agreed set. Synthetic HTML shaped like that set.
const css = `body{margin:0;font:16px sans-serif}section{padding:40px 20px}.gap{height:1500px}
.rv{opacity:0;transform:translateY(20px);transition:opacity .3s ease,transform .3s ease}.rv.in{opacity:1;transform:none}
.seq .sq{opacity:0;transition:opacity .2s ease;transition-delay:calc(var(--i,0)*.15s)}.seq.play .sq{opacity:1}
.bar{height:10px;background:#ddd}.bar u{display:block;height:10px;width:100%;background:#03a2e9}
.js [data-play] .bar u{width:0}.js [data-play].play .bar u{animation:fill .4s ease .1s forwards}@keyframes fill{to{width:100%}}
.xp b{opacity:1;transition:opacity .2s}.faq{display:grid;grid-template-rows:0fr}.faq div{overflow:hidden}
html:not(.js) .rv,html:not(.js) .seq .sq{opacity:1!important;transform:none!important;animation:none!important}`;
const contract = `<!doctype html><html lang="ko"><head><script>document.documentElement.classList.add('js');window.detailExecuted=true</script><style>${css}</style>
<noscript><style>.rv{opacity:1!important;transform:none!important}.seq .sq{opacity:1!important}.faq{grid-template-rows:1fr!important}</style></noscript></head><body>
<section><h1 class="rv">합성 첫 화면</h1><p class="rv" data-play>처음부터 보이는 안내<span class="bar"><u></u></span></p></section><div class="gap"></div>
<section><h2 class="rv" id="reveal">아래 제목</h2><ol class="seq"><li class="sq" style="--i:0">첫째</li><li class="sq" style="--i:1">둘째</li><li class="sq" style="--i:2">셋째</li></ol>
<div class="rv" data-play id="bars">채우기<div class="bar"><u></u></div></div><p>매출 <b id="count" data-cnt="1200" data-suf="만 원">1,200만 원</b></p><p><b id="odd" data-cnt="99" data-suf="명">약 100명</b></p>
<form class="xp"><b>직접 눌러 보기</b></form><div class="faq"><div id="answer">펼쳐 둔 답변</div></div></section><div class="gap"></div>
<section><p class="rv" id="last">마지막 문단</p><a href="#pp">신청하기</a></section></body></html>`;
// The paid class page uses .rv and data-play with its own `.js` rules, but not the whole set.
const other = contract.replaceAll('class="seq"', 'class="list"').replaceAll('data-cnt', 'data-n');

async function open(page: Page, html: string) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/platform/product-html?*', route => route.fulfill({ json: { url: '/stored-document.txt' } }));
  await page.route('**/stored-document.txt', route => route.fulfill({ contentType: 'text/plain; charset=utf-8', body: html }));
  await page.route('**/join/synthetic/organic', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<h1>합성 모집 링크</h1>' }));
  await page.goto('/product-html-cta-test?stored=1');
  const frame = page.frameLocator('iframe[title="상품 HTML 상세페이지"]');
  await expect(frame.getByRole('heading', { name: '합성 첫 화면' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector('iframe')!.offsetHeight)).toBeGreaterThan(3000);
  return { frame, errors };
}
const reach = (page: Page, id: string, line = 0.5) => page.evaluate(([target, at]) => {
  const frame = document.querySelector('iframe')!, el = frame.contentDocument!.getElementById(target as string)!;
  window.scrollTo(0, window.scrollY + frame.getBoundingClientRect().top + el.getBoundingClientRect().top - window.innerHeight * (at as number));
}, [id, line] as const);
/** Texts that take part in the layout but cannot be seen. */
const hidden = (page: Page) => page.evaluate(() => Array.from(document.querySelector('iframe')!.contentDocument!.querySelectorAll('h1,h2,p,li,b,#bars,#answer'))
  .filter(el => !el.checkVisibility({ opacityProperty: true })).map(el => el.id || el.textContent));

test('reveal, sequence, fill and count-up play when they reach the parent screen, with scripts still blocked', async ({ page }) => {
  const { frame, errors } = await open(page, contract);
  await expect(frame.locator('#reveal')).toHaveCSS('opacity', '0');
  await expect(frame.getByRole('heading', { name: '합성 첫 화면' })).toHaveCSS('opacity', '1');
  await page.evaluate(() => {
    const doc = document.querySelector('iframe')!.contentDocument!, seen = { count: new Set<string>(), opacity: new Set<string>(), bar: new Set<number>(), order: [] as string[] };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const tick = () => {
      seen.count.add(doc.getElementById('count')!.textContent!);
      seen.opacity.add(Number(getComputedStyle(doc.getElementById('reveal')!).opacity).toFixed(1));
      seen.bar.add(Math.round(doc.querySelector('#bars u')!.getBoundingClientRect().width));
      doc.querySelectorAll('.sq').forEach(el => { if (Number(getComputedStyle(el).opacity) > 0.5 && !seen.order.includes(el.textContent!)) seen.order.push(el.textContent!); });
      requestAnimationFrame(tick);
    };
    tick();
  });
  await reach(page, 'count');
  await expect(frame.locator('.seq')).toHaveClass(/play/);
  await expect.poll(() => hidden(page)).toEqual(['last']);
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: { count: Set<string> } }).seen.count.size)).toBeGreaterThan(5);
  await expect(frame.locator('#count')).toHaveText('1,200만 원');
  await expect(frame.locator('#odd')).toHaveText('약 100명');
  const seen = await page.evaluate(() => { const { opacity, bar, order, count } = (window as unknown as { seen: { opacity: Set<string>; bar: Set<number>; order: string[]; count: Set<string> } }).seen; return { opacity: opacity.size, bar: bar.size, order, zero: count.has('0만 원') }; });
  expect(seen.opacity).toBeGreaterThan(3);
  expect(seen.bar).toBeGreaterThan(3);
  expect(seen.order).toEqual(['첫째', '둘째', '셋째']);
  expect(seen.zero).toBe(true);
  const iframe = page.locator('iframe[title="상품 HTML 상세페이지"]');
  await expect(iframe).toHaveAttribute('sandbox', 'allow-same-origin');
  expect(await iframe.getAttribute('srcdoc')).toContain("script-src 'none'");
  expect(await frame.locator('body').evaluate(() => Object.hasOwn(window, 'detailExecuted'))).toBe(false);
  expect(errors).toEqual([]);
});

test('nothing on the first screen disappears and the press-to-try block and opened answers stay as they were', async ({ page }) => {
  await page.addInitScript(() => {
    const lost = new Set<string>();
    (window as unknown as { lost: Set<string> }).lost = lost;
    const tick = () => {
      const doc = document.querySelector('iframe')?.contentDocument;
      if (doc?.querySelector('h1')) for (const el of doc.querySelectorAll('h1,h1+p,.xp b')) if (Number(getComputedStyle(el).opacity) < 1) lost.add(el.textContent!);
      requestAnimationFrame(tick);
    };
    tick();
  });
  const { frame } = await open(page, contract);
  await expect(frame.locator('html')).toHaveClass(/js/);
  await reach(page, 'answer');
  await expect.poll(() => frame.locator('#answer').evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(10);
  expect(await frame.locator('.xp, .xp *').evaluateAll(all => all.some(el => el.hasAttribute('data-edu-motion') || el.hasAttribute('style')))).toBe(false);
  expect(await page.evaluate(() => [...(window as unknown as { lost: Set<string> }).lost])).toEqual([]);
});

test('a jump to the end leaves no hidden text behind and the application button keeps its link', async ({ page }) => {
  const { frame } = await open(page, contract);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => hidden(page)).toEqual([]);
  await expect(frame.locator('#count')).toHaveText('1,200만 원');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await frame.getByRole('link', { name: '신청하기' }).click();
  await expect(page.getByRole('heading', { name: '합성 모집 링크' })).toBeVisible();
});

test('printing and a switch to reduced motion bring the whole page back at once', async ({ page }) => {
  const { frame } = await open(page, contract);
  await expect(frame.locator('#last')).toHaveCSS('opacity', '0');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(frame.locator('html')).not.toHaveClass(/js/);
  expect(await hidden(page)).toEqual([]);
  await expect(frame.locator('[data-edu-motion]')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload();
  await expect(frame.locator('#last')).toHaveCSS('opacity', '0');
  // Read in the same task: the browser lays the page out for paper right after this event.
  expect(await page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return getComputedStyle(document.querySelector('iframe')!.contentDocument!.getElementById('last')!).opacity; })).toBe('1');
  await expect(frame.locator('#count')).toHaveText('1,200만 원');
});

for (const [name, html, media] of [
  ['a page without the whole agreed set', other, 'no-preference'],
  ['a page whose own CSS would keep text hidden', contract.replace('html:not(.js) .rv,', '.js .faq{opacity:0}html:not(.js) .rv,'), 'no-preference'],
  ['a page whose own CSS would collapse a block', contract.replace('html:not(.js) .rv,', '.js .faq{display:none}html:not(.js) .rv,'), 'no-preference'],
  ['a customer who prefers reduced motion', contract, 'reduce'],
] as const) test(`${name} keeps the static page`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: media });
  const { frame, errors } = await open(page, html);
  await page.evaluate(() => document.fonts.ready);
  await expect(frame.locator('html')).not.toHaveClass(/js/);
  await expect(frame.locator('[data-edu-motion], .in, .play')).toHaveCount(0);
  // The same markup, parsed once more without the parent page, is what the frame must still contain.
  expect(await page.evaluate(source => {
    const body = document.querySelector('iframe')!.contentDocument!.body.cloneNode(true) as HTMLElement;
    body.querySelectorAll('[aria-disabled]').forEach(el => el.removeAttribute('aria-disabled')); // The existing CTA wiring.
    return body.innerHTML === new DOMParser().parseFromString(source, 'text/html').body.innerHTML;
  }, await page.locator('iframe').getAttribute('srcdoc').then(value => value || ''))).toBe(true);
  expect(await hidden(page)).toEqual([]);
  expect(errors).toEqual([]);
});
