'use client';
import { createElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parseProductHtml, type ProductHtmlNode } from '@/lib/product-metadata';
import { buildProductDocument, storedProductDocumentPath, validateStoredProductDocument, MAX_STORED_PRODUCT_DOCUMENT_BYTES } from '@/lib/product-html-document';
import { conversionUrl, PRODUCT_CTA_EVENT } from '@/lib/product-conversion';
import { enhanceProductMotion } from '@/lib/product-html-motion';

function ProductDocumentFrame({ source, ctaUrl, ctaDeadline }: { source: string; ctaUrl: string; ctaDeadline?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => buildProductDocument(source), [source]);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let detach = () => {};
    const attach = () => {
      detach();
      const doc = frame.contentDocument;
      if (!doc?.body || frame.contentWindow?.location.href !== 'about:srcdoc') return;
      let raf = 0;
      const resize = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          // Measure body rather than the viewport-sized root to permit shrinking too.
          const height = Math.ceil(Math.max(doc.body.scrollHeight, doc.body.getBoundingClientRect().height));
          // Do not add padding here: body min-height:100vh would grow on every observation.
          frame.style.height = `${Math.max(120, Math.min(200000, height))}px`;
        });
      };
      const primaryLinks = doc.querySelectorAll('a[href="#pp"], a[data-cta], button[data-cta]');
      primaryLinks.forEach(link => link.setAttribute('aria-disabled', String(!conversionUrl(ctaUrl))));
      const click = (event: MouseEvent) => {
        const link = (event.target as Element)?.closest?.('a,button[data-cta]');
        if (!link) return;
        event.preventDefault();
        const href = link.getAttribute('href') || '';
        const primary = href === '#pp' || link.hasAttribute('data-cta') || (href === '#' && /대기방\s*입장/.test(link.textContent || ''));
        if (primary) {
          // Use the parent's validated sale/access decision, never an embedded URL.
          const url = conversionUrl(ctaUrl);
          if (!url || (ctaDeadline && Date.parse(ctaDeadline) <= Date.now())) return;
          window.dispatchEvent(new CustomEvent(PRODUCT_CTA_EVENT, { detail: { href: url, position: 'detail_cta' } }));
          if (url.startsWith('/')) window.location.assign(url);
          else window.open(url, '_blank', 'noopener,noreferrer');
        } else if (href.startsWith('#')) {
          try {
            const target = doc.getElementById(decodeURIComponent(href.slice(1)));
            if (target) window.scrollTo({ top: window.scrollY + frame.getBoundingClientRect().top + target.getBoundingClientRect().top, behavior: 'smooth' });
          } catch {}
        } else {
          const url = conversionUrl(href);
          if (url) {
            window.dispatchEvent(new CustomEvent(PRODUCT_CTA_EVENT, { detail: { href: url } }));
            window.open(url, '_blank', 'noopener,noreferrer');
          }
        }
      };
      const observer = new ResizeObserver(resize);
      observer.observe(doc.body);
      doc.addEventListener('load', resize, true);
      doc.addEventListener('click', click);
      resize();
      detach = () => { cancelAnimationFrame(raf); observer.disconnect(); doc.removeEventListener('load', resize, true); doc.removeEventListener('click', click); };
    };
    frame.addEventListener('load', attach);
    attach();
    return () => { frame.removeEventListener('load', attach); detach(); };
  }, [srcDoc, ctaUrl, ctaDeadline]);
  // Kept apart from the CTA effect: a changed sale state must not replay the page's scroll effects.
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let stop = enhanceProductMotion(frame);
    const start = () => { stop(); stop = enhanceProductMotion(frame); };
    frame.addEventListener('load', start);
    return () => { frame.removeEventListener('load', start); stop(); };
  }, [srcDoc]);
  return <iframe ref={ref} title="상품 HTML 상세페이지" sandbox="allow-same-origin" referrerPolicy="no-referrer" srcDoc={srcDoc} style={{ display: 'block', width: '100%', height: 640, border: 0 }} />;
}

function StoredProductDocument({ path, ctaUrl, ctaDeadline }: { path: string; ctaUrl: string; ctaDeadline?: string }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setError('상세페이지를 불러오는 데 시간이 걸리고 있습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
      controller.abort();
    }, 30000);
    void (async () => {
      try {
        const response = await fetch(`/api/platform/product-html?file=${encodeURIComponent(path)}`, { signal: controller.signal, cache: 'no-store' });
        const grant = await response.json();
        if (!response.ok || !grant.url) throw new Error('grant');
        // Fetch bytes directly from Storage. Neither request nor response carries the HTML through Vercel.
        const file = await fetch(grant.url, { signal: controller.signal, credentials: 'omit' });
        if (!file.ok || Number(file.headers.get('content-length')) > MAX_STORED_PRODUCT_DOCUMENT_BYTES) throw new Error('download');
        const content = validateStoredProductDocument(await file.text());
        if (!controller.signal.aborted) setSource(content);
      } catch {
        if (!controller.signal.aborted) setError('상세페이지를 불러오지 못했습니다.');
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [path, attempt]);
  if (error) return <p role="alert">{error} <button type="button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>다시 불러오기</button></p>;
  return source ? <ProductDocumentFrame source={source} ctaUrl={ctaUrl} ctaDeadline={ctaDeadline} /> : <p role="status">상세페이지를 불러오고 있습니다.</p>;
}

export const ProductDetailHtml = memo(function ProductDetailHtml({ html, documentSource = '', className = 'product-detail-html reading-copy', ctaUrl = '', ctaDeadline }: { html: string; documentSource?: string; className?: string; ctaUrl?: string; ctaDeadline?: string }) {
  const path = storedProductDocumentPath(documentSource);
  if (path) return <div className={className}><StoredProductDocument key={path} path={path} ctaUrl={ctaUrl} ctaDeadline={ctaDeadline} /></div>;
  if (documentSource) return <div className={className}><ProductDocumentFrame source={documentSource} ctaUrl={ctaUrl} ctaDeadline={ctaDeadline} /></div>;
  function render(nodes: ProductHtmlNode[]): ReactNode[] {
    return nodes.map((node, index) => {
      if (typeof node === 'string') return node;
      const props: Record<string, unknown> = { key: index };
      for (const [key, value] of Object.entries(node.attrs)) props[key === 'colspan' ? 'colSpan' : key === 'rowspan' ? 'rowSpan' : key] = value;
      if (node.tag === 'a') props.rel = 'noopener noreferrer';
      if (node.tag === 'img') { props.loading = 'lazy'; props.alt ||= ''; }
      return createElement(node.tag, props, ...render(node.children));
    });
  }
  return <div className={className}>{render(parseProductHtml(html))}</div>;
});
