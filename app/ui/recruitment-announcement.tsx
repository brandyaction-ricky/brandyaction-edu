'use client';

import { useEffect, useRef, useState } from 'react';
import { recruitmentPeriod } from '@/lib/recruitment-rooms';
import {
  emptyRecruitmentAnnouncement,
  incompleteRecruitmentAnnouncement,
  recruitmentAnnouncement,
  type RecruitmentAnnouncementFields,
} from '@/lib/recruitment-announcement';
import { AdminButton, AdminInput, AdminSection } from '@/features/admin-ui';
import './recruitment-announcement.css';

const fields: { key: keyof RecruitmentAnnouncementFields; label: string; placeholder: string }[] = [
  { key: 'material1', label: '즉시 공개 자료', placeholder: '예: AI 광고 영상 샘플북' },
  { key: 'material2', label: '두 번째 자료', placeholder: '예: AI 직원 팀 설계도' },
  { key: 'material2Date', label: '두 번째 자료 공개일', placeholder: '예: 19일' },
  { key: 'material3', label: '세 번째 자료', placeholder: '예: AI 작업별 선택 가이드' },
  { key: 'material3Date', label: '세 번째 자료 공개일', placeholder: '예: 26일' },
  { key: 'materialsUrl', label: '자료 받는 링크', placeholder: 'https://...' },
  { key: 'liveDate', label: '라이브 날짜', placeholder: '예: 9/28 (월)' },
  { key: 'liveTime', label: '라이브 시간', placeholder: '예: 오후 9시' },
  { key: 'bonus1', label: '추가 혜택 1', placeholder: '예: AI 활용 리포트' },
  { key: 'bonus2', label: '추가 혜택 2', placeholder: '예: 세팅 가이드' },
  { key: 'bonus3', label: '추가 혜택 3', placeholder: '예: 스킬 자료집' },
  { key: 'passwordUrl', label: '비밀번호 링크', placeholder: 'https://...' },
];

// A heading like [7기 안내] is valid text. Only the template's unfilled fields block completion.
const placeholders = recruitmentAnnouncement({ ...emptyRecruitmentAnnouncement, liveTime: '' }).match(/\[[^\]\n]+\]/g) ?? [];

