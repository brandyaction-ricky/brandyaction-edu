'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AdminPageHeader, AdminLinkButton } from '@/features/admin-ui';
import { api, grades, useRead, message, type Grade, type Payload } from './common';
import s from './forum.module.css';

type Rules = {
  id: string;
  name: string;
  sort_order: number;
  hidden: boolean;
  readers: Grade[];
  writers: Grade[];
  commenters: Grade[];
};
type Settings = {
  boards: Rules[];
  sponsors: { brand: string; starts: string; ends: string; member: string }[];
  reports: { id: string; board: string; post_id: string; title: string; reason: string }[];
  recent: { action: string; actor: string; target: string; created_at: string }[];
};
const actions: Record<string, string> = {
  add: '게시판 추가',
  settings: '접근 권한·표시 설정',
  attend: '참석 등록',
  unattend: '참석 해제',
  sponsor: '협찬사 등록·변경',
  revoke: '협찬사 해제',
  resolve: '신고 처리',
  hide: '글 숨김',
  restore: '숨김 해제',
  pin: '공지 고정 변경',
  publish: '협찬 승인',
  move: '게시판 이동',
  hideComment: '댓글 숨김',
};
const scopes = { readers: '보기', writers: '쓰기', commenters: '댓글' };
type Scope = keyof typeof scopes;
function fixed(board: string, grade: Grade, scope: Scope) {
  if (scope === 'readers' && grade === 'admin') return true;
  if (board === 'questions')
    return grade === 'free' || grade === 'sponsor' || (scope === 'writers' && grade !== 'paid');
  if (grade === 'sponsor' && board !== 'sponsor')
    return scope !== 'readers' || !['notice', 'meetup'].includes(board);
  if (scope !== 'writers') return false;
  return (
    (board === 'meetup' && grade !== 'paid') ||
    (board === 'sponsor' && grade !== 'admin' && grade !== 'sponsor')
  );
}
function Permissions({ board: b }: { board: Rules }) {
  const [rules, update] = useState(b);
  function toggle(scope: Scope, grade: Grade, checked: boolean) {
    const next = { ...rules };
    for (const k of Object.keys(scopes) as Scope[]) {
      if (k === scope || (!checked && scope === 'readers'))
        next[k] = checked ? [...rules[k], grade] : rules[k].filter((g) => g !== grade);
    }
    update(next);
  }
  return (
    <>
      <div className={s.row}>
        <label>
          표시 순서
          <input name="sort_order" type="number" min="0" max="9999" required defaultValue={b.sort_order} />
        </label>
        <label className={s.check}>
          <input name="hidden" type="checkbox" defaultChecked={b.hidden} />
          게시판 숨기기
        </label>
      </div>
      {(Object.keys(grades) as Grade[]).map((grade) => (
        <div className={s.perms} key={grade}>
          <b>{grades[grade]}</b>
          {(Object.keys(scopes) as Scope[]).map((scope) => {
            const checked = rules[scope].includes(grade);
            const locked =
              fixed(b.id, grade, scope) || (scope !== 'readers' && !rules.readers.includes(grade));
            return (
              <label className={s.check} key={scope}>
                {locked && checked && <input type="hidden" name={scope} value={grade} />}
                <input
                  type="checkbox"
                  name={scope}
                  aria-label={grades[grade] + ' ' + scopes[scope]}
                  value={grade}
                  checked={checked}
                  disabled={locked}
                  onChange={(e) => toggle(scope, grade, e.target.checked)}
                />
                {scopes[scope]}
              </label>
            );
          })}
        </div>
      ))}
    </>
  );
}
export function CommunityAdmin() {
  const settings = useRead<Settings>('?mode=admin');
  const data = settings.data;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ error: false, text: '' });
  async function send(payload: Payload) {
    if (busy) return;
    setBusy(true);
    try {
      await api('', payload);
      setStatus({ error: false, text: '저장했습니다.' });
      settings.retry();
    } catch (error) {
      setStatus({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }
  function save(action: string, board?: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void send({
        action,
        board,
        ...Object.fromEntries(form),
        ...(action === 'settings'
          ? {
              readers: form.getAll('readers'),
              writers: form.getAll('writers'),
              commenters: form.getAll('commenters'),
              hidden: form.has('hidden'),
            }
          : {}),
      });
    };
  }
  return (
    <main className="edu-admin">
      <div className={s.wrap}>
        <AdminPageHeader
          title="커뮤니티 관리"
          compactActions
          actions={
            <>
              <AdminLinkButton href="/admin/questions">질문함</AdminLinkButton>
              <AdminLinkButton href="/community">게시판 열기</AdminLinkButton>
            </>
          }
        />
        {status.text && (
          <p role={status.error ? 'alert' : 'status'} className={status.error ? s.error : ''}>
            {status.text}
          </p>
        )}
        {!data ? (
          settings.error ? (
            <p role="alert">
              {settings.error}
              <button onClick={settings.retry}>다시 시도</button>
            </p>
          ) : (
            <p>불러오는 중…</p>
          )
        ) : (
          <fieldset className={s.section} disabled={busy}>
            <div className={s.card}>
              <h2>게시판과 권한</h2>
              <p>숫자가 작을수록 먼저 보여요. 권한을 바꾸려면 게시판 이름을 누르세요.</p>
              {data.boards.map((b) => (
                <details key={b.id} className={s.reply}>
                  <summary>
                    {b.sort_order} · {b.name} {b.hidden ? '(숨김)' : ''}
                  </summary>
                  <form onSubmit={save('settings', b.id)} className={s.section}>
                    <Permissions board={b} />
                    <button className={s.primary}>설정 저장</button>
                  </form>
                </details>
              ))}
              <details>
                <summary>게시판 추가</summary>
                <form className={s.row} onSubmit={save('add')}>
                  <label>
                    게시판 이름
                    <input required name="name" maxLength={32} />
                  </label>
                  <label>
                    순서
                    <input type="number" name="sort_order" required min={0} max={9999} defaultValue={50} />
                  </label>
                  <button>추가</button>
                </form>
              </details>
            </div>
            <div className={s.card}>
              <h2>신고 {data.reports.length}건</h2>
              {data.reports.map((r) => (
                <div key={r.id} className={s.reply}>
                  <Link href={'/community?board=' + r.board + '&post=' + r.post_id}>{r.title}</Link>
                  <p>{r.reason}</p>
                  <button onClick={() => send({ action: 'resolve', report: r.id })}>처리 완료</button>
                </div>
              ))}
              <Link href="/community?board=sponsor">협찬사 소식 검토하기 →</Link>
            </div>
            <details className={s.card}>
              <summary>협찬사 지정 · 기간 관리</summary>
              <p>
                종료일은 한국 시간 기준으로 당일까지 포함해요. 같은 계정을 다시 등록하면 기간과 업체명이
                변경됩니다.
              </p>
              <form className={s.section} onSubmit={save('sponsor')}>
                <label>
                  가입 이메일
                  <input name="email" type="email" required />
                </label>
                <label>
                  업체명
                  <input name="brand" required maxLength={60} />
                </label>
                <div className={s.row}>
                  <label>
                    시작일
                    <input type="date" name="starts" required />
                  </label>
                  <label>
                    종료일
                    <input type="date" name="ends" required />
                  </label>
                  <button className={s.primary}>협찬사 저장</button>
                </div>
              </form>
              {data.sponsors.map((x) => (
                <div className={s.bar} key={x.member}>
                  <span>
                    {x.brand} · {x.starts} ~ {x.ends} · {x.member.slice(0, 8)}
                  </span>
                  <button
                    onClick={() => {
                      if (confirm(x.brand + ' 협찬사 권한을 해제할까요?'))
                        void send({ action: 'revoke', member: x.member });
                    }}
                  >
                    해제
                  </button>
                </div>
              ))}
            </details>
            <details className={s.card}>
              <summary>모임 참석자 관리</summary>
              <form className={s.section} onSubmit={save('attend')}>
                <label>
                  참석자 가입 이메일
                  <input type="email" name="email" required />
                </label>
                <label>
                  모임명과 날짜
                  <input name="meeting" required maxLength={80} placeholder="예) 12월 19일 오프라인 모임" />
                </label>
                <select name="action" aria-label="참석 처리">
                  <option value="attend">참석 등록</option>
                  <option value="unattend">참석 해제</option>
                </select>
                <button className={s.primary}>참석 정보 저장</button>
              </form>
            </details>
            <details className={s.card}>
              <summary>최근 관리 기록</summary>
              {data.recent.map((r, i) => (
                <p className={s.reply} key={i}>
                  {actions[r.action]} · {new Date(r.created_at).toLocaleString('ko-KR')}
                  <br />
                  변경자 {r.actor} · 대상 {r.target}
                </p>
              ))}
            </details>
          </fieldset>
        )}
      </div>
    </main>
  );
}
