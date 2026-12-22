'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Plus, ExternalLink, ChevronDown } from 'lucide-react';
import { AdminButton, AdminCheckbox, AdminInput } from '@/features/admin-ui';
import { replayApi, useReplays } from '@/app/live-feedback/replays/use-replays';
import { replayFields, replayMeta, replayPageSize, replayVideo, type ManagedReplay } from '@/lib/feedback-replays';
import s from './recordings.module.css';

type Edit = ManagedReplay | 'new';
type Mutation = (body: Record<string, unknown>, message: string) => Promise<void>;

function Editor({ edit, save, cancel, busy, error }: {
  edit: Edit; save: Mutation; cancel: () => void; busy: boolean; error: string;
}) {
  const row = edit === 'new' ? null : edit;
  const [published, publish] = useState(row?.published ?? false);
  const [link, setLink] = useState(row?.video_url || '');
  const [invalid, setInvalid] = useState('');
  const video = replayVideo(link.trim());

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const minutes = data.get('hours') || data.get('minutes')
      ? Number(data.get('hours')) * 60 + Number(data.get('minutes')) : null;
    const reviewed = data.has('reviewed');
    const fields = replayFields({ ...Object.fromEntries(data), published, minutes, reviewed });
    if (typeof fields === 'string') { setInvalid(fields); return; }
    setInvalid('');
    void save({ ...fields, action: row ? 'update' : 'create', id: row?.id, revision: row?.revision, reviewed },
      published ? '수강생과 졸업생에게 공개했습니다.' : '비공개로 저장했습니다.');
  }

  return <form onSubmit={submit} onChange={() => setInvalid('')} className={s.form} aria-label={row ? '녹화본 수정' : '녹화본 등록'}>
    <h2>{row ? '녹화본 수정' : '녹화본 등록'}</h2>
    <fieldset disabled={busy} className={s.inputs}>
      <AdminInput label="라이브 날짜" type="date" name="live_date" required defaultValue={row?.live_date} />
      <AdminInput label="제목" name="title" maxLength={120} required defaultValue={row?.title} placeholder="예: 랜딩페이지 첫 화면 피드백" />
      <AdminInput label="주제 (선택)" name="topic" maxLength={200} defaultValue={row?.topic} placeholder="예: 제목 문구와 신청 버튼" />
      <AdminInput label="영상 링크" type="url" name="video_url" required maxLength={2048} value={link} onChange={e => setLink(e.target.value)}
        placeholder="https://" helper={video ? video.provider === '줌' ? '줌 녹화본은 새 창에서 열립니다.' : video.provider + ' 영상이 사이트 안에서 재생됩니다.' : '유튜브, Vimeo 또는 줌 녹화 링크를 넣어 주세요.'} />
      {video && <a className={s.check} target="_blank" rel="noopener noreferrer" href={link.trim()}>원본 영상 확인 <ExternalLink size={15} /></a>}
      <fieldset><legend>재생 시간 (선택)</legend><div className={s.duration}>
        <AdminInput label="시간" labelHidden name="hours" type="number" inputMode="numeric" min="0" max="99" defaultValue={row?.minutes ? Math.floor(row.minutes / 60) : ''} />시간
        <AdminInput label="분" labelHidden name="minutes" type="number" inputMode="numeric" min="0" max="59" defaultValue={row?.minutes ? row.minutes % 60 : ''}/>분
      </div></fieldset>
      <fieldset><legend>공개 상태</legend><div className={s.actions}>
        <label><input type="radio" name="visibility" checked={!published} onChange={() => publish(false)} /> 비공개로 저장</label>
        <label><input type="radio" name="visibility" checked={published} onChange={() => publish(true)} /> 수강생에게 공개</label>
      </div></fieldset>
      {published && <div className={s.confirm}><AdminCheckbox key={link} name="reviewed" aria-required="true" label="신청자가 비공개로 고른 매출·광고비 등이 보이지 않는지 확인했습니다" /></div>}
      {(invalid || error) && <p role="alert">{invalid || error}</p>}
      <div className={s.actions}><AdminButton onClick={cancel}>취소</AdminButton>
        <AdminButton type="submit" variant="primary" loading={busy}>저장하기</AdminButton></div>
    </fieldset>
  </form>;
}

