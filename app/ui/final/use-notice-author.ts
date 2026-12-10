'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import type {ManagedNotice} from '@/lib/curriculum-outline-notice';
import {isBlockEditorDocument} from '@/lib/learning-editor-draft';
import {NOTICE_BLOCK_PREFIX} from '@/lib/notice-block-document';

type Action = 'manual'|'autosave'|'publish'|'hide';
type Content = Pick<ManagedNotice,'title'|'kind'|'body'>;
type Backup = {draft:ManagedNotice; note:string};
type Receipt = {id:string;version:number;published:boolean};
type Write = {draft:ManagedNotice;action:Action;requestId:string;note:string};

const contentKey = (d:Content)=>JSON.stringify([d.kind,d.title,d.body]);
function readBackup(key:string):Backup|null {
  try {
    const b=JSON.parse(localStorage.getItem(key) || 'null');
    if (!b?.draft || typeof b.draft.id!=='string' || typeof b.draft.title!=='string' ||
        typeof b.draft.body!=='string' || !['notice','required','appendix'].includes(b.draft.kind) ||
        !Number.isSafeInteger(b.draft.version) || typeof b.note!=='string') return null;
    if (b.draft.body.startsWith(NOTICE_BLOCK_PREFIX) &&
        !isBlockEditorDocument(JSON.parse(b.draft.body.slice(NOTICE_BLOCK_PREFIX.length)))) return null;
    return b;
  } catch {return null;}
}

