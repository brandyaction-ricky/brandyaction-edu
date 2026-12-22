/** Scroll effects for uploaded product pages, switched on by the PARENT page after srcDoc loads.
 * CSP script-src 'none' and the iframe sandbox stay intact: nothing in the uploaded HTML runs. The page's own CSS
 * already describes every effect; this module only adds the classes its blocked script would have added.
 *
 * Contract. A page takes part only when it carries ALL of these, otherwise its document is never touched:
 *   .rv (reveal → .in) · .seq (one by one → .play) · [data-play] (bars, calendar → .play) · [data-cnt] (count up)
 *   and a style rule `html:not(.js) .rv`, i.e. the page itself promises to be complete without the `js` class.
 *
 * Text never stays hidden. Every effect is first jumped to its end and compared with the static page; if any text is
 * missing or the height differs, the page stays static. Only effects still below the parent viewport are rewound, so
 * nothing a customer has already seen disappears, and removing `js` (any error, printing, reduced motion) restores
 * the static page. `.xp` (press-to-try blocks, CSS only) is left alone. */
const HOOKS = [
  { selector: '.rv', done: 'in', ratio: 0.12 },
  { selector: '.seq', done: 'play', ratio: 0.35 },
  { selector: '[data-play]', done: 'play', ratio: 0.35 },
  // Underlines on image slices start at zero width, so their slice decides when they are in view.
  { selector: '.ul-ov', done: 'on', ratio: 0.5, parent: true },
];
const REQUIRED = ['.rv', '.seq', '[data-play]', '[data-cnt]'];
const COUNT_RATIO = 0.55, COUNT_MS = 1300;
const STATE = 'data-edu-motion';
const STATES = { set: `[${STATE}=set]`, seen: `[${STATE}=seen]`, wait: `[${STATE}=wait]` };
const within = (state: string) => ['', '::before', '::after']
  .flatMap(pseudo => [`${state}${pseudo}`, `${state} :not(${STATES.wait},${STATES.wait} *,.xp,.xp *)${pseudo}`]).join(',');
// A long negative delay lands finite animations on their last frame while endless ones keep running.
const CSS = `${within(STATES.set)},${within(STATES.seen)}{animation-delay:-60s!important}${within(STATES.set)}{transition:none!important}`;

type Step = { watch: Element; ratio: number; stagger: boolean; run: (delay: number) => void; near?: () => void };
type Undo = () => void;
const noop = () => {};

export function enhanceProductMotion(frame: HTMLIFrameElement): Undo {
  try { return attachMotion(frame); } catch { return noop; }
}

