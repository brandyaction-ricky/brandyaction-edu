'use client';
import { AdminReturnLink } from '@/app/ui/admin-return-navigation';
import { MobileRefresh } from '@/app/ui/final/mobile-refresh';

import { LearningNoticeBar } from '@/app/ui/final/learning-notice';
import {
  ArrowRight,
  LogOut,
  Menu,
  MessageCircle,
  Search,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  adminContentWidth,
  adminNavigationIcon,
  adminNavigationGroups,
  adminNavigationTitles,
  adminNavigationSearchTerms,
  adminSectionTitle,
  normalizeAdminSectionKey,
  type AdminNavigationItem,
} from '../navigation/admin-navigation';
import { createAdminMenuVisibility } from '../permissions/menu-visibility';

export type AdminShellUser = {
  id?: string;
  full_name?: string | null;
  role: string;
};

const directPaths: Record<string, string> = {
  'campus-enter': '/campus/workspace',
  'campus-webinars': '/admin/campus/webinars',
  'campus-events': '/admin/campus/events',
  'diagnosis-management': '/admin/diagnosis/manage',
  diagnosis: '/admin/diagnosis',
  'next-cohort': '/admin/next-cohort',
  'live-feedback': '/admin/live-feedback',
  'purchase-onboarding': '/admin/purchase-onboarding',
};

