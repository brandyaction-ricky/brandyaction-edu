'use client';
import { useCurriculumConfirm } from './use-curriculum-confirm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Row } from '@/lib/platform';
import { noticeKindLabels, type ManagedNotice } from '@/lib/curriculum-outline-notice';
import { outlineArrangement, outlineMove } from '@/lib/outline-arrangement';
import { LessonAuthorHistory } from './lesson-author-history';
import { useNoticeAuthor } from './use-notice-author';
import { NoticeBodyField } from './notice-body-field';
import { noticeFromLesson } from '@/lib/outline-notice-body';
import { useReorderDrag } from './reorder-drag';
import { useReviewRead } from './use-review-read';

type Options = {
  actorId?: string;
  course: string; weeks: Row[]; lessons: Row[]; cohorts: Row[]; disabled: boolean;
  guard: (run: () => void) => void; refresh: () => Promise<void>;
};
export function useOutlineArrangement({ actorId, course, weeks, lessons, cohorts, disabled, guard, refresh }: Options) {
  const { ask, confirmation } = useCurriculumConfirm();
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
  async function deleteNotice(notice: ManagedNotice) {
    if (!cohort || lock.current || !notice.version) return false;
    const message = [notice.title, notice.published && '학생에게 보이는 글입니다.', '이 글을 삭제할까요?'].filter(Boolean).join('\n');
    if (!await ask({ title: '목차 글 삭제', message, confirmLabel: '삭제', destructive: true }) || lock.current) return false;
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
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '연결을 확인해 주세요.');
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function noticeRows(id: string, before: boolean) {
    return notices.filter(n=>(n.week_id===id || n.lesson_id===id) && (n.placement==='before')===before).map(n=>
      <li key={n.id} {...drag.row(n.id)} className={'outline-placement-notice '+(drag.overId===n.id?'reorder-item-over':'')}>
        {drag.handle(n.id,n.title)}<button type="button" className="studio-lesson-link" disabled={busy || !!draft} onClick={()=>editNotice(n)}>
          <span><small>{n.kind==='required'?'필독글':noticeKindLabels[n.kind]} · {n.published?'공개':'비공개'}</small><b>{n.title || '제목 없는 초안'}</b></span>
        </button>
        <div className="row"><button type="button" className="btn small danger notice-delete"
          aria-label={n.title+' 삭제'} disabled={blocked || !!draft} onClick={()=>void deleteNotice(n)}>삭제</button></div>
      </li>);
  }
  const weekId = draft?.week_id ?? lessons.find(lesson => lesson.id === draft?.lesson_id)?.week_id;
  const week = weeks.find(item => item.id === weekId);
  return { drag, noticeRows,
    toolbar: <div className="outline-placement-toolbar">
    {confirmation}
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
    editor: draft && <NoticeForm course={course} key={draft.id} scope={['edu-notice-draft-v1',actorId,course,cohort].join(':')} cohortId={cohort} weekLabel={week ? String(week.week_number) + '주차' : ''} draft={draft} busy={busy} cohort={String(cohorts.find(c=>c.id===cohort)?.name || '')}
      sources={lessons.filter(l=>l.week_id===weekId)} importSource={id=>{
        const targetWeek=draft.week_id || String(lessons.find(l=>l.id===draft.lesson_id)?.week_id || '');
        if(targetWeek)void importLesson(id,targetWeek);
      }} status={status} close={(message)=>{setDraft(null);list.retry();setStatus(message || '');}}
      remove={deleteNotice}/>,
  };
}
function NoticeForm({draft:initial,busy:saving,course,cohortId,scope,cohort,weekLabel,status,close,remove,sources,importSource}:{
  remove:(notice:ManagedNotice)=>Promise<boolean>;course:string;weekLabel:string;sources:Row[];importSource:(id:string)=>void;
  draft:ManagedNotice;busy:boolean;cohort:string;cohortId:string;scope:string;status:string;close:(message?:string)=>void;
}) {
  const { ask, confirmation } = useCurriculumConfirm();
  const author=useNoticeAuthor(initial,scope,cohortId);
  const {draft,change}=author;
  const [uploading,setUploading]=useState(false),[loadingHistory,setLoadingHistory]=useState(false);
  const [historyError,setHistoryError]=useState('');
  const busy=saving || uploading || author.pending || loadingHistory;
  const locked=saving || loadingHistory || author.conflicting || author.explicitWrite;
  async function closeEditor(){
    if(!author.offlineError || await ask({ title: '저장하지 못한 내용', message: '이 기기에 저장하지 못한 내용이 있습니다. 창을 닫을까요?', confirmLabel: '닫기', destructive: true }))close();
  }
  const changeBody = useCallback((body: string) => change({body}), [change]);
  async function restore(revision:string) {
    setLoadingHistory(true);setHistoryError('');
    try {
      if(author.dirty() && !await author.save('autosave'))return;
      const q=new URLSearchParams({cohort:cohortId,notice:draft.id,version:revision});
      const res=await fetch('/api/admin/outline-notices?'+q,{cache:'no-store'});
      const data=await res.json();
      if(!res.ok)throw Error(data.error || '기록을 불러오지 못했습니다.');
      author.loadContent({title:data.title,kind:data.kind,body:data.body});
    } catch(e){setHistoryError(e instanceof Error?e.message:'기록을 확인해 주세요.');}
    finally{setLoadingHistory(false);}
  }
  async function publish() {
    if(await author.save('publish'))close(noticeKindLabels[draft.kind]+' 페이지를 발행했습니다.');
  }
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return ()=>el?.close();},[]);
  return <dialog ref={ref} className="studio-control-dialog outline-placement-editor" aria-label="목차 글 작성" onCancel={e=>{e.preventDefault();if(!busy)closeEditor();}}>
    {confirmation}
    <div className="notice-compose-layout">
      <header className="notice-compose-head">
        <div><p>{[cohort, weekLabel].filter(Boolean).join(' · ')}</p>
          <h2>{draft.version ? '목차 글 수정' : '목차 글 쓰기'}</h2></div>
        <button className="btn notice-compose-close" type="button" aria-label="닫기" disabled={busy} onClick={closeEditor}><X aria-hidden="true" size={20}/></button>
      </header>
      <div className="notice-compose-fields">
        {draft.independent && <fieldset className="notice-kind-choice">
          <legend>페이지 종류</legend>
          <div className="notice-kind-options">
          {(Object.keys(noticeKindLabels) as ManagedNotice['kind'][]).filter(kind => kind !== 'notice' || draft.kind === 'notice').map(kind =>
            <label key={kind}><input type="radio" name="noticeKind" checked={draft.kind === kind} disabled={busy || author.conflicting}
              onChange={() => change({kind})}/><span>{noticeKindLabels[kind]}</span></label>)}
          </div>
        </fieldset>}
        <p className="notice-scope-hint">{draft.independent || draft.week_id ? '주차가 공개되면 읽을 수 있습니다.' : '연결된 수업이 열리면 읽을 수 있습니다.'} 일차와 완료율은 그대로입니다.</p>
        <p>변경 내용은 자동저장됩니다. 학생 화면은 발행할 때 바뀝니다.</p>
        <label>제목<input disabled={locked} required autoFocus maxLength={160} value={draft.title} onChange={e=>change({title:e.target.value})}/></label>
        <NoticeBodyField key={author.bodyKey} disabled={locked} pending={setUploading} course={course} value={draft.body} change={changeBody}/>
        {!draft.version && sources.length>0 && <label>기존 원고 가져오기<select disabled={busy} value="" onChange={async e => {
          const id = e.target.value;
          if (id && (!(draft.title || draft.body) || await ask({ title: '기존 원고 가져오기', message: '작성 중인 내용을 선택한 수업 원고로 바꿀까요?', confirmLabel: '교체', destructive: true }))) importSource(id);
        }}>
          <option value="">이 주차에서 작성한 수업 선택</option>
          {sources.map(s=><option key={s.id} value={s.id}>{String(s.title)}</option>)}
        </select></label>}
      {draft.source_lesson_id && !draft.version && <p>저장된 원본 수업을 가져왔습니다. 발행하면 이 기수에 페이지가 추가되고 원본 수업은 보관됩니다.</p>}
        <details><summary>저장 메모 남기기 (선택)</summary><label>이번 수정 메모<input maxLength={160} disabled={locked} value={author.note} onChange={e=>author.changeNote(e.target.value)}/></label></details>
        {draft.version>0 && <LessonAuthorHistory lessonId={draft.id} noticeContext={cohortId} revision={String(draft.version)} disabled={busy || author.conflicting} onRestore={restore}/>}
        {historyError && <p role="alert">{historyError}</p>}
        {draft.published && <button className="btn small" type="button" disabled={busy || author.conflicting} onClick={async()=>{
          if(await ask({ title: '목차 글 비공개', message: '이 글을 학생 목차에서 숨길까요?', confirmLabel: '비공개로 전환' }) && await author.save('hide'))close('비공개로 전환했습니다.');
        }}>비공개로 전환</button>}
      </div>
      <footer className="notice-compose-actions">
        {(status || author.message) && <p role="status">{status || author.message}</p>}
        {author.offlineError && <p role="alert">이 기기에 원고를 보관하지 못했습니다. 창을 닫기 전에 지금 저장을 눌러 주세요.</p>}
        {author.conflicting && <p role="alert">다른 저장 기록이 있습니다. 창을 닫았다가 글을 다시 열어 최신 내용과 기기 원고를 확인해 주세요.
          {author.recover && <button className="btn small" type="button" onClick={author.recover}>기기 원고 불러오기</button>}</p>}
        {draft.version>0 && <button className="btn danger notice-delete" type="button" disabled={busy} onClick={async()=>{if(await remove(draft))author.forget();}}>삭제</button>}
        <button className="btn" type="button" disabled={busy || author.conflicting || !(draft.title || draft.body)} onClick={()=>void author.save('manual')}>지금 저장</button>
        <button type="button" className="btn primary" disabled={busy || author.conflicting || !draft.title.trim() || !draft.body.trim()} onClick={publish}>{draft.published?'학생 화면에 반영':'발행'}</button>
      </footer>
    </div></dialog>;
}
