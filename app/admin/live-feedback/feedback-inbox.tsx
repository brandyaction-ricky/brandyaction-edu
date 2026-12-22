'use client';

import { useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, ExternalLink, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
import { Recordings } from './recordings';
import { AdminPageHeader, AdminLinkButton, AdminTabs } from '@/features/admin-ui';
import { feedbackAudience, feedbackConsentVersion, feedbackPermissions, legacyFeedbackPermissions, validFeedbackLink } from '@/lib/live-feedback';
import styles from './inbox.module.css';

export type FeedbackEntry = Record<(typeof feedbackPermissions)[number][0], boolean> & {
  request_id: string;
  created_at: string;
  audience: keyof typeof feedbackAudience;
  profiles: { full_name: string | null; contact_email: string | null; email: string };
  user_id: string;
  funnel_status: string;
  funnel_metrics: string;
  creative_urls: string[];
  landing_url: string;
  product_package: string;
  question: string;
  consent_version: string;
  show_face: boolean;
  allow_clips: boolean;
};

const receivedAt = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function entryKey(entry: FeedbackEntry) {
  return entry.user_id + ':' + entry.request_id;
}

function Material({ url, label }: { url: string; label: string }) {
  if (!validFeedbackLink(url)) return <p className={styles.question}>{url}</p>;
  return <a className={styles.source} href={url} target="_blank" rel="noopener noreferrer">
    <span>{label} · {new URL(url).hostname}</span><ExternalLink size={16} aria-hidden />
  </a>;
}

function Application({ entry }: { entry: FeedbackEntry }) {
  const member = entry.profiles;
  const legacy = entry.consent_version !== feedbackConsentVersion;
  const permissions = legacy ? legacyFeedbackPermissions : feedbackPermissions;
  return <article className={styles.detail} aria-label="신청 상세">
    <div className={styles.identity}>
      <h2>{member.full_name || '회원'}</h2>
      <span className={styles.badge}>{feedbackAudience[entry.audience]}</span>
    </div>
    <p className={styles.contact}><Mail size={16} aria-hidden />{member.contact_email || member.email}</p>
    <h3>현재 퍼널 상태</h3>
    <p className={styles.question}>{entry.funnel_status}</p>
    <h3>퍼널별 숫자</h3>
    <p className={styles.question}>{entry.funnel_metrics}</p>
    <h3>{legacy ? '광고 소재와 랜딩페이지' : '광고 소재'}</h3>
    {!legacy && !entry.creative_urls.length && <p>없음</p>}
    {entry.creative_urls.map((url, i) => <Material key={i} url={url} label={'광고 소재 ' + (i + 1)} />)}
    {!legacy && <h3>랜딩페이지 링크</h3>}
    {!legacy && !entry.landing_url && <p>없음</p>}
    {entry.landing_url && <Material url={entry.landing_url} label="랜딩페이지" />}
    {legacy && !entry.creative_urls.length && !entry.landing_url && <p>제출한 링크 없음</p>}
    <h3>상품 패키지 (메뉴판)</h3>
    {validFeedbackLink(entry.product_package)
      ? <Material url={entry.product_package} label="메뉴판" />
      : <p className={styles.question}>{entry.product_package || '미입력'}</p>}
    <h3>피드백 받고 싶은 내용</h3>
    <p className={styles.question}>{entry.question || '미입력'}</p>
    <h3>{legacy ? '유튜브 편집 영상 공개 범위 (이전 신청서)' : '콘텐츠 활용 시 공개해도 되는 항목'}</h3>
    {!legacy && <p>유튜브·인스타그램 콘텐츠 활용 동의</p>}
    <div className={styles.note}><ShieldCheck size={18} aria-hidden />편집할 때 ‘가림’ 항목을 모자이크하거나 화면에서 빼 주세요.</div>
    <dl className={styles.permissions}>
      {permissions.map(([key, label]) => {
        const allowed = entry[key] === true;
        const Icon = allowed ? Eye : EyeOff;
        return <div key={key}>
          <dt>{label}</dt>
          <dd className={allowed ? styles.allowed : styles.hidden}><Icon size={15} aria-hidden />{allowed ? '공개 허용' : '가림'}</dd>
        </div>;
      })}
      {legacy && <div className={styles.clips}>
        <dt>쇼츠·인스타그램 편집 영상</dt>
        <dd className={entry.allow_clips ? styles.allowed : styles.hidden}>{entry.allow_clips ? '같은 범위로 허용' : '재사용 불가'}</dd>
      </div>}
    </dl>
  </article>;
}

export function FeedbackInbox({ entries: items, page, hasNext = false }: { entries: FeedbackEntry[] | null; page: number; hasNext?: boolean }) {
  const [tab, setTab] = useState('applications');
  const [selected, setSelected] = useState<string | null>(null);
  const lastButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const active = items?.find(item => entryKey(item) === selected) ?? items?.[0];

  function openEntry(id: string, button: HTMLButtonElement) {
    lastButton.current = button;
    setSelected(id);
    requestAnimationFrame(() => {
      const panel = detail.current;
      if (!panel) return;
      if (!list.current?.offsetWidth) panel.focus({ preventScroll: true });
      if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' });
    });
  }

  function backToList() {
    setSelected(null);
    requestAnimationFrame(() => lastButton.current?.focus());
  }

  return <main className="edu-admin">
    <div className={styles.inbox}>
      <AdminPageHeader className={styles.header} title="피드백 라이브 신청 내역" compactActions
        actions={<>
          <AdminLinkButton href="/admin/customers"><ArrowLeft size={16} aria-hidden />회원 관리</AdminLinkButton>
          <AdminLinkButton href="/live-feedback" target="_blank" rel="noopener noreferrer">신청서 미리보기 <ExternalLink size={16} aria-hidden /></AdminLinkButton>
        </>} />
      <AdminTabs label="피드백 라이브" items={[{ value: 'applications', label: '신청 내역' }, { value: 'recordings', label: '녹화본' }]} value={tab} onChange={setTab}>
        {key => key !== tab ? null : key === 'recordings' ? <Recordings /> : <>
      {!items ? <p role="alert">신청 내역을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.</p> :
        !active ? <p>이 페이지에 신청 내역이 없습니다.</p> :
        <div className={styles.split} data-open={selected === entryKey(active)}>
          <div className={styles.list} ref={list}>
            <div className={styles.heading}><h2>신청 목록</h2><span>최신순</span></div>
            <div className={styles.rows}>
              {items.map(entry => <button key={entryKey(entry)} type="button" aria-controls="feedback-detail"
                aria-current={entryKey(entry) === entryKey(active)} onClick={event => openEntry(entryKey(entry), event.currentTarget)}>
                <span className={styles.rowMeta}>
                  <strong>{entry.profiles.full_name || '회원'}</strong>
                  <time dateTime={entry.created_at}>{receivedAt.format(new Date(entry.created_at))}</time>
                </span>
                <span className={styles.preview}>{entry.question || entry.funnel_status}</span>
                <ChevronRight size={18} aria-hidden />
              </button>)}
            </div>
          </div>
          <div className={styles.panel} id="feedback-detail" ref={detail} tabIndex={-1}>
            <button className={styles.back} type="button" onClick={backToList}><ArrowLeft size={16} aria-hidden />신청 목록</button>
            <Application entry={active} />
          </div>
        </div>}
      {(page > 1 || hasNext) && <nav aria-label="신청 목록 페이지">
        {page > 1 && <AdminLinkButton href={'/admin/live-feedback?page=' + (page - 1)}>이전</AdminLinkButton>}
        {page}페이지
        {hasNext && <AdminLinkButton href={'/admin/live-feedback?page=' + (page + 1)}>다음</AdminLinkButton>}
      </nav>}
        </>}
      </AdminTabs>
    </div>
  </main>;
}