function attachMotion(frame: HTMLIFrameElement): Undo {
  const doc = frame.contentDocument, root = doc?.documentElement;
  if (!doc?.body || !root || doc.readyState !== 'complete' || root.classList.contains('js')
    || typeof IntersectionObserver === 'undefined' || !window.matchMedia || !doc.body.checkVisibility) return noop;
  if (!REQUIRED.every(selector => doc.querySelector(selector))) return noop;
  if (!Array.from(doc.querySelectorAll('style')).some(style => /html:not\(\.js\)\s+\.rv\b/.test(style.textContent || ''))) return noop;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)'), print = window.matchMedia('print');
  if (reduced.matches || print.matches) return noop;

  const undo: Undo[] = [], timers = new Set<number>(), pending = new Map<Element, Step[]>();
  let disposed = false, observer: IntersectionObserver | undefined;
  const later = (run: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.delete(id); run(); }, ms);
    timers.add(id);
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    timers.forEach(id => window.clearTimeout(id));
    // One failed restore must not keep the rest, above all the `js` class, in place.
    for (const restore of undo.reverse()) try { restore(); } catch { /* continue */ }
  };
  const listen = (target: EventTarget, event: string, run: () => void, options?: AddEventListenerOptions) => {
    target.addEventListener(event, run, options);
    undo.push(() => target.removeEventListener(event, run, options));
  };
  // The frame is as tall as its document, so position is always read against the parent's screen.
  const top = (el: Element) => frame.getBoundingClientRect().top + el.getBoundingClientRect().top;

  try {
    const texts = visibleText(doc), height = doc.body.scrollHeight;
    const style = doc.createElement('style');
    style.textContent = CSS;
    doc.head.append(style);
    const steps: (Step & { el: HTMLElement; done: string })[] = [];
    // Runs last: the static page is applied with transitions off (a print must not catch text mid-fade), then the marks go.
    undo.push(() => { void doc.body.offsetHeight; steps.forEach(({ el }) => el.removeAttribute(STATE)); style.remove(); });
    releaseNoscript(doc, undo);

    // 1. Everything finished at once, without transitions.
    for (const { selector, done, ratio, parent } of HOOKS) doc.querySelectorAll<HTMLElement>(selector).forEach(el => {
      if (el.closest('.xp') || el.classList.contains(done)) return;
      el.setAttribute(STATE, 'set');
      el.classList.add(done);
      undo.push(() => el.classList.remove(done));
      steps.push({
        el, done, watch: parent && el.parentElement || el, ratio, stagger: selector === '.rv',
        run: delay => {
          if (delay) {
            el.style.transitionDelay = `${delay}ms`;
            later(() => el.style.removeProperty('transition-delay'), delay + 1000);
          }
          el.classList.add(done);
        },
      });
    });
    undo.push(() => steps.forEach(({ el }) => el.style.removeProperty('transition-delay')));
    root.classList.add('js');
    undo.push(() => root.classList.remove('js'));

    // 2. The finished page must equal the static page before anything may be hidden.
    if (Math.abs(doc.body.scrollHeight - height) > 4 || !texts.every(shown)) { cleanup(); return noop; }

    // 3. Rewind only what the customer has not reached yet. An element can carry two effects (.rv[data-play]).
    const add = (step: Step) => pending.set(step.watch, [...pending.get(step.watch) || [], step]);
    const waiting = new Set(steps.filter(step => top(step.watch) >= window.innerHeight));
    waiting.forEach(step => { step.el.classList.remove(step.done); add(step); });
    void doc.body.offsetHeight; // Apply the rewind while transitions are still off.
    steps.forEach(step => step.el.setAttribute(STATE, waiting.has(step) ? 'wait' : 'seen'));
    undo.push(() => steps.forEach(({ el }) => el.setAttribute(STATE, 'set')));
    doc.querySelectorAll<HTMLElement>('[data-cnt]').forEach(el => {
      const count = el.closest('.xp') || top(el) < window.innerHeight ? undefined : counter(el, later);
      if (!count) return;
      undo.push(count.finish);
      add({ watch: el, ratio: COUNT_RATIO, stagger: false, run: count.run, near: count.zero });
    });

    // 4. Play each one once, when it reaches the parent viewport.
    const flush = (ready: [Element, Step][]) => {
      let order = 0;
      ready.sort((a, b) => a[0].getBoundingClientRect().top - b[0].getBoundingClientRect().top).forEach(([watch, step]) => {
        const rest = (pending.get(watch) || []).filter(item => item !== step);
        if (rest.length) pending.set(watch, rest); else { pending.delete(watch); observer?.unobserve(watch); }
        step.run(step.stagger ? Math.min(order++ * 80, 320) : 0);
      });
    };
    const guard = (run: () => void) => { try { if (!disposed) run(); } catch { cleanup(); } };
    observer = new IntersectionObserver(entries => guard(() => {
      const ready: [Element, Step][] = [];
      for (const { target, isIntersecting, intersectionRatio } of entries) if (isIntersecting) for (const step of pending.get(target) || []) {
        if (intersectionRatio >= step.ratio) ready.push([target, step]); else step.near?.();
      }
      flush(ready);
    }), { rootMargin: '0px 0px -6% 0px', threshold: [0, 0.12, 0.35, 0.5, 0.55] });
    for (const watch of pending.keys()) observer.observe(watch);
    // Fast scrolling, in-page links and blocks taller than the screen can miss a threshold: catch up at rest.
    let rest = 0;
    const sweep = () => guard(() => {
      const line = window.innerHeight * 0.94;
      flush([...pending].filter(([watch]) => top(watch) < line).flatMap(([watch, items]) => items.map(step => [watch, step] as [Element, Step])));
    });
    const settle = () => { window.clearTimeout(rest); rest = window.setTimeout(sweep, 180); };
    undo.push(() => window.clearTimeout(rest));
    listen(document, 'scroll', settle, { capture: true, passive: true });
    listen(window, 'resize', settle);
    listen(window, 'beforeprint', cleanup);
    listen(reduced, 'change', () => { if (reduced.matches) cleanup(); });
    return cleanup;
  } catch { cleanup(); return noop; }
}

// Both spellings: Chrome before 121 only knows the check* names.
const shown = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true });

function visibleText(doc: Document) {
  const found = new Set<Element>(), walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement;
    if (parent && walker.currentNode.nodeValue?.trim() && !found.has(parent) && !parent.closest('.xp') && shown(parent)) found.add(parent);
  }
  return [...found];
}

/** With scripts blocked the browser also applies <noscript><style>. Release only the forced end state of the effects;
 * other fallbacks there, such as opened FAQ answers, are still needed because no script will open them. */
function releaseNoscript(doc: Document, undo: Undo[]) {
  doc.querySelectorAll<HTMLStyleElement>('noscript style').forEach(style => {
    for (const rule of Array.from(style.sheet?.cssRules || [])) {
      const css = (rule as CSSStyleRule).style;
      if (!css?.opacity) continue;
      const before = css.cssText;
      css.removeProperty('opacity');
      css.removeProperty('transform');
      undo.push(() => { css.cssText = before; });
    }
  });
}

/** Counts up to the number the page already prints. Skipped when the attribute and the printed text disagree. */
function counter(el: HTMLElement, later: (run: () => void, ms: number) => void) {
  const text = el.textContent || '', to = Number(el.getAttribute('data-cnt')), suffix = el.getAttribute('data-suf') || '';
  const print = (value: number) => value.toLocaleString('ko-KR') + suffix;
  if (el.childElementCount || !(to > 0) || text.trim() !== print(to)) return;
  let done = false;
  const finish = () => { done = true; if (el.textContent !== text) el.textContent = text; };
  return {
    finish,
    zero: () => { el.textContent = print(0); },
    run: () => {
      let start = 0;
      const step = (now: number) => {
        if (done) return;
        start ||= now;
        const progress = Math.min(1, (now - start) / COUNT_MS);
        if (progress === 1) return finish();
        el.textContent = print(Math.round(to * (1 - (1 - progress) ** 3)));
        window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
      later(finish, COUNT_MS + 700); // The real number wins even if animation frames stop.
    },
  };
}