export function Recordings() {
  const { items, error, reload } = useReplays('manage', 'operator');
  const [limit, setLimit] = useState(replayPageSize);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, fail] = useState('');
  const [success, done] = useState('');
  const editor = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  function change(next: Edit | null) {
    setEdit(next);
    fail('');
    done('');
    requestAnimationFrame(() => {
      const target = next ? editor.current : list.current;
      target?.focus({ preventScroll: true });
      if (target && (target.getBoundingClientRect().top < 0 || target.getBoundingClientRect().top > window.innerHeight / 2)) {
        target.scrollIntoView({ block: 'start' });
      }
    });
  }
  const save: Mutation = async (body, message) => {
    if (busy) return;
    setBusy(true);
    done('');
    fail('');
    try {
      const response = await fetch(replayApi, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok || !data.id) {
        if (response.status === 409) reload();
        fail(data.error || '저장하지 못했습니다.');
        return;
      }
      change(null);
      done(message);
      reload();
    } catch { fail('연결이 끊겼습니다. 목록을 확인한 뒤 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };

  if (error) return <p role="alert">{error} <AdminButton onClick={reload}>다시 시도</AdminButton></p>;
  if (!items) return <p role="status">녹화본을 불러오고 있어요.</p>;
  return <div className={s.grid} data-editing={Boolean(edit)}>
    <div ref={list} className={s.list} tabIndex={-1}>
      <div className={s.head}><div><h2>녹화본</h2>
        <p>전체 {items.length}개 · 공개 {items.filter(item => item.published).length}개</p></div>
        <AdminButton variant="primary" disabled={busy || !!edit} onClick={() => change('new')}><Plus size={16}/> 녹화본 등록</AdminButton>
      </div>
      {success && <p className={s.success} role="status">{success}</p>}
      {failure && !edit && <p role="alert">{failure}</p>}
      {!items.length && <p className={s.empty}>등록한 녹화본이 없습니다.</p>}
      {items.slice(0,limit).map(row => <article key={row.id} className={s.row} data-active={edit && edit !== 'new' && edit.id === row.id}>
        <div className={s.head}><h3>{row.title}</h3>
          <span className={s.badge} data-live={row.published}>{row.published ? '공개' : '비공개'}</span></div>
        {row.topic && <p>{row.topic}</p>}
        <p className={s.meta}>{row.live_date.slice(0,4)}년 {replayMeta(row)} · {replayVideo(row.video_url)?.provider}</p>
        <div className={s.actions}>
          <AdminButton disabled={busy || !!edit} onClick={() => change(row)}>수정</AdminButton>
          {row.published && <AdminButton disabled={busy || !!edit} onClick={() => save({ action: 'hide', id: row.id, revision: row.revision }, '비공개로 전환했습니다.')}>비공개로</AdminButton>}
          <AdminButton disabled={busy || !!edit} variant="danger" onClick={() => {
            if (window.confirm('“' + row.title + '” 녹화본을 목록에서 삭제할까요? 원본 영상은 삭제되지 않습니다.')) {
              void save({ action: 'delete', id: row.id, revision: row.revision }, '목록에서 삭제했습니다.');
            }
          }}>삭제</AdminButton>
        </div>
      </article>)}
      {items.length > limit && <AdminButton onClick={() => setLimit(n => n + replayPageSize)}>더 보기 <ChevronDown size={16}/></AdminButton>}
    </div>
    {edit && <div tabIndex={-1} ref={editor} className={s.editor}>
      <Editor edit={edit} save={save} cancel={() => change(null)} busy={busy} error={failure}/>
    </div>}
  </div>;
}
