import {EventFixture} from './event';
import {cohortFiveWelcome} from '../../features/campus/welcome/content';
import {DEFAULT_WELCOME} from '../../features/campus/welcome/content';
import {CampusAnalyticsPanel} from '../../features/campus/analytics/panel';
import {OfficePanel} from '../../features/campus/office/panel';
import {PersonalOffice} from '../../features/campus/office/agents/panel';
import '../../app/ui/final/tokens.css';
import '../../app/ui/final/frontend.css';
import '../../app/ui/final/admin.css';
import '../../app/ui/final/integration.css';
import '../../app/ui/final/learning-editor.css';
import '../../features/admin-ui/styles/admin-system.css';
import React, { useState } from 'react';
import {FourSpacesLive} from '../../features/campus/tour/live';
import {LunarCampus} from '../../features/campus/tour/lunar-campus';
import {FourSpacesPreview} from '../../features/campus/tour/preview';
import {WebinarRoom} from '../../features/campus/webinar/room';
import {WebinarAdmin} from '../../features/campus/webinar/admin';
import {event as webinarEvent} from '../webinar-fixture/data';
import { createRoot } from 'react-dom/client';
import { CampusFrame, LearnerDashboard, AdminDashboard } from '../../features/campus/ui/dashboard';
import { LearnerLive, AdminLive } from '../../features/campus/ui/live';
import { student,admin } from './data';
import {CommunityPanel} from '../../features/campus/community/panel';
import {PersonalArchive} from '../../features/campus/business/archive-panel';
import {BusinessCasesAdminPanel} from '../../features/campus/business/case-panel';
import {SpaceAdminPanel} from '../../features/campus/space/admin-panel';
import {BusinessPanel} from '../../features/campus/business/panel';
import {SupportPanel} from '../../features/campus/support/panel';
import {SupportAdminPanel} from '../../features/campus/support/admin-panel';
import {PublicReview} from '../../features/campus/business/public-review';
import {CampusEntryBar} from '../../features/campus/ui/entry-bar';
import {withCampusReturn} from '../../features/campus/ui/navigation';
import {CampusWorkspace,WorkspaceLive} from '../../features/campus/ui/workspace';
function App(){const [mode,setMode]=useState('student');const [notice,setNotice]=useState('');
if(location.pathname==='/campus-tour-live'||location.pathname==='/campus/workspace'&&new URLSearchParams(location.search).get('tourLive')==='1'){
 const query=new URLSearchParams(location.search);
 const modules = query.get('community') === 'off'
  ? { community: false, focus: true, support: true, business: true } : undefined;
 return <FourSpacesLive operator={query.get('operator')==='1'} studyPresence={query.get('studyPresence')==='1'} modules={modules}/>;
}
if(location.pathname==='/lunar-room-fixture') {
 const seated=new URLSearchParams(location.search).has('seated');
 if(mode==='lobby')return <h1>캠퍼스 문 앞</h1>;
 return <FourSpacesPreview snapshot={student} lobbyEntry="study" seatedEntry={seated} returnToLobby={()=>setMode('lobby')}/>;
}
if(location.pathname==='/campus-analytics')return <CampusAnalyticsPanel/>;
if(location.pathname==='/office'&&new URLSearchParams(location.search).has('api'))return <OfficePanel snapshot={student} demo={false}/>;
if(location.pathname==='/personal-office')return <div style={{padding:24,maxWidth:900,margin:'auto'}}><PersonalOffice enrollmentId={student.selectedEnrollmentId!} demo/></div>;
if(location.pathname==='/welcome-account-preview')return <FourSpacesPreview snapshot={student} review={{room:'welcome',role:'waiting'}} welcome={{settings:cohortFiveWelcome(),resources:[]}}/>;
if(location.pathname==='/welcome-five-preview')return <FourSpacesPreview snapshot={student} review={{room:'welcome'}} welcome={{settings:cohortFiveWelcome(),resources:[]}}/>;
if(location.pathname==='/welcome-preview'){const saved=JSON.parse(localStorage.getItem('moonshot-tour-webinars')||'[]')[0];return <FourSpacesPreview snapshot={student} review={{room:'welcome'}} welcome={{content:saved?.content,settings:saved?.welcome||{...DEFAULT_WELCOME,notices:[{id:'notice-test',title:'첫 수업 준비 안내',body:'수업 전 노트북과 질문 한 가지를 준비해 주세요.\n공지의 두 번째 문단입니다.',url:'https://example.com/guide',linkLabel:'준비 안내 보기',published:true,pinned:true},{id:'hidden',title:'숨긴 공지',body:'비공개',url:'',linkLabel:'',published:false,pinned:false}]},resources:saved?.resources||[{id:'welcome-video',kind:'youtube',title:'지난 라이브 함께 보기',description:'웰컴 화면 재생 확인용 예시입니다.',url:'https://www.youtube.com/watch?v=abcdefghijk',published:true}]}}/>;}
if(location.pathname==='/campus/operator'){
 const cohort=new URLSearchParams(location.search).get('cohort')||'';
 return <LunarCampus key={cohort} snapshot={{...student,scopes:[],selectedEnrollmentId:null,lessons:[]}}
   review={{room:'study',role:'student',cohortId:cohort,officeOpen:cohort==='4'||cohort==='5',returnHref:'/my/curriculum-review?cohort='+cohort}}/>;
}
if(location.pathname==='/operator-tour')return <FourSpacesPreview snapshot={{...student,scopes:[],selectedEnrollmentId:null,lessons:[]}} review={{room:new URLSearchParams(location.search).has('cohort')?'study':'welcome',cohortId:new URLSearchParams(location.search).get('cohort') || undefined}}/>;
if(location.pathname==='/campus-tour')return <FourSpacesPreview snapshot={student} adminSnapshot={admin} welcome={new URLSearchParams(location.search).has('welcome')?{settings:DEFAULT_WELCOME,resources:[{id:'welcome-video',kind:'youtube',title:'지난 라이브 함께 보기',description:'검수용 영상',url:'https://www.youtube.com/watch?v=abcdefghijk',published:true}]}:undefined}/>;
if(location.pathname==='/my/classes')return <><CampusEntryBar/><main><h1>내 클래스</h1></main></>;
if(location.pathname.startsWith('/learn/'))return <><CampusEntryBar enrollmentId={location.pathname.split('/')[2]} returnTo={new URLSearchParams(location.search).get('campusReturn')||undefined}/><main style={{padding:32}}><h1>예시 수업 · 한 장 지도 작성</h1><p>이동·복귀 검수용 가상 수업입니다. 실제 학습 기록은 저장하지 않습니다.</p></main></>;
if(location.pathname==='/webinar')return <WebinarRoom event={{...webinarEvent,ambientCount:Number(new URLSearchParams(location.search).get('ambient')||0),resources:new URLSearchParams(location.search).has('library')?[{id:'qa-file',kind:'file',title:'검수용 무료 자료',description:'가상 다운로드 자료',url:'https://files.example.test/moonshot.pdf',published:true},{id:'qa-video',kind:'youtube',title:'검수용 다시보기',description:'재생 연결 확인용 가상 영상',url:'https://www.youtube.com/watch?v=abcdefghijk',published:true},{id:'qa-hidden',kind:'file',title:'비공개 검수 자료',description:'노출하지 않는 자료',url:'https://files.example.test/private.pdf',published:false}]:[],youtubeId:new URLSearchParams(location.search).has('video')?'abcdefghijk':''}} demo={!new URLSearchParams(location.search).has('api')}/>;
if(['/event-preview','/event-admin-preview'].includes(location.pathname))return <EventFixture/>;
if(location.pathname==='/webinar-admin')return <WebinarAdmin/>;
if(location.pathname==='/library-admin-preview')return <><p role="status" style={{margin:0,padding:'12px 24px',background:'#edf3ff',color:'#173b68'}}>로컬 미리보기 · 입력은 이 브라우저에만 저장되며 실제 DEV·운영 자료는 바뀌지 않습니다.</p><WebinarAdmin demo demoCohorts={[{id:student.scopes[0].cohortId,name:'가상 QA 기수',course_id:'00000000-0000-4000-8000-000000000003',courses:{title:'문샷 자료실 미리보기',slug:'moonshot'}}]}/></>;
if(location.pathname==='/workspace-live')return <WorkspaceLive/>;
if(location.pathname==='/workspace-scope-test')return <ScopeFixture/>;
if(location.pathname==='/community-live')return <CampusFrame demo><CommunityPanel snapshot={student} demo={false}/></CampusFrame>;
if(location.pathname==='/archive-live')return <PersonalArchive/>;
if(location.pathname==='/business-admin-live')return <CampusFrame admin><BusinessCasesAdminPanel cohortId={student.scopes[0].cohortId} demo={false}/></CampusFrame>;
if(location.pathname==='/business-admin')return <CampusFrame demo admin><BusinessCasesAdminPanel cohortId={student.scopes[0].cohortId} demo/></CampusFrame>;
if(location.pathname==='/space-admin')return <CampusFrame demo admin><SpaceAdminPanel cohortId={student.scopes[0].cohortId} demo/></CampusFrame>;
if(location.pathname==='/support-live')return <CampusFrame demo><SupportPanel snapshot={student} demo={false}/></CampusFrame>;
if(location.pathname==='/operations-live')return <CampusFrame demo admin><SupportAdminPanel cohortId={student.scopes[0].cohortId} demo={false}/></CampusFrame>;
if(location.pathname==='/business-live')return <CampusFrame demo><BusinessPanel snapshot={student} demo={false}/></CampusFrame>;
if(location.pathname==='/campus/review')return <PublicReview/>;
if(location.pathname==='/operations')return <CampusFrame demo admin><SupportAdminPanel cohortId={student.scopes[0].cohortId} demo/></CampusFrame>;
if(['/campus/workspace','/workspace','/space','/community','/business','/support','/ai','/office','/journal'].includes(location.pathname))return <CampusWorkspace spaceFirst={new URLSearchParams(location.search).has('spatial')} snapshot={student} demo initialSection={location.pathname==='/workspace'?'learning':location.pathname.slice(1)} onOpen={(id)=>{if(new URLSearchParams(location.search).has('navigationQA'))location.assign(withCampusReturn('/learn/'+student.selectedEnrollmentId+'/'+id,'/campus/workspace'+location.search));else setNotice('가상 수업: '+id);}} onSelect={()=>{}} onRefresh={()=>{}}/>;
if(location.search.includes('live=student'))return <LearnerLive/>;
if(location.search.includes('live=admin'))return <AdminLive/>;
return <CampusFrame demo admin={mode==='admin'}><nav aria-label="미리보기 화면" style={{display:'flex',gap:10,marginBottom:25}}>{[['student','수강생 성장보드'],['admin','관리자 기수 현황']].map(([id,label])=><button key={id} onClick={()=>{setMode(id);setNotice('');}} aria-pressed={mode===id} style={{border:'1px solid #d6e2f1',borderRadius:9,padding:'10px 16px',background:mode===id?'#225bdb':'white',color:mode===id?'white':'#234',fontSize:13}}>{label}</button>)}</nav>{notice&&<p role="status" style={{padding:14,background:'#e9f2ff',marginBottom:18,borderRadius:10}}>{notice}</p>}{mode==='student'?<LearnerDashboard snapshot={student} demo onSelect={()=>{}} onRefresh={()=>setNotice('가상 학습 기록을 다시 확인했습니다.')} onOpen={(lessonId,missionId)=>setNotice(`${student.lessons.find(l=>l.id===lessonId)?.title} · ${missionId?'과제 제출·의견':'수업'} 화면으로 연결하는 동작입니다. 이 미리보기에서는 실제 수업을 열지 않습니다.`)}/>:<AdminDashboard snapshot={admin} onRefresh={()=>setNotice('가상 기수 기록을 다시 확인했습니다.')}/>}</CampusFrame>}
function ScopeFixture(){const [selected,setSelected]=useState(student.selectedEnrollmentId!);const scopes=[...student.scopes,{...student.scopes[0],enrollmentId:'00000000-0000-4000-8000-000000000102',cohortName:'두 번째 가상 기수'}];return <CampusWorkspace snapshot={{...student,scopes,selectedEnrollmentId:selected}} demo onOpen={()=>{}} onSelect={setSelected} onRefresh={()=>{}}/>;}
createRoot(document.getElementById('root')!).render(<App/>);
