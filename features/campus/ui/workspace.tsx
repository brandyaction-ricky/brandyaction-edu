'use client';
import dynamic from 'next/dynamic';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {selectedOfficeOpen} from '../contracts';
import {validSection,withCampusReturn,requestedEnrollment} from './navigation';
import {ArrowLeft,Maximize,Minimize,Orbit,ChartNoAxesCombined,Users,BriefcaseBusiness,LifeBuoy,Bot,NotebookPen} from 'lucide-react';
import type {CampusSnapshot} from '../contracts';
import {CampusFrame,LearnerDashboard} from './dashboard';
import {LessonTaskPanel} from './lesson-task-panel';
import {createEduBridge,type EduBridge,type BridgeState} from '@/public/campus/edu-bridge.mjs';
const BusinessPanel=dynamic(()=>import('../business/panel').then(m=>m.BusinessPanel),{loading:()=> <p role="status">화면을 열고 있어요.</p>});
const CommunityPanel=dynamic(()=>import('../community/panel').then(m=>m.CommunityPanel),{loading:()=> <p role="status">화면을 열고 있어요.</p>});
const SpacePanel=dynamic(()=>import('../space/panel').then(m=>m.SpacePanel),{loading:()=> <p role="status">화면을 열고 있어요.</p>});
import {MiniFocus} from '../space/mini-focus';
import {FocusPanel} from './focus-panel';
const OfficePanel=dynamic(()=>import('../office/panel').then(m=>m.OfficePanel),{loading:()=> <p role="status">화면을 열고 있어요.</p>});
import {WorkspaceSignals} from '../support/signals';
const SupportPanel=dynamic(()=>import('../support/panel').then(m=>m.SupportPanel),{loading:()=> <p role="status">화면을 열고 있어요.</p>});
import type {FocusSession} from '../focus-domain';
import styles from './workspace.module.css';
import {campusDraftState} from './draft-guard';
import {DemoAi} from './demo-ai';
import {CampusWindow} from './campus-window';

