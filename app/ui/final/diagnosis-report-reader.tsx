'use client';

import { useEffect, useRef } from 'react';
import { Printer, X } from 'lucide-react';
import { enhancePrecisionDiagrams } from '@/lib/precisionReportMotion';
import { attachReaderAssist, READER_LAYOUT_CSS } from '@/lib/precisionReaderAssist';

// Match MYIN's reader isolation. Keep the issued styles/font/body unchanged;
// scripts and external requests must not run inside the EDU account origin.
const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
// Same as MYIN (CEO 11-08 "응 EDU도 적용해", myinlab-client #1123/#1125): the final design sheet has no rule for THIS
// WEEK's '1사람 × 1막힌 일 → 1방법' line, so it stacked, and its 4 steps wrapped one box to a 2nd row. The line sits in
// one row, the steps share one row at one height (text wraps inside a box); phones stack the steps, arrows pointing down.
// This CSS sits before the issued sheet, so ties with the sheet's own .e-sequence rule need !important.
const FINAL_DESIGN = '<meta name="design-version" content="myin-precision-final-design-v1">';
const FINAL_FIXES = '.e-mission:empty{display:none}.e-mission{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:8px 18px;margin:0 0 24px}.e-mission>div{display:flex;align-items:baseline;gap:3px}.e-mission b{font-size:34px;line-height:1.1;font-weight:800;color:var(--blue-t)}.e-mission span{font-size:19px;font-weight:700;color:var(--ink)}.e-mission i{font-style:normal;font-size:22px;font-weight:700;color:var(--ink-2)}.e-sequence{flex-wrap:nowrap!important;align-items:stretch!important}.e-sequence span{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;text-align:center;word-break:keep-all}.e-sequence i{align-self:center}@media(max-width:640px){.e-mission{gap:6px 12px;justify-content:flex-start}.e-mission b{font-size:28px}.e-mission span{font-size:17px}.e-sequence{flex-direction:column!important;align-items:flex-start!important}.e-sequence span{flex:none}.e-sequence i{align-self:auto;display:inline-block;transform:rotate(90deg);margin:0 0 0 18px}}';
export function diagnosisReaderDocument(html: string) {
  // Design 5.4 ships its own screen and print styles. Keep corrections for older files only.
  const olderFixes = html.includes('<style data-design1223>') ? '' : `${READER_LAYOUT_CSS}${html.includes(FINAL_DESIGN) ? FINAL_FIXES : ''}
@media screen and (max-width:900px){.report-topbar .topbar-inner{height:auto!important;min-height:60px;flex-wrap:wrap;gap:8px!important;padding-top:12px;padding-bottom:10px}.report-topbar .topbar-links{display:flex!important;flex:0 0 100%;overflow-x:auto;gap:18px!important;margin:0!important;padding:4px 0}.report-topbar .topbar-links a{white-space:nowrap;display:flex;align-items:center;min-height:36px}}
`;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>.print-btn{display:none!important}${olderFixes}
@media screen and (max-width:900px){.report-topbar .topbar-inner:has(.v-mobile-toc[href$="#toc-drawer"]) .topbar-links{display:none!important}}
html:has(#toc-drawer){scroll-behavior:auto!important}
</style>${html}`;
}

export function DiagnosisReportReader({ html, error, onClose, onError }: { html: string; error?: string; onClose: () => void; onError: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const reader = dialog.current, previousOverflow = document.body.style.overflow;
    reader?.showModal();
    document.body.style.overflow = 'hidden';
    const iframe = frame.current;
    iframe?.focus({ preventScroll: true });

    // A fast srcdoc load can precede effect setup or replay. Keep setup and
    // cleanup together so every visible document has one active set of helpers.
    let attached: Document | null = null;
    let detach = () => {};
    function attach() {
      const doc = iframe?.contentDocument;
      if (!doc || doc === attached || doc.readyState !== 'complete') return;
      detach();
      attached = doc;
      const stopMotion = enhancePrecisionDiagrams(doc);
      const stopAssist = attachReaderAssist(doc);
      detach = () => { stopMotion(); stopAssist(); };
    }
    iframe?.addEventListener('load', attach);
    attach();
    return () => {
      iframe?.removeEventListener('load', attach);
      detach();
      reader?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  function connectContents() {
    const document = frame.current?.contentDocument;
    // WebKit suppresses JS listeners in a script-disabled sandbox. Native
    // fragment links must address srcdoc itself, not the parent page URL.
    if (document) document.documentElement.style.setProperty('scroll-padding-top', `${document.querySelector('.report-topbar')?.getBoundingClientRect().height || 0}px`);
    document?.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach(link => {
      const fragment = link.getAttribute('href');
      link.href = 'about:srcdoc' + (fragment === '#top' ? '#' : fragment);
    });
    // 5.2 and later use :target in the downloaded file. In the embedded reader, the
    // same styles must also work without fragment jumps or extra history.
    const drawer = document?.getElementById('toc-drawer');
    const trigger = document?.querySelector<HTMLAnchorElement>('a[href="about:srcdoc#toc-drawer"]');
    const sheet = document?.querySelector('style[data-design1223],style[data-staff1224]');
    if (drawer && sheet?.textContent) {
      sheet.textContent = sheet.textContent.replaceAll('.v-sidebar:target', '.v-sidebar:is(:target,[data-reader-open])');
    }
    function setMenu(open: boolean) {
      drawer?.toggleAttribute('data-reader-open', open);
      trigger?.setAttribute('aria-expanded', String(open));
      const focus = open ? drawer?.querySelector<HTMLAnchorElement>('.f52-close') : trigger;
      focus?.focus({ preventScroll: true });
    }
    // Keyboard events in the isolated report do not bubble to the parent page.
    document?.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (drawer?.hasAttribute('data-reader-open')) setMenu(false);
      else onClose();
    });
    document?.addEventListener('click', event => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute('href') || '';
      if (drawer && trigger && sheet) {
        if (link === trigger) return setMenu(true);
        if (drawer.hasAttribute('data-reader-open')) setMenu(false);
        if (href === 'about:srcdoc#toc-closed') return;
      }
      if (href.startsWith('#') || href.startsWith('about:srcdoc#')) {
        try {
          const id = decodeURIComponent(href.slice(href.indexOf('#') + 1));
          const target = document.getElementById(id);
          const view = document.defaultView;
          if (view && (target || !id || id === 'top')) {
            const header = document.querySelector('.report-topbar');
            const offset = header?.getBoundingClientRect().height || 0;
            // Scroll only the frame. scrollIntoView can also move the outer
            // dialog on iOS, leaving a blank area above the report.
            const top = !id || id === 'top' ? 0 : target!.getBoundingClientRect().top + view.scrollY - offset;
            view.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
          }
        } catch { /* Invalid fragments do not navigate out of the report. */ }
      } else if (/^https?:\/\//.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
    });
  }
  async function print() {
    onError('');
    const popup = window.open('', '_blank');
    if (!popup) { onError('팝업이 차단되어 인쇄 창을 열지 못했습니다. 팝업을 허용한 뒤 다시 눌러 주세요.'); return; }
    try {
      popup.opener = null;
      popup.document.open(); popup.document.write(diagnosisReaderDocument(html)); popup.document.close();
      await popup.document.fonts.ready;
      if (!popup.closed) { popup.focus(); popup.print(); }
    } catch { onError('인쇄 창을 준비하지 못했습니다. 보고서를 다시 연 뒤 시도해 주세요.'); }
  }
  return <dialog ref={dialog} className="diagnosis-reader-dialog" aria-label="보고서 읽기" onCancel={event => { event.preventDefault(); onClose(); }}>
    <section className="diagnosis-report-reader" aria-label="나의 정밀 보고서">
    <div className="diagnosis-report-reader-tools"><h2>나의 정밀 보고서</h2><div>
      <button className="diagnosis-secondary" onClick={() => void print()}><Printer size={16}/>PDF로 저장 · 인쇄</button>
      <button className="diagnosis-secondary" onClick={onClose}><X size={16}/>보고서 닫기</button>
    </div></div>
    {error && <p className="diagnosis-reader-error" role="alert">{error}</p>}
    <iframe ref={frame} title="나의 N6 정밀 보고서" srcDoc={diagnosisReaderDocument(html)} sandbox="allow-same-origin" referrerPolicy="no-referrer" onLoad={connectContents}/>
    </section>
  </dialog>;
}
