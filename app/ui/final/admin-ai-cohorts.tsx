'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { AdminButton, AdminControlRow, AdminInput } from '@/features/admin-ui/components/admin-system';
import './admin-ai-usage.css';
import './admin-ai-cohorts.css';

type Cohort = { id: string; course: string; name: string; enabled: boolean; version: string | null };
const endpoint = '/api/admin/ai-cohorts';
const label = (row: Cohort) => row.course + ' · ' + row.name;

export function AdminAiCohorts() {
  const [open, setOpen] = useState(false);
  return <details className="panel mb24 ai-usage" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="ai-usage-heading">
      <span><strong>기수별 AI 질문 설정</strong><small>수강생의 AI 질문과 멘토의 AI 답변 초안을 함께 켜거나 끕니다.</small></span>
      <ChevronDown size={20} aria-hidden="true" />
    </summary>
    {open && <CohortList />}
  </details>;
}

function CohortList() {
  const [rows, setRows] = useState<Cohort[] | null>(null);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data)) {
          if (!controller.signal.aborted) setError(data?.error || 'AI 질문 설정을 불러오지 못했습니다.');
          return;
        }
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('AI 질문 설정을 불러오지 못했습니다.');
      });
    return () => controller.abort();
  }, [attempt]);

  function reload() {
    setError('');
    setSelected('');
    setSaved('');
    setRows(null);
    setAttempt(n => n + 1);
  }

  async function save(row: Cohort) {
    setSaving(true);
    const enabled = !row.enabled;
    try {
      const response = await fetch(endpoint, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, enabled, version: row.version }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || '저장 결과를 확인하지 못했습니다.');
        return;
      }
      if (data.id !== row.id || data.enabled !== enabled || typeof data.version !== 'string') throw new Error();
      setRows(current => current?.map(item => item.id === row.id ? { ...item, enabled, version: data.version } : item) ?? null);
      setSaved(row.id);
      setSelected('');
    } catch {
      setError('저장 결과를 확인하지 못했습니다. 목록을 다시 불러와 주세요.');
    } finally {
      setSaving(false);
    }
  }

  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = rows?.filter(row => terms.every(term => label(row).toLowerCase().includes(term)));
  return <div className="ai-usage-body ai-cohorts">
    <p>새 기수는 기본으로 꺼져 있습니다. AI를 꺼도 학생은 멘토에게 직접 질문할 수 있습니다.</p>
    {error ? <div role="alert">{error} <AdminButton variant="outline" onClick={reload}>다시 불러오기</AdminButton></div>
      : !matches ? <p role="status">기수 목록을 불러오는 중입니다.</p>
      : <>
        <AdminControlRow className="ai-cohort-tools">
          <AdminInput type="search" label="과정명 또는 기수 검색" labelHidden placeholder="과정명 또는 기수 검색" value={query}
            disabled={saving} onChange={event => { setQuery(event.target.value); setSelected(''); }} />
          <AdminButton variant="outline" onClick={reload} disabled={saving}><RefreshCw size={16} aria-hidden="true" />새로고침</AdminButton>
        </AdminControlRow>
        {!matches.length && <p role="status">{rows?.length ? '검색한 과정이나 기수가 없습니다.' : '설정할 기수가 없습니다.'}</p>}
        {matches.map(row => {
          const action = row.enabled ? '끄기' : '켜기';
          return <section key={row.id} aria-label={label(row)} className="ai-cohort-item">
            <div className="ai-cohort-row">
              <strong>{label(row)}</strong>
              <span className={row.enabled ? 'is-on' : ''}>{row.enabled ? '켜짐' : '꺼짐'}</span>
              <AdminButton variant="outline" disabled={saving} aria-expanded={selected === row.id}
                aria-label={label(row) + ' AI 질문 ' + action}
                onClick={() => { setSaved(''); setSelected(selected === row.id ? '' : row.id); }}>{action}</AdminButton>
            </div>
            {saved === row.id && <p role="status">AI 질문을 {row.enabled ? '켰습니다.' : '껐습니다.'}</p>}
            {selected === row.id && <div className="ai-cohort-confirm">
              <strong>{label(row)} AI 질문을 {row.enabled ? '끌까요?' : '켤까요?'}</strong>
              <p>{row.enabled ? '학생의 AI 질문과 멘토의 AI 초안 생성이 중지됩니다. 기존 대화는 유지됩니다.' : '학생이 AI에 질문하거나 멘토가 AI 초안을 만들면 사용료가 발생합니다.'}</p>
              <div>
                <AdminButton variant="outline" disabled={saving} onClick={() => setSelected('')}>취소</AdminButton>
                <AdminButton variant="primary" disabled={saving} onClick={() => void save(row)}>{saving ? '저장 중…' : 'AI 질문 ' + action}</AdminButton>
              </div>
            </div>}
          </section>;
        })}
      </>}
  </div>;
}