const LiveAiPanel=dynamic(()=>import('./live-ai-panel').then(m=>m.LiveAiPanel),{loading:()=> <p role="status">AI 질문 화면을 열고 있어요.</p>});
const sections=[['learning','성장·미션',ChartNoAxesCombined],['space','문샷 공간',Orbit],['community','결과물·의견',Users],['business','내 사업 실행',BriefcaseBusiness],['support','도움·약속',LifeBuoy],['ai','AI 조교·멘토',Bot],['office','내 AI 사무실',BriefcaseBusiness],['journal','실행 수첩',NotebookPen]] as const;
export function CampusWorkspace({snapshot,demo=false,initialSection='learning',spaceFirst=false,onOpen,onSelect,onRefresh,community}:{snapshot:CampusSnapshot;demo?:boolean;initialSection?:string;spaceFirst?:boolean;onOpen:(id:string,mission?:string)=>void;onSelect:(id:string)=>void;onRefresh:()=>void;community?:React.ReactNode}){
 const officeOpen=demo||selectedOfficeOpen(snapshot);
 const allowedSection=useCallback((value:string|null|undefined)=>value==='office'&&!officeOpen?'learning':validSection(value),[officeOpen]);
 const [section,setSection]=useState(allowedSection(initialSection)),[notice,setNotice]=useState('');
 const [immersive,setImmersive]=useState(false),[fullscreen,setFullscreen]=useState(false),[menuOpen,setMenuOpen]=useState(false),[trail,setTrail]=useState<string[]>([]);
 const shell=useRef<HTMLDivElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const currentRoute=useRef('');
 const scopeNavigation=useRef({id:snapshot.selectedEnrollmentId,onSelect});
 useEffect(()=>{scopeNavigation.current={id:snapshot.selectedEnrollmentId,onSelect};},[snapshot.selectedEnrollmentId,onSelect]);
 function writeRoute(value:string,large:boolean,replace=false,enrollment=snapshot.selectedEnrollmentId){const u=new URL(location.href);u.searchParams.set('section',value);if(enrollment)u.searchParams.set('enrollmentId',enrollment);if(large)u.searchParams.set('view','immersive');else u.searchParams.delete('view');const path=u.pathname+u.search+u.hash;history[replace?'replaceState':'pushState'](history.state,'',path);currentRoute.current=path;}
 useEffect(()=>{let mounted=true;queueMicrotask(()=>{if(!mounted)return;const q=new URLSearchParams(location.search);const value=allowedSection(q.get('section')||initialSection);const large=spaceFirst||q.get('view')==='immersive';setSection(value);setVisited(v=>new Set([...v,value]));setImmersive(large);writeRoute(value,large,true);});return()=>{mounted=false;};},[snapshot.selectedEnrollmentId,allowedSection]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const pop=()=>{if(location.pathname+location.search===currentRoute.current)return; // a campus window's own Back entry
 const g=campusDraftState();if(g.locked||(g.dirty&&!window.confirm('저장하지 않은 내용이 있습니다. 이전 화면으로 이동할까요?'))){history.pushState(history.state,'',currentRoute.current);setNotice('작성 중인 화면에 머물렀어요. 저장 후 이동해 주세요.');return;}const q=new URLSearchParams(location.search),value=allowedSection(q.get('section'));const enrollment=requestedEnrollment(location.search);if(enrollment&&enrollment!==scopeNavigation.current.id)scopeNavigation.current.onSelect(enrollment);setSection(value);setVisited(v=>new Set([...v,value]));setImmersive(q.get('view')==='immersive');setMenuOpen(false);setTrail([]);currentRoute.current=location.pathname+location.search;heading.current?.focus();};window.addEventListener('popstate',pop);const change=()=>setFullscreen(document.fullscreenElement===shell.current);document.addEventListener('fullscreenchange',change);return()=>{window.removeEventListener('popstate',pop);document.removeEventListener('fullscreenchange',change);};},[allowedSection]);
 async function toggleFullscreen(){if(document.fullscreenElement===shell.current){await document.exitFullscreen().catch(()=>{});return;}setImmersive(true);writeRoute(section,true,true);try{if(!shell.current?.requestFullscreen)throw Error();await shell.current.requestFullscreen();}catch{setNotice('이 브라우저에서는 주소창을 숨길 수 없어 공간 크게 보기로 열었어요.');}}
 function resize(){const next=!immersive;if(!next&&document.fullscreenElement===shell.current)void document.exitFullscreen().catch(()=>{});setImmersive(next);writeRoute(section,next,true);}

 const [handoff,setHandoff]=useState<{lessonId:string;context:string}|null>(null);
 const [visited,setVisited]=useState(()=>new Set([initialSection]));
 const [requestedLesson,setRequestedLesson]=useState<{id:string;mission?:string}|null>(null);
 function ask(value:{lessonId:string;context:string}){const g=campusDraftState('campus-ai');if(g.locked){setNotice('현재 AI 답변이 끝난 후 새 질문을 넘겨 주세요.');return;}if(g.dirty&&!window.confirm('AI 화면에 작성 중인 질문이 있습니다. 새 질문으로 바꿀까요?'))return;setHandoff(value);navigate('ai');}
 function mayLeaveLesson(){
  const draft=campusDraftState();
  if(draft.locked){setNotice('저장이 끝난 후 이동해 주세요.');return false;}
  return !draft.dirty||window.confirm('저장하지 않은 내용이 있습니다. 내용을 버리고 이동할까요?');
 }
 function open(id:string,mission?:string){
  if(!mayLeaveLesson())return;
  if(spaceFirst&&!demo){setRequestedLesson({id,mission});navigate('learning');return;}
  onOpen(id,mission);
 }
 function refresh(){const g=campusDraftState();if(g.locked){setNotice('저장이 끝난 후 새로고침해 주세요.');return;}if(g.dirty&&!window.confirm('저장하지 않은 내용이 있습니다. 내용을 버리고 새로고침할까요?'))return;onRefresh();}
 function changeScope(id:string){const guard=campusDraftState();if(guard.locked){setNotice('저장이나 답변을 기다리고 있어요. 완료 후 기수를 변경해 주세요.');return;}if(guard.dirty&&!window.confirm('저장하지 않은 작성 내용이 있어요. 내용을 버리고 기수를 변경할까요?'))return;writeRoute(section,immersive,false,id);onSelect(id);}
 function navigate(value:string,back=false){if(value==='office'&&!officeOpen)return;if(!sections.some(s=>s[0]===value))return;if(spaceFirst&&!demo&&section==='learning'&&value!==section){if(!mayLeaveLesson())return;setRequestedLesson(null);}if(!spaceFirst&&section==='space'&&value!=='space'){const g=campusDraftState('campus-space');if(g.locked){setNotice('저장을 마친 후 이동해 주세요.');return;}if(g.dirty&&!window.confirm('저장하지 않은 공간 설정이 있어요. 내용을 버리고 이동할까요?'))return;}if(value===section){setMenuOpen(false);return;}setTrail(old=>back?old.slice(0,-1):[...old,section]);setSection(value);setVisited(old=>new Set([...old,value]));setMenuOpen(false);writeRoute(value,spaceFirst||immersive);setNotice('');requestAnimationFrame(()=>heading.current?.focus());}
 const panels=<>
 <div hidden={section!=='learning'}>{visited.has('learning')&&(spaceFirst ? (section==='learning' && <LessonTaskPanel key={[snapshot.selectedEnrollmentId,requestedLesson?.id,requestedLesson?.mission].join('/')} initialLesson={requestedLesson?.id} initialMission={requestedLesson?.mission} snapshot={snapshot} live={!demo} mayLeave={mayLeaveLesson} onOpen={open} onCompleted={refresh}/>) : <LearnerDashboard snapshot={snapshot} demo={demo} onOpen={open} onSelect={changeScope} onRefresh={refresh}/>)}</div>
 <div hidden={section!=='community'}>{visited.has('community')&&(community||<CommunityPanel key={snapshot.viewer.id+snapshot.selectedEnrollmentId} snapshot={snapshot} demo={demo} onOpen={open}/>)}</div>
 <div hidden={section!=='business'}>{visited.has('business')&&<BusinessPanel key={snapshot.viewer.id+snapshot.selectedEnrollmentId} snapshot={snapshot} demo={demo} onOpenLesson={open} onAsk={ask}/>}</div>
 <div hidden={section!=='support'}>{visited.has('support')&&<SupportPanel key={snapshot.viewer.id+snapshot.selectedEnrollmentId} snapshot={snapshot} demo={demo} onOpen={open} onAsk={ask}/>}</div>
 <div hidden={section!=='ai'}>{visited.has('ai')&&<AiPanel key={snapshot.viewer.id+snapshot.selectedEnrollmentId+(handoff?.context||'')} snapshot={snapshot} demo={demo} handoff={handoff}/>}</div>
 <div hidden={section!=='office'}>{officeOpen&&visited.has('office')&&<OfficePanel active={section==='office'} key={snapshot.viewer.id+snapshot.selectedEnrollmentId} snapshot={snapshot} demo={demo}/>}</div>
 <div hidden={section!=='journal'}>{visited.has('journal')&&<JournalPanel key={snapshot.viewer.id+snapshot.selectedEnrollmentId} snapshot={snapshot} demo={demo} active={section==='journal'} onOpen={id=>open(id)}/>}</div>

 </>;
 return <CampusFrame demo={demo} immersive={spaceFirst||immersive}><div ref={shell} className={`${styles.shell} ${spaceFirst||immersive?styles.immersive:''} ${spaceFirst?styles.spaceFirst:''}`} data-campus-view={spaceFirst||immersive?'immersive':'page'} data-space-first={spaceFirst}>
 <header className={styles.travelBar}><div className={styles.breadcrumb}><button hidden={spaceFirst} aria-label="이전 캠퍼스 화면" disabled={!trail.length} onClick={()=>navigate(trail.at(-1)!,true)}><ArrowLeft size={17}/><span>이전</span></button><button onClick={()=>navigate('space')}>문샷 캠퍼스</button><span hidden={spaceFirst} aria-hidden="true">/</span><h1 hidden={spaceFirst} ref={heading} tabIndex={-1}>{sections.find(s=>s[0]===section)?.[1]}</h1></div><div className={styles.travelActions}>{!spaceFirst&&section!=='space'&&<button onClick={()=>navigate('space')}>← 공간으로 돌아가기</button>}<button hidden={spaceFirst} onClick={resize}>{immersive?'기본 화면':'공간 크게 보기'}</button><button onClick={()=>void toggleFullscreen()} aria-label={fullscreen?'전체화면 종료':'전체화면'}>{fullscreen?<Minimize size={17}/>:<Maximize size={17}/>}<span>{fullscreen?'전체화면 종료':'전체화면'}</span></button><Link hidden={spaceFirst} href={demo?'/':'/my/classes'}>내 클래스</Link><button aria-expanded={menuOpen} aria-controls="campus-destinations" onClick={()=>setMenuOpen(v=>!v)}>{spaceFirst?'내 클래스·기수':'이동 메뉴'}</button></div></header>
 <div className={styles.destinations} id="campus-destinations" hidden={(spaceFirst||immersive)&&!menuOpen}><div className={styles.scope}><strong>문샷 학습 공간</strong><select aria-label="학습 공간 기수" value={snapshot.selectedEnrollmentId||''} onChange={e=>changeScope(e.target.value)}>{snapshot.scopes.map(s=><option key={s.enrollmentId} value={s.enrollmentId}>{s.courseTitle} · {s.cohortName}</option>)}</select></div><nav hidden={spaceFirst} className={styles.nav} aria-label="문샷 기능">{sections.filter(([key])=>officeOpen||key!=='office').map(([key,label,Icon])=><button key={key} aria-current={section===key?'page':undefined} onClick={()=>navigate(key)}><Icon size={17}/>{label}</button>)}</nav>{spaceFirst&&<Link href={demo?'/':'/my/classes'}>내 클래스로 나가기 →</Link>}</div>{!spaceFirst&&<WorkspaceSignals snapshot={snapshot} demo={demo} onNavigate={navigate}/>}{notice&&<p role="status" className={styles.alert}>{notice}</p>}<div className={styles.content}>
 {(spaceFirst||section==='space')&&<SpacePanel snapshot={snapshot} demo={demo} immersive={spaceFirst||immersive} spatial={spaceFirst} blocked={spaceFirst&&(section!=='space'||menuOpen)} onOpenLesson={open} onNavigate={navigate}/>}
 {spaceFirst?<CampusWindow open={section!=='space'} title={section==='learning'?'수업·과제':sections.find(s=>s[0]===section)?.[1]||'문샷 캠퍼스'} onClose={()=>navigate('space')}>{panels}</CampusWindow>:panels}
 </div>{!spaceFirst&&section!=='space'&&<MiniFocus snapshot={snapshot} demo={demo} onReturn={()=>navigate('space')}/>}</div></CampusFrame>;
}
export function AiPanel({snapshot,demo,handoff}:{snapshot:CampusSnapshot;demo:boolean;handoff?:{lessonId:string;context:string}|null}){return demo?<DemoAi snapshot={snapshot} handoff={handoff}/>:<LiveAiPanel snapshot={snapshot} demo={false} handoff={handoff}/>;}