export function RecruitmentAnnouncement({ initialPeriod }: { initialPeriod?: string }) {
  const osOrigin = 'https://brandyaction-os.vercel.app';
  const [notice, setNotice] = useState('');
  const [linked, setLinked] = useState(() => Boolean(typeof window !== 'undefined' && location.origin === 'https://brandyaction-edu.com' && window.opener && location.hash === '#process-announcement' && initialPeriod));
  useEffect(() => {
    if (
      location.origin !== 'https://brandyaction-edu.com' ||
      !window.opener ||
      location.hash !== '#process-announcement' ||
      !initialPeriod
    )
      return;
    const onComplete = (event: MessageEvent) => {
      if (
        event.origin !== osOrigin ||
        !window.opener ||
        event.source !== window.opener ||
        event.data?.type !== 'os-announcement-completed' ||
        event.data.period !== initialPeriod
      )
        return;
      setLinked(false);
      setNotice('공지를 저장하고 공정판의 업무를 완료했습니다. 카톡방에는 발송되지 않았습니다.');
    };
    window.addEventListener('message', onComplete);
    return () => window.removeEventListener('message', onComplete);
  }, [initialPeriod]);
  const [period, setPeriod] = useState(initialPeriod || '');
  const [previous, setPrevious] = useState('');
  const [version, setVersion] = useState<number | null>(null);
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gate = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<RecruitmentAnnouncementFields>(emptyRecruitmentAnnouncement);
  const preview = edited ?? recruitmentAnnouncement(draft);
  const incomplete = edited === null ? incompleteRecruitmentAnnouncement(draft) : placeholders.some((field) => preview.includes(field));
  async function request(mode: 'open' | 'import' | 'save') {
    if (gate.current) return;
    if (mode !== 'save' && dirty && !window.confirm('작성 중인 공지를 불러온 문구로 바꿀까요?')) return;
    gate.current = true;
    setBusy(true);
    setNotice('');
    try {
      const dest = recruitmentPeriod(period);
      const key = mode === 'import' ? recruitmentPeriod(previous) : dest;
      if (mode === 'import' && dest === key) throw new Error('다른 모집 코드를 입력해 주세요.');
      const url = '/api/conversion/announcements';
      const res =
        mode === 'save'
          ? await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ period: key, body: preview, expected_version: version }),
            })
          : await fetch(url + '?period=' + encodeURIComponent(key), { cache: 'no-store' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '공지를 확인할 수 없습니다.');
      const row = result.draft;
      if (row && (row.period_id !== key || typeof row.body !== 'string' || !Number.isInteger(row.version)))
        throw new Error('불러온 모집 정보를 확인해 주세요.');
      if (mode === 'import' && !row) throw new Error('해당 모집에 저장된 공지가 없습니다.');
      if (mode === 'save' && !row) throw new Error('저장 결과를 확인해 주세요.');
      if (mode !== 'import') setVersion(row?.version ?? 0);
      if (mode !== 'save') {
        setEdited(row?.body ?? null);
        setDraft(emptyRecruitmentAnnouncement);
      }
      setDirty(mode === 'import');
      setNotice(
        mode === 'save'
          ? dest + ' 공지를 저장했습니다. 발송하지 않았습니다.'
          : mode === 'import'
            ? '지난 공지를 가져왔습니다. 날짜와 링크를 바꾸고 현재 모집에 저장하세요.'
            : row
              ? '저장된 공지를 불러왔습니다.'
              : '새 모집입니다. 공지를 작성하고 저장하세요.',
      );
      if (mode === 'save' && linked && dest === initialPeriod && !incomplete) {
        setNotice('공지를 저장했습니다. 공정판에서 업무 완료 여부를 확인하세요.');
        window.opener?.postMessage(
          { type: 'edu-announcement-saved', period: dest, version: row.version },
          osOrigin,
        );
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '공지를 확인할 수 없습니다.');
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(preview);
      setNotice(
        incomplete
          ? '빈칸이 포함된 공지를 복사했습니다. 발송 전에 대괄호 부분을 채워 주세요.'
          : '완성된 공지를 복사했습니다. 카톡방에 붙여넣기 전에 내용을 확인해 주세요.',
      );
    } catch {
      setNotice('복사가 안 되면 아래 문안을 직접 선택해 복사해 주세요.');
    }
  }
  return (
    <AdminSection
      className="recruitment-announcement"
      title="카톡방 공지 만들기"
      description="공지를 저장할 모집 코드를 먼저 열어 주세요. 저장해도 카톡방에 발송되지 않습니다."
      bordered
    >
      {linked && <p>공정판과 연결된 공지입니다. 빈칸 없이 저장하면 열어 둔 업무를 완료합니다.</p>}
      <div className="recruitment-announcement-actions">
        <AdminInput
          label="공지 모집 코드"
          placeholder="예: moonshot-7"
          value={period}
          disabled={busy || linked}
          onChange={(e) => {
            setPeriod(e.target.value);
            setVersion(null);
            setNotice('');
          }}
        />
        <AdminButton disabled={busy || !period} onClick={() => void request('open')}>
          공지 열기
        </AdminButton>
        {version !== null && (
          <>
            <AdminInput
              label="지난 모집 코드"
              placeholder="예: moonshot-6"
              disabled={busy}
              value={previous}
              onChange={(e) => setPrevious(e.target.value)}
            />
            <AdminButton disabled={busy || !previous} onClick={() => void request('import')}>
              지난 기수 공지 불러오기
            </AdminButton>
          </>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {edited === null ? (
        <div className="recruitment-announcement-fields">
          {fields.map((field) => (
            <AdminInput
              key={field.key}
              label={field.label}
              placeholder={field.placeholder}
              disabled={busy}
              value={draft[field.key]}
              onChange={(event) => {
                setDirty(true);
                setDraft((current) => ({ ...current, [field.key]: event.target.value }));
                setNotice('');
              }}
            />
          ))}
        </div>
      ) : (
        <p>
          문안 전체를 직접 편집 중입니다.{' '}
          <AdminButton
            disabled={busy}
            onClick={() => {
              if (window.confirm('직접 편집한 내용을 입력 양식으로 바꿀까요?')) {
                setEdited(null);
                setDirty(true);
                setNotice('');
              }
            }}
          >
            입력 양식으로 전환
          </AdminButton>
        </p>
      )}
      <label className="recruitment-announcement-preview">
        복사할 공지 미리보기
        <textarea
          disabled={busy}
          maxLength={6000}
          value={preview}
          rows={14}
          onChange={(event) => {
            setEdited(event.target.value);
            setDirty(true);
            setNotice('');
          }}
        />
      </label>
      <div className="recruitment-announcement-actions">
        <AdminButton
          tone="primary"
          disabled={busy || version === null || !preview.trim() || !dirty}
          onClick={() => void request('save')}
        >
          {version === null ? '공지 저장' : period + ' 공지 저장'}
        </AdminButton>
        <AdminButton disabled={busy || !preview.trim()} onClick={() => void copy()}>
          {incomplete ? '빈칸 포함 공지 복사' : '완성된 공지 복사'}
        </AdminButton>
        <span>
          {dirty
            ? '저장하지 않은 변경이 있습니다.'
            : version
              ? '저장본 v' + version
              : '문안 전체를 자유롭게 고칠 수 있습니다.'}
        </span>
      </div>
    </AdminSection>
  );
}
