'use client';

import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { AdminButton, AdminDataTable, AdminEmptyState, AdminInlineError, AdminStatusBadge } from '@/features/admin-ui';
import type { liveReminderPreview } from '@/features/campus/arrival/live-reminder-server';
import type { readArrivalReminderDeliverySummary } from '@/features/campus/arrival/live-reminder-delivery';
import { kstLabel } from '@/lib/marketing-qa';
import styles from './live-reminder-intake.module.css';

type Reminder = { maskedPhone: string; consentedAt: string };
type Intake = {
  count: number;
  configured: boolean;
  canExport: boolean;
  expired: boolean;
  latest: Reminder[];
  preview: typeof liveReminderPreview;
  delivery: Awaited<ReturnType<typeof readArrivalReminderDeliverySummary>>;
};
type View = { data: Intake } | { error: true };

export function LiveReminderIntake() {
  const [view, setView] = useState<View | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState('');
  const panel = useRef<HTMLDetailsElement>(null);
  const visible = Boolean(view);
  useEffect(() => {
    function showLinkedPanel() {
      if (panel.current && location.hash === '#moonshot-live-reminder') {
        panel.current.open = true;
        panel.current.scrollIntoView({block: 'start'});
      }
    }
    showLinkedPanel();
    window.addEventListener('hashchange', showLinkedPanel);
    return () => window.removeEventListener('hashchange', showLinkedPanel);
  }, [visible]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch('/api/admin/crm/live-reminders', { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 403 || response.status === 404) {
          setView(null);
        } else if (response.ok) {
          const data: Intake = await response.json();
          if (!controller.signal.aborted) setView({ data });
        } else if (response.status === 503) {
          setView({ error: true });
        }
      } catch {
        if (!controller.signal.aborted) setView(current => current ? { error: true } : null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [refresh]);

  if (!view) return null;

  const data = 'data' in view ? view.data : null;
  const delivery = data?.delivery;
  const expired = data?.expired || Boolean(delivery?.cleanup);
  async function download() {
    setDownloadStatus('');
    setDownloading(true);
    try {
      const response = await fetch('/api/admin/crm/live-reminders/export', {method:'POST', cache:'no-store'});
      if (response.status === 204) return setDownloadStatus('신청한 번호가 없습니다.');
      if (response.status === 403) return setDownloadStatus('회원 관리와 마케팅 권한을 확인해 주세요.');
      if (response.status === 410) return setDownloadStatus('번호 보관 기한이 지나 내려받을 수 없습니다.');
      if (!response.ok || !response.headers.get('content-type')?.includes('spreadsheetml.sheet')) throw Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'moonshot-7-20270119-solapi.xlsx';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const count = Number(response.headers.get('X-Recipient-Count'));
      setDownloadStatus(count.toLocaleString('ko-KR') + '명의 번호를 담은 엑셀 파일을 만들었습니다.');
    } catch {
      setDownloadStatus('파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setDownloading(false);
    }
  }
  function reload() {
    setDownloadStatus('');
    setLoading(true);
    setRefresh(previous => previous + 1);
  }

  return (
    <details ref={panel} id="moonshot-live-reminder" className={`panel admin-crm-settings mb24 ${styles.intake}`}>
      <summary>문샷 7기 무료 라이브 알림 신청 <span>{data ? `발송 대상 ${data.count.toLocaleString('ko-KR')}명` : '대상 확인 필요'}</span></summary>
      <div className="pad">
        <div className={styles.header}>
          <h2>1월 19일 라이브 안내 문자</h2>
          <AdminStatusBadge status="paused" label="솔라피에서 직접 발송" />
          <AdminButton type="button" variant="outline" size="sm" loading={loading} onClick={reload}>새로 불러오기</AdminButton>
        </div>
        {data ? <>
          {!data.configured && <AdminInlineError>번호 파기 일정이 설정되지 않아 신청을 받지 않고 있습니다. 운영 설정을 확인해 주세요.</AdminInlineError>}
          <dl className={styles.schedule}>
            <div><dt>첫 번째 안내 · 시작 1시간 전</dt><dd><time dateTime={data.preview.proposedSendAt}>{kstLabel(data.preview.proposedSendAt)}</time></dd></div>
            <div><dt>두 번째 안내 · 라이브 시작</dt><dd><time dateTime={data.preview.liveStartsAt}>{kstLabel(data.preview.liveStartsAt)}</time></dd></div>
            {delivery && <div><dt>휴대폰 번호 파기{delivery.cleanup ? ' 완료' : ' 예정'}</dt><dd><time dateTime={delivery.cleanup?.purged_at ?? delivery.purgeAt}>{kstLabel(delivery.cleanup?.purged_at ?? delivery.purgeAt)}</time></dd></div>}
          </dl>
          <section className={styles.exportPanel} aria-label="솔라피 발송용 명단">
            <div className={styles.exportRow}>
              <h3>솔라피 발송용 명단</h3>
              {data.canExport && !expired && <AdminButton variant="primary" size="sm" loading={downloading}
                disabled={!data.configured || !data.count || loading} onClick={download}>
                {!downloading && <Download size={16} aria-hidden/>}엑셀 다운로드
              </AdminButton>}
            </div>
            {expired ? <p>보관 기한이 지나 명단 다운로드가 종료됐습니다.</p> :
              !data.canExport ? <p>명단을 내려받으려면 마케팅과 회원 관리 권한이 모두 필요합니다.</p> :
              <>
                <p>7기 문자 알림에 동의한 전체 수신번호가 한 열로 저장됩니다. 새 신청자도 포함되도록 발송 직전에 다시 받아 주세요.</p>
                <p>솔라피에서 직접 발송한 뒤 <strong>다운로드한 파일도 삭제해 주세요.</strong> 사이트에서 파일까지 지울 수는 없습니다.</p>
              </>}
            {downloadStatus && <p role="status">{downloadStatus}</p>}
          </section>
          <h3>최근 신청 내역</h3>
          <p className="meta mt8 mb24">같은 번호는 한 번만 집계합니다. 화면에는 최근 50건만 표시합니다.</p>
          <AdminDataTable label="라이브 안내 문자 발송 대상" sticky={false}>
            <thead><tr><th scope="col">휴대폰 번호</th><th scope="col">동의 시각</th></tr></thead>
            <tbody>
              {data.latest.map(({ maskedPhone, consentedAt }, index) => (
                <tr key={`${consentedAt}-${maskedPhone}-${index}`}>
                  <td>{maskedPhone}</td>
                  <td><time dateTime={consentedAt}>{kstLabel(consentedAt)}</time></td>
                </tr>
              ))}
              {data.latest.length === 0 && <tr><td colSpan={2}><AdminEmptyState compact title="아직 알림 신청이 없습니다." /></td></tr>}
            </tbody>
          </AdminDataTable>
        </> : <AdminInlineError>라이브 알림 신청을 불러오지 못했습니다.</AdminInlineError>}
      </div>
    </details>
  );
}