export function JournalPanel({snapshot,demo,active,onOpen}:{snapshot:CampusSnapshot;demo:boolean;active:boolean;onOpen:(lessonId:string)=>void}){
 const [items,setItems]=useState<FocusSession[]>([]),[error,setError]=useState(''),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(false);
 const controller=useRef<AbortController|null>(null),alive=useRef(true),busy=useRef(false),generation=useRef(0);
 async function load(after?:string){if(busy.current)return;busy.current=true;const ticket=++generation.current;setLoading(true);setError('');controller.current?.abort();controller.current=new AbortController();try{if(demo){const raw=localStorage.getItem('moonshot-focus-journal-demo-v1:'+snapshot.viewer.id+':'+snapshot.selectedEnrollmentId);setItems(raw?JSON.parse(raw):[]);setCursor(null);return;}const r=await fetch('/api/campus/journal?enrollmentId='+snapshot.selectedEnrollmentId+(after?'&cursor='+encodeURIComponent(after):''),{cache:'no-store',signal:controller.current.signal});const data=await r.json();if(!r.ok)throw Error(data.error);if(alive.current&&ticket===generation.current){setItems(old=>after?[...old,...data.items]:data.items);setCursor(data.nextCursor);}}catch(e){if(alive.current&&ticket===generation.current&&(e as Error).name!=='AbortError')setError((e as Error).message);}finally{if(ticket===generation.current){busy.current=false;if(alive.current)setLoading(false);}}}
 useEffect(()=>{alive.current=true;void Promise.resolve().then(()=>{if(alive.current&&active)void load();});return()=>{alive.current=false;generation.current++;busy.current=false;controller.current?.abort();};},[active]); // eslint-disable-line react-hooks/exhaustive-deps
 return <section className={styles.journal}><h2>나의 실행 수첩</h2><FocusPanel snapshot={snapshot} demo={demo} onOpen={onOpen} onSaved={()=>void load()}/><div className={styles.journalActions}><h3>지난 기록</h3><button disabled={loading} onClick={()=>void load()}>실행 기록 새로고침</button></div><p>15분 실행이나 집중 타이머를 마무리할 때 남긴 기록이 여기에 모여요.</p>{error&&<p role="alert">{error}</p>}{!items.length&&!loading&&<article><h3>작은 실행부터 기록해 보세요</h3><p>{demo?'체험 화면에서는 이 브라우저에 저장한 기록만 보여요. 위에서 15분 실행을 마무리해 보세요.':'위에서 15분 실행을 마무리하면 기록이 쌓여요.'}</p></article>}{items.map(i=><article key={i.id}><small>{new Date(i.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'})} · {i.status==='finished'?'마무리':'진행 기록'}</small><h3>{i.action_text}</h3><p>{i.result_note}</p><strong>다음 한 걸음</strong><p>{i.next_step||'아직 정하지 않았어요'}</p></article>)}{loading&&<p role="status">기록을 불러오고 있어요.</p>}{cursor&&<button onClick={()=>void load(cursor)} disabled={loading}>이전 실행 더 보기</button>}</section>;
}
export function WorkspaceLive({communityRender}:{communityRender?:(s:CampusSnapshot)=>React.ReactNode}){
 const [state,setState]=useState<BridgeState>({status:'loading',snapshot:null}),[error,setError]=useState('');const bridge=useRef<EduBridge|null>(null),selected=useRef<string|null>(null);
 useEffect(()=>{const b=createEduBridge({onState:setState,navigate:href=>window.location.assign(withCampusReturn(href,location.pathname+location.search))});bridge.current=b;const requested=requestedEnrollment(window.location.search);selected.current=requested;b.load(requested).then(data=>{if(!requested){const first=data.scopes[0]?.enrollmentId;if(first){selected.current=first;return b.load(first);}}}).catch(()=>{});return()=>{b.dispose();bridge.current=null;};},[]);
 function run(p:Promise<unknown>|undefined){setError('');p?.catch(e=>{if(e.name!=='AbortError')setError(e.message);});}
 if(state.status!=='ready')return <CampusFrame><h1>문샷 학습 공간</h1><p role={state.status==='error'?'alert':'status'}>{state.status==='error'?state.message:'나의 수강 기록을 확인하고 있어요.'}</p>{state.status==='error'&&<button onClick={()=>run(bridge.current?.load(selected.current))}>다시 확인</button>}</CampusFrame>;
 const snapshot=state.snapshot as CampusSnapshot;return <>{error&&<p role="alert">{error}</p>}<CampusWorkspace spaceFirst key={snapshot.viewer.id+snapshot.selectedEnrollmentId} initialSection={typeof window!=='undefined'?new URLSearchParams(window.location.search).get('section')||'learning':'learning'} snapshot={snapshot} onSelect={id=>{selected.current=id;run(bridge.current?.load(id));}} onRefresh={()=>run(bridge.current?.load(selected.current))} onOpen={(lesson,mission)=>{if(selected.current)run(mission?bridge.current?.openMission(selected.current,lesson,mission):bridge.current?.openLesson(selected.current,lesson));}} community={communityRender?.(snapshot)}/></>;
}