export function useNoticeAuthor(initial:ManagedNotice, scope:string, cohort:string) {
  const newKey=scope+':new:'+String(initial.week_id || initial.lesson_id);
  const [backup]=useState(()=>{
    if (initial.version) return readBackup(scope+':'+initial.id);
    if (initial.source_lesson_id) return null;
    try {
      const unsavedId=localStorage.getItem(newKey);
      return unsavedId ? readBackup(scope+':'+unsavedId) : null;
    } catch { return null; }
  });
  const [draft,setDraft]=useState<ManagedNotice>(()=> {
    if (!backup || (initial.version && backup.draft.id!==initial.id)) return initial;
    if (!initial.version) return backup.draft;
    return initial.version===backup.draft.version ? {...initial,title:backup.draft.title,kind:backup.draft.kind,body:backup.draft.body} : initial;
  });
  const [conflicting,setConflicting]=useState(!!backup && !!initial.version &&
    backup.draft.version!==initial.version && contentKey(backup.draft)!==contentKey(initial));
  const [note,setNote]=useState(backup?.note || '');
  const [message,setMessage]=useState(backup?'이 기기의 임시저장 내용을 확인하세요.':'');
  const [pending,setPending]=useState(false),[offlineError,setOfflineError]=useState(false);
  const [bodyKey,setBodyKey]=useState(0);
  const current=useRef(draft),memo=useRef(note),ack=useRef(contentKey(initial));
  const inFlight=useRef(false),retry=useRef<Write|null>(null),mounted=useRef(true);
  const failedContent=useRef<string|null>(null);
  const [explicitWrite,setExplicitWrite]=useState(false);
  const draftKey=scope+':'+draft.id;
  const [initialLocal]=useState(()=>{
    try {return localStorage.getItem(draftKey);} catch {return null;}
  });
  const stored=useRef(initialLocal);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const storeLocal=useCallback((d:ManagedNotice,n:string)=>{
    try {
      const b=JSON.stringify({draft:d,note:n});
      if(localStorage.getItem(draftKey)!==stored.current) throw Error('다른 창에 임시저장된 원고가 있습니다.');
      localStorage.setItem(draftKey,b);stored.current=b;
      if (!initial.version && !d.version) localStorage.setItem(newKey,d.id);
      if (mounted.current) setOfflineError(false);
    } catch {if(mounted.current)setOfflineError(true);}
  },[draftKey,newKey,initial.version,stored]);
  function forget() {
    try {
      if(localStorage.getItem(draftKey)!==stored.current)return;
      localStorage.removeItem(draftKey);stored.current=null;
      if (localStorage.getItem(newKey)===current.current.id) localStorage.removeItem(newKey);
    } catch {/* A blocked storage is already reported by storeLocal. */}
  }
  const change=useCallback((patch:Partial<Content>)=>{
    const updated={...current.current,...patch};
    if(contentKey(updated)===contentKey(current.current))return;
    failedContent.current=null;
    current.current=updated;setDraft(updated);storeLocal(updated,memo.current);
  },[storeLocal]);
  function changeNote(value:string){memo.current=value;setNote(value);storeLocal(current.current,value);}
  async function submit(write:Write) {
    const res=await fetch('/api/admin/outline-notices',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...write.draft,cohort,action:write.action,requestId:write.requestId,note:write.note,
        published:write.action==='publish'||(write.action!=='hide'&&write.draft.published)})});
    const data=await res.json();
    if(!res.ok) {
      if(res.status<500)retry.current=null;
      if(res.status===409 && mounted.current)setConflicting(true);
      throw Error(data.error || '초안을 저장하지 못했습니다.');
    }
    const receipt:Receipt=data;
    if(receipt.id!==write.draft.id || !Number.isSafeInteger(receipt.version) || receipt.version<=write.draft.version || typeof receipt.published!=='boolean')throw Error('저장 결과를 확인하지 못했습니다.');
    retry.current=null;
    const updated={...current.current,version:receipt.version,published:receipt.published};
    current.current=updated;
    ack.current=contentKey(write.draft);
    if(mounted.current)setDraft(updated);
    if(write.action!=='autosave' && memo.current===write.note){memo.current='';if(mounted.current)setNote('');}
    if(contentKey(updated)===ack.current && !memo.current)forget();
    else storeLocal(updated,memo.current);
  }
  async function save(action:Action) {
    if(inFlight.current || conflicting)return false;
    inFlight.current=true;setPending(true);setExplicitWrite(action!=='autosave');
    try {
      const prior=retry.current;
      const recoveredAction=prior && prior.action===action && contentKey(prior.draft)===contentKey(current.current) && prior.note===memo.current;
      if(prior)await submit(prior);
      if(!recoveredAction && (action!=='autosave' || contentKey(current.current)!==ack.current)){
        const write={draft:current.current,action,requestId:crypto.randomUUID(),note:action==='autosave'?'':memo.current};
        retry.current=write;
        await submit(write);
      }
      if(mounted.current)setMessage(action==='autosave'?'초안이 자동저장됐습니다.':'저장했습니다.');
      return true;
    }catch(err){failedContent.current=contentKey(current.current);if(mounted.current)setMessage(err instanceof TypeError?'연결이 끊겨 서버에 저장하지 못했습니다. 연결되면 다시 저장합니다.':err instanceof Error?err.message:'연결을 확인한 뒤 다시 저장해 주세요.');return false;}
    finally{inFlight.current=false;if(mounted.current){setPending(false);setExplicitWrite(false);}}
  }
  const saver=useRef(save);
  useEffect(()=>{saver.current=save;});
  useEffect(()=>{
    if(conflicting || pending || contentKey(draft)===ack.current || failedContent.current===contentKey(draft))return;
    const timer=setTimeout(()=>void saver.current('autosave'),1200);
    return ()=>clearTimeout(timer);
  },[draft,pending,conflicting]);
  useEffect(()=>{
    const online=()=>{if(contentKey(current.current)!==ack.current || retry.current)void saver.current('autosave');};
    window.addEventListener('online',online);return ()=>window.removeEventListener('online',online);
  },[]);
  function loadContent(content:Content){change(content);setBodyKey(key=>key+1);}
  function recover() {
    if(!backup)return;
    loadContent({title:backup.draft.title,kind:backup.draft.kind,body:backup.draft.body});
    setConflicting(false);setMessage('기기 원고를 불러왔습니다. 내용을 확인해 주세요.');
  }
  function dirty(){return contentKey(current.current)!==ack.current;}
  return {draft,change,note,changeNote,message,pending,save,bodyKey,loadContent,conflicting,dirty,forget,
    recover:backup && initial.version!==backup.draft.version ? recover : null,offlineError,explicitWrite};
}
