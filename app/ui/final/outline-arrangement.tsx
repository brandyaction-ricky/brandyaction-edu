'use client';
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Row } from '@/lib/platform';
import { noticeKindLabels, type ManagedNotice } from '@/lib/curriculum-outline-notice';
import { outlineArrangement, outlineMove } from '@/lib/outline-arrangement';
import { NoticeBodyField } from './notice-body-field';
import { noticeFromLesson } from '@/lib/outline-notice-body';
import { useReorderDrag } from './reorder-drag';
import { useReviewRead } from './use-review-read';

type Options = {
  course: string; weeks: Row[]; lessons: Row[]; cohorts: Row[]; disabled: boolean;
  guard: (run: () => void) => void; refresh: () => Promise<void>;
};
export function useOutlineArrangement({ course, weeks, lessons, cohorts, disabled, guard, refresh }: Options) {
  const [chosen, setChosen] = useState('');
  const cohort = cohorts.find(c => c.id === chosen)?.id || (cohorts.length === 1 ? cohorts[0].id : '');
  const list = useReviewRead<{notices: ManagedNotice[]}>(course && cohort ? '/api/admin/outline-notices?cohort='+cohort : '');
  const notices = list.data?.notices || [];
  const order = outlineArrangement(weeks, lessons, notices);
  const ids = weeks.flatMap(w => [w.id,...order[w.id],'end:'+w.id]);
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const [draft,setDraft] = useState<ManagedNotice | null>(null);
  const blocked = disabled || busy || Boolean(cohort && !list.data);
  async function saveMove(id: string,target: string) {
    const change = outlineMove(order,id,target);
    if (!change || lock.current) return;
    lock.current=true; setBusy(true); setStatus('순서 저장 중…');
    let saved = false;
    try {
      const res = await fetch('/api/admin/curriculum-outline-order',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({course,cohort:cohort || null,...change})});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '순서를 저장하지 못했습니다.');
      saved=true; await refresh(); setStatus('새 위치에 저장했습니다.');
    } catch (e) {
      const message = e instanceof Error ? e.message : '연결 상태를 확인해 주세요.';
      setStatus(saved ? '저장은 완료됐습니다. 목차를 새로고침해 주세요.' : message);
      if (!saved) { try { await refresh(); } catch { /* keep the original error */ } }
    } finally { list.retry(); lock.current=false; setBusy(false); }
  }
  async function importLesson(id: string,weekId: string) {
    if (!cohort) {setStatus('먼저 페이지를 표시할 기수를 선택해 주세요.');return;}
    const anchor=lessons.find(l=>l.week_id===weekId);
    if (!lessons.some(l=>l.id===id) || lock.current) return;
    const existing=notices.find(n=>n.source_lesson_id===id);
    if(existing) {
      if (draft) {setStatus('이미 필독글로 등록한 원고입니다. 목차에 있는 필독글을 옮겨 주세요.');return;}
      await saveMove(existing.id,weekId);
      return;
    }
    lock.current=true;setBusy(true);setStatus('저장된 본문을 불러오는 중…');
    try {
      const res=await fetch('/api/admin/lesson-author?lesson='+encodeURIComponent(id),{cache:'no-store'});
      const data=await res.json();
      if(!res.ok) throw new Error(data.error || '저장된 글을 열지 못했습니다.');
      const content=noticeFromLesson(data.payload);
      setDraft({id:crypto.randomUUID(),lesson_id:anchor?.id || null,week_id:anchor ? null : weekId,independent:true,source_lesson_id:id,source_revision:data.revision,
        placement:'before',kind:draft?.kind ?? 'required',published:false,version:0,...content});
      setStatus('');
    } catch(e){setStatus(e instanceof Error?e.message:'원본 수업을 열지 못했습니다.');}
    finally {lock.current=false;setBusy(false);}
  }
  const targets=[...ids,...weeks.map(w=>'write:'+w.id)];
  const drag=useReorderDrag(targets,(from,to)=>guard(()=>{
    const target=targets[to];
    if(target.startsWith('write:')) void importLesson(targets[from],target.slice(6));
    else void saveMove(targets[from],target);
  }),blocked || Boolean(draft), true);
  function editNotice(n: ManagedNotice) { guard(()=>{setStatus('');setDraft({...n});}); }
  async function saveNotice(published: boolean) {
    if (!draft || lock.current || !cohort || !draft.title.trim() || !draft.body.trim()) return;
    lock.current=true;setBusy(true);setStatus('');
    try {
      const res=await fetch('/api/admin/outline-notices',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...draft,published,cohort})});
      const data=await res.json();
      if (!res.ok) throw new Error(data.error || '저장하지 못했습니다.');
      setDraft(null);list.retry();setStatus(published ? noticeKindLabels[draft.kind]+' 페이지를 발행했습니다.' : '비공개로 저장했습니다.');
    } catch(e) {setStatus(e instanceof Error ? e.message : '연결을 확인해 주세요.');}
    finally {lock.current=false;setBusy(false);}
  }
  async function deleteNotice(notice: ManagedNotice) {
    if (!cohort || lock.current || !notice.version) return;
    const message = [notice.title, notice.published && '학생에게 보이는 글입니다.', '이 글을 삭제할까요?'].filter(Boolean).join('\n');
    if (!window.confirm(message)) return;
    lock.current = true;
    setBusy(true);
    setStatus('');
    try {
      const res = await fetch('/api/admin/outline-notices', {
        method: 'DELETE',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({cohort, id:notice.id, version:notice.version}),
      });
      if (!res.ok) {
        if (res.status === 409) list.retry();
        throw new Error((await res.json()).error || '삭제하지 못했습니다.');
      }
      setDraft(null);
      list.retry();
      setStatus('목차에서 글을 삭제했습니다.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '연결을 확인해 주세요.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function noticeRows(id: string, before: boolean) {
    return notices.filter(n=>(n.week_id===id || n.lesson_id===id) && (n.placement==='before')===before).map(n=>
      <li key={n.id} {...drag.row(n.id)} className={'outline-placement-notice '+(drag.overId===n.id?'reorder-item-over':'')}>
        {drag.handle(n.id,n.title)}<button type="button" className="studio-lesson-link" disabled={busy || !!draft} onClick={()=>editNotice(n)}>
          <span><small>{n.kind==='required'?'필독글':noticeKindLabels[n.kind]} · {n.published?'공개':'비공개'}</small><b>{n.title}</b></span>
        </button>
        <div className="row"><button type="button" className="btn small danger notice-delete"
          aria-label={n.title+' 삭제'} disabled={blocked || !!draft} onClick={()=>void deleteNotice(n)}>삭제</button></div>
      </li>);
  }
  const weekId = draft?.week_id ?? lessons.find(lesson => lesson.id === draft?.lesson_id)?.week_id;
  const week = weeks.find(item => item.id === weekId);
  return { drag, noticeRows,
    toolbar: <div className="outline-placement-toolbar">
      <label>페이지를 표시할 기수<select value={cohort} disabled={busy || !!draft} onChange={e=>{setChosen(e.target.value);setStatus('');}}>
        <option value="">{cohorts.length ? '기수 선택' : '연결된 기수 없음'}</option>
        {cohorts.map(c=><option key={c.id} value={c.id}>{String(c.name)}</option>)}</select></label>
      <small>손잡이를 끌거나 방향키로 옮기면 저장됩니다. 수업 순서는 이 커리큘럼을 쓰는 모든 기수에 적용됩니다.</small>
      {list.error && <p role="alert">{list.error} <button type="button" onClick={list.retry}>다시 불러오기</button></p>}
      {status && <p role="status">{status}</p>}
    </div>,
    newNotice: (weekId: string) => {

      return <button {...drag.row('write:'+weekId)} className={'btn small '+(drag.overId==='write:'+weekId?'reorder-item-over':'')} type="button" title="일차에 포함되지 않는 페이지를 추가합니다. 기존 수업 원고도 가져올 수 있습니다." disabled={blocked || !!draft} onClick={()=>{
        if (!cohort) {setStatus('페이지를 표시할 기수를 먼저 선택해 주세요.');return;}
        editNotice({id:crypto.randomUUID(),lesson_id:null,week_id:weekId,independent:true,placement:'before',kind:'required',title:'',body:'',published:false,version:0});
      }}>{drag.draggedId && lessons.some(l=>l.id===drag.draggedId) ? '여기에 놓아 필독글로 발행' : '＋ 필독글·주말 부록 쓰기'}</button>;
    },
    editor: draft && <NoticeForm course={course} key={draft.id} weekLabel={week ? String(week.week_number) + '주차' : ''} draft={draft} busy={busy} cohort={String(cohorts.find(c=>c.id===cohort)?.name || '')}
      sources={lessons.filter(l=>l.week_id===weekId)} importSource={id=>{
        const week=draft.week_id || String(lessons.find(l=>l.id===draft.lesson_id)?.week_id || '');
        if (week && (!(draft.title || draft.body) || window.confirm('작성 중인 내용을 선택한 수업 원고로 바꿀까요?'))) void importLesson(id,week);
      }} status={status} setDraft={setDraft} close={()=>setDraft(null)} save={saveNotice}
      remove={draft.version ? () => void deleteNotice({...draft, title:notices.find(n=>n.id===draft.id)?.title ?? draft.title}) : undefined}/>,
  };
}
function NoticeForm({draft,busy:saving,course,cohort,weekLabel,status,setDraft,close,save,remove,sources,importSource}:{
  remove?:()=>void;course:string;weekLabel:string;sources:Row[];importSource:(id:string)=>void;
  draft:ManagedNotice;busy:boolean;cohort:string;status:string;setDraft:Dispatch<SetStateAction<ManagedNotice|null>>;close:()=>void;save:(publish:boolean)=>void;
}) {
  const [uploading,setUploading]=useState(false);
  const busy=saving || uploading;
  const changeBody = useCallback((body: string) => setDraft(old => old && old.body !== body ? {...old, body} : old), [setDraft]);
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return ()=>el?.close();},[]);
  return <dialog ref={ref} className="studio-control-dialog outline-placement-editor" aria-label="목차 글 작성" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <form onSubmit={e=>{e.preventDefault();if (!busy) save(true);}}>
      <header className="notice-compose-head">
        <div><p>{[cohort, weekLabel].filter(Boolean).join(' · ')}</p>
          <h2>{draft.version ? '목차 글 수정' : '목차 글 쓰기'}</h2></div>
        <button className="btn notice-compose-close" type="button" aria-label="닫기" disabled={busy} onClick={close}><X aria-hidden="true" size={20}/></button>
      </header>
      <div className="notice-compose-fields">
        {draft.independent && <fieldset className="notice-kind-choice">
          <legend>페이지 종류</legend>
          <div className="notice-kind-options">
          {(Object.keys(noticeKindLabels) as ManagedNotice['kind'][]).filter(kind => kind !== 'notice' || draft.kind === 'notice').map(kind =>
            <label key={kind}><input type="radio" name="noticeKind" checked={draft.kind === kind} disabled={busy}
              onChange={() => setDraft({...draft,kind})}/><span>{noticeKindLabels[kind]}</span></label>)}
          </div>
        </fieldset>}
        <p className="notice-scope-hint">{draft.independent || draft.week_id ? '주차가 공개되면 읽을 수 있습니다.' : '연결된 수업이 열리면 읽을 수 있습니다.'} 일차와 완료율은 그대로입니다.</p>
        <label>제목<input required autoFocus maxLength={160} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <NoticeBodyField disabled={saving} pending={setUploading} course={course} value={draft.body} change={changeBody}/>
        {!draft.version && sources.length>0 && <label>기존 원고 가져오기<select disabled={busy} value="" onChange={e=>{if(e.target.value)importSource(e.target.value);}}>
          <option value="">이 주차에서 작성한 수업 선택</option>
          {sources.map(s=><option key={s.id} value={s.id}>{String(s.title)}</option>)}
        </select></label>}
      {draft.source_lesson_id && !draft.version && <p>저장된 원본 수업을 가져왔습니다. 발행하면 이 기수에 페이지가 추가되고 원본 수업은 보관됩니다.</p>}
      </div>
      <footer className="notice-compose-actions">{status && <p role="status">{status}</p>}
        {remove && <button className="btn danger notice-delete" type="button" disabled={busy} onClick={remove}>삭제</button>}
        <button className="btn" type="button" disabled={busy || !draft.title.trim() || !draft.body.trim()} onClick={()=>save(false)}>{draft.published ? '비공개로 전환' : '비공개 저장'}</button>
        <button className="btn primary" disabled={busy || !draft.title.trim() || !draft.body.trim()}>{draft.published?'변경 저장':'발행'}</button></footer>
    </form></dialog>;
}