export function AdminShell({
  current,
  available,
  user,
  pendingReviews = 0,
  openQuestions = 0,
  mobile,
  setMobile,
  logout,
  prefetchSection,
  children,
}: {
  current: string;
  available: AdminNavigationItem[];
  user: AdminShellUser;
  pendingReviews?: number;
  openQuestions?: number;
  mobile: boolean;
  setMobile: (value: boolean) => void;
  logout: () => Promise<void>;
  prefetchSection?: (section: string) => void;
  children: ReactNode;
}) {
  const selected = normalizeAdminSectionKey(current);
  const byKey = new Map(available.map(item => [item.key, item]));
  const visibility = createAdminMenuVisibility(available);
  const canShow = (key: string) => {
    if (key === 'campus-enter') return true;
    if (key === 'campus-webinars' || key === 'campus-events') return visibility.has('campaigns');
    if (key === 'diagnosis' || key === 'diagnosis-management') return user.role === 'admin';
    if (key === 'live-feedback' || key === 'next-cohort') return visibility.has('customers');
    if (key === 'purchase-onboarding') return visibility.has('products') && visibility.has('orders');
    return visibility.has(key);
  };
  const groups = adminNavigationGroups.map(([label, keys]) => [label, keys.filter(canShow)] as const)
    .filter(([, keys]) => keys.length > 0);
  const groupTitle = groups.find(([, keys]) => keys.some(key => key === selected))?.[0];
  const contentWidth = adminContentWidth(selected);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuSearchRef = useRef<HTMLInputElement>(null);
  const [menuQuery, setMenuQuery] = useState('');
  const terms = menuQuery.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const labelFor = (key: string) => key === 'overview' ? '운영 홈' : adminNavigationTitles[key] || byKey.get(key)?.title || '';
  const normalized = (text: string) => text.replace(/\s+/g, '').toLocaleLowerCase();
  const exact = terms.length ? ['overview', ...groups.flatMap(([, keys]) => keys)]
    .filter(key => normalized(labelFor(key)) === terms.join('')) : [];
  const matchesMenu = (key: string, group = '') => {
    // Exact accessible labels win over a partial match in a different group's keywords.
    if (exact.length) return exact.includes(key);
    const text = [labelFor(key), byKey.get(key)?.title, adminNavigationSearchTerms[key], group]
      .map(value => normalized(value || '')).join(' ');
    return terms.every(term => text.includes(term));
  };
  const matchingGroups = groups.map(([title, keys]) => [title, keys.filter(key => matchesMenu(key, title))] as const)
    .filter(([, keys]) => keys.length > 0);
  const showHome = matchesMenu('overview');
  const count = matchingGroups.reduce((total, [, keys]) => total + keys.length, Number(showHome));
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => {
    if (!hovered || !prefetchSection) return;
    const timer = setTimeout(() => prefetchSection(hovered), 120);
    return () => clearTimeout(timer);
  }, [hovered, prefetchSection]);
  useEffect(() => {
    const tablet = window.matchMedia('(max-width: 1024px)');
    const closePersistentSidebar = (event: MediaQueryListEvent) => {
      if (!event.matches) setMobile(false);
    };
    tablet.addEventListener('change', closePersistentSidebar);
    return () => tablet.removeEventListener('change', closePersistentSidebar);
  }, [setMobile]);
  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    const nav = sidebar.querySelector('nav');
    if (!nav) return;
    const frame = requestAnimationFrame(() => {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active || menuQuery) { nav.scrollTop = 0; return; }
      const bounds = nav.getBoundingClientRect();
      const row = active.getBoundingClientRect();
      if (row.top < bounds.top || row.bottom > bounds.bottom) {
        nav.scrollTop += row.top - bounds.top - (bounds.height - row.height) / 2;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, menuQuery, mobile]);
  useEffect(() => {
    if (!mobile) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    // Touch activation in WebKit can leave focus on the document body.
    const restoreFocus = menuButtonRef.current;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => Array.from(sidebar.querySelectorAll<HTMLElement>('a[href],button,input,summary,[tabindex]:not([tabindex="-1"])')).filter(element => !element.hasAttribute('disabled') && element.getClientRects().length > 0);
    document.body.style.overflow = 'hidden';
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        setMobile(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = focusable(), first = stops[0], last = stops.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
    };
  }, [mobile, setMobile]);
  const stepThroughMenu = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const links = Array.from(sidebarRef.current?.querySelectorAll<HTMLAnchorElement>('nav a.nav-link') ?? []);
    if (!links.length) return;
    const index = links.findIndex(link => link === event.target);
    const next = index < 0
      ? (event.key === 'ArrowDown' ? links[0] : links.at(-1))
      : links[index + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    (next ?? menuSearchRef.current)?.focus();
  };
  const navLink = (key: string) => {
    const item = byKey.get(key);
    const direct = directPaths[key];
    const warm = () => { if (!direct) prefetchSection?.(key === 'overview' ? 'home' : key); };
    const Icon = adminNavigationIcon(key);
    return (
      <Link
        key={key}
        href={direct || (key === 'overview' ? '/admin' : `/admin/${key}`)}
        prefetch={false}
        className={`nav-link ${selected === key ? 'active' : ''}`}
        aria-current={selected === key ? 'page' : undefined}
        onPointerEnter={event => {
          if (!direct && event.pointerType === 'mouse') setHovered(key === 'overview' ? 'home' : key);
        }}
        onPointerLeave={() => setHovered(null)}
        onFocus={() => { setHovered(null); warm(); }}
        onClick={() => { setHovered(null); setMenuQuery(''); setMobile(false); }}
      >
        <Icon aria-hidden="true" />
        {adminNavigationTitles[key] || item?.title || '운영 홈'}
        {key === 'reviews' && pendingReviews > 0 && <span className="nav-count">{pendingReviews}</span>}
        {key === 'questions' && openQuestions > 0 && <span className="nav-count" aria-label={`미답변 ${openQuestions}건`}>{openQuestions}</span>}
      </Link>
    );
  };
  return (
    <>
      <a className="skip" href="#admin-content">본문으로 이동</a>
      {mobile && <button type="button" className="admin-sidebar-backdrop" aria-label="관리자 메뉴 닫기" onClick={() => setMobile(false)}/>}
      <aside ref={sidebarRef} className={`sidebar adm-sidebar ${mobile ? 'open' : ''}`} id="admin-sidebar" role={mobile ? 'dialog' : undefined} aria-modal={mobile ? 'true' : undefined} aria-label={mobile ? '관리자 메뉴' : undefined}>
        <button
          type="button"
          className="btn ghost sidebar-close"
          onClick={() => setMobile(false)}
          aria-label="관리자 메뉴 닫기"
        >
          메뉴 닫기
          <X aria-hidden="true" />
        </button>
        <Link className="brand" href="/admin">
          <Image className="brand-logo" src="/brandy-action-logo.png" alt="BrandyAction" width={164} height={32} priority />
          <span><small>EDU / ADMIN</small></span>
        </Link>
        <div className="admin-menu-search">
          <Search aria-hidden="true" />
          <input ref={menuSearchRef} type="search" aria-label="관리자 메뉴 찾기" placeholder="메뉴 찾기 · 예) 환불" enterKeyHint="search" value={menuQuery} onChange={event => setMenuQuery(event.target.value)}
            onKeyDown={event => {
              stepThroughMenu(event);
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && count === 1 && terms.length) {
                event.preventDefault();
                sidebarRef.current?.querySelector<HTMLAnchorElement>('nav a.nav-link')?.click();
              }
            }} />
          {menuQuery && <button type="button" aria-label="메뉴 검색 지우기" onClick={() => { setMenuQuery(''); menuSearchRef.current?.focus(); }}><X aria-hidden="true" /></button>}
        </div>
        <nav aria-label="관리자 카테고리" onKeyDown={stepThroughMenu}>
          {terms.length > 0 && <p className="admin-menu-search-result" role="status">
            {count}개 메뉴{!count && ' · 다른 단어로 검색해 주세요.'}
            {count > 1 && <span className="menu-key-hint">↑ ↓ 이동 · Enter 열기</span>}
          </p>}
          {showHome && navLink('overview')}
          {matchingGroups.map(([title, keys]) => (
            <div className="nav-group" key={title} role="group" aria-label={title}>
              <div className="admin-task-label">{title}</div>
              {keys.map(navLink)}
            </div>
          ))}
        </nav>
        <div className="side-footer">
          <Link className="btn ghost full" href="/">
            고객 화면 보기
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <Link className="profile admin-profile-link" href="/my/profile" aria-label="내 회원 정보" onClick={() => setMobile(false)}>
          <span className="avatar">{(user.full_name || '운영').slice(0, 1)}</span>
          <div>
            <b>{user.full_name || '운영자'}</b>
            <div className="meta">{user.role === 'admin' ? '관리자' : '스태프'}</div>
          </div>
        </Link>
      </aside>
      <div className="app adm-main" inert={mobile ? true : undefined}>
        <header className="topbar adm-topbar">
          <div className="crumb">
            <button
              ref={menuButtonRef}
              className="btn iconbtn ghost mobile-menu"
              aria-controls="admin-sidebar"
              aria-expanded={mobile}
              aria-label="관리자 메뉴 열기"
              onClick={() => setMobile(!mobile)}
            >
              <Menu aria-hidden="true" />
            </button>
            <span className="crumb-root">{groupTitle || "관리자"}</span>
            <span className="crumb-root" aria-hidden="true">›</span>
            <span>{adminSectionTitle(current, available)}</span>
          </div>
          <div className="topright">
            <MobileRefresh />
            {selected !== 'questions' && byKey.has('questions') && (
              <Link className="btn ghost small" href="/admin/questions">
                <MessageCircle aria-hidden="true" />
                질문함
              </Link>
            )}
            <button className="btn iconbtn ghost" onClick={() => void logout()} aria-label="로그아웃">
              <LogOut aria-hidden="true" />
            </button>
            <Link className="avatar admin-profile-link" href="/my/profile" aria-label="내 회원 정보" title="내 회원 정보">{(user.full_name || '운영').slice(0, 1)}</Link>
          </div>
        </header>
        {process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true' && <LearningNoticeBar/>}
        <div className={`content adm-page admin-content-${contentWidth}`} id="admin-content" tabIndex={-1}>
          {selected !== 'overview' && <nav className="admin-return-nav" aria-label="관리 화면 돌아가기">
            {selected === 'templates' && byKey.has('campaigns')
              ? <AdminReturnLink fallback="/admin/campaigns" fallbackLabel="캠페인 발송으로" />
              : <AdminReturnLink />}
          </nav>}
          {children}
        </div>
      </div>
    </>
  );
}
