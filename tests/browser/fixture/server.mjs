import { productReviewsFixture } from './product-reviews-api.mjs';
import { learningCareFixture } from './learning-care.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { reportFiles } from './diagnosis-report-files.mjs';
import { lessonQuestionFixture } from './lesson-questions-api.mjs';
import { reviewFixture } from './submission-review-api.mjs';

// Synthetic responses only, including local in-memory review writes. Never connects to Auth, DB or Meta.
const today = new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const relativeDay = days => new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10);
const campaign = {id:'bbbbbbbb-bbbb-4000-8000-000000000002',landing_id:'aaaaaaaa-aaaa-4000-8000-000000000001',name:'포커스 검증 캠페인',utm_campaign:'focus-fixture',start_day:relativeDay(-30),end_day:relativeDay(30),new_customer_price:1000,existing_customer_price:500,live_peak:null,uses_ads:false,meta_ad_account_id:null,meta_campaign_id:null,meta_campaign_ids:[],meta_sync_status:'not_configured',meta_last_synced_at:null,meta_sync_error:null};
const actual = {campaign_id:campaign.id,day:relativeDay(-1),kakao_members:10,new_payments:0,existing_payments:0,memo:null,new_price_snapshot:1000,existing_price_snapshot:500};
const summary = {has_data:false,sessions:0,visitors:0,cta_click_sessions:0,cta_clicks:0,converted_visitors:0,avg_dwell_ms:0,avg_scroll_depth:0,meta_impressions:0,meta_link_clicks:0,spend:0};
const report = {campaign,summary_b:summary,summary_a:null,performance:[],daily:[],actuals:[actual],campaign_summary:{live_peak:null,kakao_members:10,kakao_delta:null,new_payments:0,existing_payments:0,revenue:0,spend:0,roas:null},options:{campaigns:[],ad_types:[],adsets:[],creatives:[],devices:[],layouts:[]},data_state:{sessions_exist:false,filtered_sessions_exist:false,meta_exists:false}};
const result = await build({entryPoints:['tests/browser/fixture/app.tsx'],bundle:true,write:false,outdir:'focus-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_GOOGLE_GIS_CLIENT_ID':'"synthetic-google-client"','process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED':'"true"','process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY':'"test_ck_synthetic_only"','process.env.NEXT_PUBLIC_TOSS_QUICK_TRANSFER_ENABLED':JSON.stringify(process.env.FIXTURE_TOSS_QUICK_TRANSFER_ENABLED || 'false'),'process.env.NEXT_PUBLIC_TOSS_WIDGET_ENABLED':JSON.stringify(process.env.FIXTURE_TOSS_WIDGET_ENABLED || 'false'),'process.env.NEXT_PUBLIC_TOSS_WIDGET_CLIENT_KEY':'"test_gck_fixture"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'@tosspayments/tosspayments-sdk':resolve('tests/browser/fixture/toss.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const commentsResult = await build({entryPoints:['tests/browser/fixture/question-comments-app.tsx'],bundle:true,write:false,outdir:'comments-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const consentResult = await build({entryPoints:['tests/browser/fixture/consent-app.tsx'],bundle:true,write:false,outdir:'consent-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/consent-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/consent-navigation.ts')}});
const hubResult = await build({entryPoints:['tests/browser/fixture/question-hub-app.tsx'],bundle:true,write:false,outdir:'question-hub-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_MESSAGES_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const learningQuestionResult = await build({entryPoints:['tests/browser/fixture/learning-question-app.tsx'],bundle:true,write:false,outdir:'learning-question-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_MYIN_DIAGNOSIS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_MESSAGES_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const learningQuestionBlocksResult = await build({entryPoints:['tests/browser/fixture/learning-question-app.tsx'],bundle:true,write:false,outdir:'learning-question-blocks-fixture',entryNames:'learning-question-blocks-app',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_MYIN_DIAGNOSIS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_MESSAGES_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const curriculumAiResult = await build({entryPoints:['tests/browser/fixture/curriculum-ai-app.tsx'],bundle:true,write:false,outdir:'curriculum-ai-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_CURRICULUM_AI_ENABLED':'"true"','process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const diagnosisResult = await build({entryPoints:['tests/browser/fixture/diagnosis-app.tsx'],bundle:true,write:false,outdir:'diagnosis-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env':'{}','process.env.NODE_ENV':'"development"','process.env.NEXT_PUBLIC_EDU_MYIN_DIAGNOSIS_ENABLED':'"true"'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/member-auth.ts'),'@tosspayments/tosspayments-sdk':resolve('tests/browser/fixture/toss.ts'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/image':resolve('tests/browser/fixture/image.tsx'),'next/navigation':resolve('tests/browser/fixture/navigation.ts')}});
const optionalConsentResult = await build({entryPoints:['tests/browser/fixture/optional-consent-app.tsx'],bundle:true,write:false,outdir:'optional-consent-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_EDU_OPTIONAL_CONSENT_ENABLED':'"true"','process.env.NODE_ENV':'"development"','process.env':'{}'},alias:{'@/lib/supabase/client':resolve('tests/browser/fixture/consent-auth.ts'),'next/link':resolve('tests/browser/fixture/link.tsx'),'next/navigation':resolve('tests/browser/fixture/consent-navigation.ts')}});
const adControlResult = await build({entryPoints:['tests/browser/fixture/ad-controls-app.tsx'],bundle:true,write:false,outdir:'ad-control-fixture',platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env':'{}'}});
const assets = new Map([...curriculumAiResult.outputFiles,...adControlResult.outputFiles,...optionalConsentResult.outputFiles,...result.outputFiles,...consentResult.outputFiles,...hubResult.outputFiles,...diagnosisResult.outputFiles,...learningQuestionResult.outputFiles,...learningQuestionBlocksResult.outputFiles].map(file=>['/'+file.path.split('/').at(-1),file.contents]));
const brandLogo = readFileSync(resolve('public/brandy-action-logo.png'));
const failedMemberReads = new Set();
const server = createServer((request,response)=>{
  const url=new URL(request.url,'http://localhost');
  if(productReviewsFixture(request,response,url))return;
  if(['/copy-candidate/free-live','/copy-candidate/moonshot'].includes(url.pathname)){response.setHeader('Content-Type','text/html; charset=utf-8');response.end(readFileSync(resolve('content/stabilization-20261029',url.pathname.split('/').at(-1)+'.html')));return;}
  if(url.pathname==='/question-comments-app.js'){response.setHeader('Content-Type','application/javascript');response.end(commentsResult.outputFiles.find(f=>f.path.endsWith('.js')).text);return;}
  if(url.pathname==='/question-comments-app.css'){response.setHeader('Content-Type','text/css');response.end(commentsResult.outputFiles.find(f=>f.path.endsWith('.css')).text);return;}
  if(url.pathname==='/question-comments-test'){response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/question-comments-app.css"></head><body><div id="root"></div><script type="module" src="/question-comments-app.js"></script></body></html>');return;}
  if(learningCareFixture(request,response,url))return;
  if(lessonQuestionFixture(request,response,url))return;
  if(reviewFixture(request,response,url))return;
  if(url.pathname==='/ad-controls-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ad controls fixture</title><link rel="stylesheet" href="/ad-controls-app.css"></head><body><div id="root"></div><script type="module" src="/ad-controls-app.js"></script></body></html>');return;
  }
  if(/^\/live-feedback\/drive-[1-6]\.jpeg$/.test(url.pathname)){response.setHeader('Content-Type','image/jpeg');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(url.pathname==='/edu-push-sw.js'){response.setHeader('Content-Type','application/javascript');response.setHeader('Cache-Control','no-store');response.end(readFileSync(resolve('public/edu-push-sw.js')));return;}
  if(/^\/icons\/edu-(192|512|maskable-512|badge-96|apple-180)\.png$/.test(url.pathname)){response.setHeader('Content-Type','image/png');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(/^\/installation-guide\/(ios-share|ios-add|android-menu|android-confirm)\.svg$/.test(url.pathname)){response.setHeader('Content-Type','image/svg+xml');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(/^\/installation-guide\/chrome-(menu|confirm)\.webp$/.test(url.pathname)){response.setHeader('Content-Type','image/webp');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(/^\/installation-guide\/iphone-chrome-(address|share|more|home-add|icon)\.png$/.test(url.pathname)||/^\/installation-guide\/iphone-chrome-(login|confirm)\.jpg$/.test(url.pathname)){response.setHeader('Content-Type',url.pathname.endsWith('.png')?'image/png':'image/jpeg');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(/^\/installation-guide\/android-google-(menu|choices|confirm)\.png$/.test(url.pathname)){response.setHeader('Content-Type','image/png');response.end(readFileSync(resolve('public'+url.pathname)));return;}
  if(url.pathname==='/api/app-branding'&&url.searchParams.get('icon')==='192'){response.writeHead(307,{Location:'/icons/edu-192.png'}).end();return;}
  if(url.pathname==='/api/account/marketing-consent'){
    response.setHeader('Content-Type','application/json');
    if(request.method==='GET'){response.end(JSON.stringify({choices:{marketingUse:false,sms:false,kakao:false,email:false},dates:{marketingUse:null,sms:null,kakao:null,email:null},revision:null,updatedAt:null,legacyRetired:true}));return;}
    let raw='';request.on('data',chunk=>raw+=chunk);request.on('end',()=>{try{const body=JSON.parse(raw);response.end(JSON.stringify({choices:body.choices,revision:body.requestId,updatedAt:'2026-10-20T01:00:00Z',legacyRetired:true,dates:Object.fromEntries(Object.entries(body.choices).map(([k,v])=>[k,v?'2026-10-20T01:00:00Z':null])),changed:Object.entries(body.choices).map(([kind,v])=>({kind,action:v?'consent':'refusal'}))}));}catch{response.writeHead(400).end('{}');}});return;
  }
  if(url.pathname==='/synthetic-auth/consent'){response.setHeader('Content-Type','application/json');response.end('{}');return;}
  if(url.pathname==='/api/coupons'&&request.method==='POST'){
    let raw='';request.on('data',chunk=>raw+=chunk);request.on('end',()=>{try{const body=JSON.parse(raw);response.setHeader('Content-Type','application/json');if(body.action==='event-benefits')response.end(JSON.stringify({quote:null}));else response.writeHead(400).end(JSON.stringify({error:'Synthetic coupon quote requires an explicit test response'}));}catch{response.writeHead(400).end('{}');}});return;
  }
  if(request.method!=='GET'){response.writeHead(405).end();return;}
  if(url.pathname==='/api/admin/diagnosis'){
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({enabled:true,allPublished:false,revision:0,eligibleCount:1,startedCount:0,nextCursor:null,remoteAvailable:true,rows:[{id:'00000000-0000-4000-8000-000000000001',name:'합성 수강생',published:false,attemptId:null,state:'not_started',report:null,statusAvailable:true}]}));return;
  }
  if(url.pathname==='/api/conversion'){
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({cases:[],evidence:[],questions:[],courses:[],cohorts:[],runs:[],reviews:[],capabilities:{can_manage_evidence:false,can_mock:false}}));return;
  }
  if(url.pathname==='/api/platform/workflows'&&url.searchParams.get('kind')==='analytics'){
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({visitors:120,events:180,paidOrders:3,revenue:30000,stages:{application_click:24},paths:[{id:'synthetic-path',path:'/classes/synthetic-course',visitors:30,events:45}]}));return;
  }
  if(url.pathname==='/synthetic-auth/session'){response.setHeader('Content-Type','application/json');response.end('{}');return;}
  if (request.method === 'GET' && url.pathname === '/api/admin/curriculum-tracks') {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ tracks: [], editions: [] }));
    return;
  }
  if(url.pathname==='/api/platform'&&url.searchParams.get('part')==='curriculum'){
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({data:{
      curriculum_weeks:[{id:'synthetic-week',course_id:'synthetic-course',week_number:1,title:'기존 합성 주차'}],
      curriculum_lessons:[{id:'synthetic-lesson',week_id:'synthetic-week',day_number:1,title:'기존 합성 학습',content_type:'text',is_published:false}],
      lesson_contents:[{lesson_id:'synthetic-lesson',body_text:'기존 학습 본문'}],
    }}));return;
  }
  if(url.pathname==='/api/platform'&&url.searchParams.get('part')==='missions'){
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({data:{
      curriculum_weeks:[{id:'synthetic-week',course_id:'synthetic-course',week_number:1,title:'기존 합성 주차'}],
      curriculum_lessons:[{id:'synthetic-lesson',week_id:'synthetic-week',day_number:1,title:'기존 합성 학습'}],
      curriculum_missions:[{id:'synthetic-mission',lesson_id:'synthetic-lesson',title:'기존 합성 미션',instructions:'기존 미션 안내',submission_type:'text',is_required:true,is_published:false}],
    }}));return;
  }
  if(url.pathname==='/api/platform'){
    const courses=[{id:'visible',title:'합성 공개 상품',slug:'visibility-public',category:'free',status:'published',list_price:0,metadata:{}},{id:'hidden',title:'합성 링크 전용 상품',slug:'visibility-hidden',category:'free',status:'published',list_price:0,metadata:{is_listed:false,cta_label:'링크로 신청',cta_url:'/webinar/11111111-1111-4111-8111-111111111111/organic'}}];
    courses.push({id:'paid-hidden',title:'합성 비노출 유료 상품',slug:'visibility-paid',category:'paid_class',status:'published',list_price:10000,description:'합성 상세',duration_label:'4주',schedule_label:'매주',metadata:{is_listed:false}});
    response.setHeader('Content-Type','application/json');response.end(JSON.stringify({user:null,data:{courses,cohorts:[{id:'paid-cohort',course_id:'paid-hidden',status:'recruiting',name:'합성 1기',price:10000,recruitment_end_at:'2099-12-31T14:59:00Z'}],curriculum_weeks:[{id:'paid-week',course_id:'paid-hidden',is_published:true}],curriculum_lessons:[{id:'paid-lesson',week_id:'paid-week',is_published:true}]},support:{}}));return;
  }
  if(url.pathname==='/api/platform/workflows'&&url.searchParams.get('kind')==='participants'){
    const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
    response.setHeader('Content-Type','application/json');response.end(JSON.stringify({cohortId:id(11),weekId:id(15),cohorts:[{id:id(11),name:'1기',course_id:id(10),course_title:'합성 신규 상품'}],weeks:[{id:id(15),week:1,title:'실행 시작'}],columns:[{id:id(16),day_number:1,title:'첫 학습'}],matrix:{[id(12)]:[{lessonId:id(16),status:'changes_requested',submissionId:id(30),approved:0,total:1}]},rows:[{id:id(12),user_id:id(1),full_name:'운영 동선 QA 회원',email:'operations-fixture@example.test',learning_percent:50,mission_total:1,approved:0,achievement:0,last_activity:'2026-09-24T09:00:00Z'}],total:1,stats:{participants:1,average:0,participation:100,attention:0}}));return;
  }
  if(url.pathname==='/api/admin/member-overview'){
    const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
    const member=url.searchParams.get('member'),view=url.searchParams.get('view'),page=Number(url.searchParams.get('page')||1);
    response.setHeader('Content-Type','application/json');
    if(member===id(3)&&!failedMemberReads.has(view)){setTimeout(()=>{if(response.destroyed)return;failedMemberReads.add(view);response.writeHead(503).end(JSON.stringify({error:'합성 조회 오류: 다시 시도해 주세요.'}));},500);return;}
    const enrollment={courses:{id:id(10),title:'합성 신규 상품'},cohorts:{id:id(11),name:'1기'},cohort_id:id(11)};
    const records=view==='enrollments'?[
      {id:id(12),...enrollment,status:'active',access_starts_at:'2026-01-01',access_ends_at:'2099-01-01'},
      {id:id(13),...enrollment,status:'active',access_starts_at:'2099-01-01'},
      {id:id(14),...enrollment,status:'active',access_ends_at:'2025-01-01'},
    ]:view==='progress'?[]:view==='submissions'?Array.from({length:21},(_,n)=>({id:id(30+n),status:'approved',attempt_number:2,submitted_at:'2026-09-24T09:00:00Z',reviewed_at:'2026-09-24T10:00:00Z',reviewer_feedback:'실행 확인 완료',enrollments:enrollment,curriculum_missions:{id:id(20),title:`첫 실행 미션 ${n+1}`}})):[{id:id(40),courses:enrollment.courses,title:'합성 보관 질문',status:'answered',is_archived:true,created_at:'2026-09-24T09:00:00Z'}];
    const rows=member===id(4)?[]:records;
    setTimeout(()=>response.end(JSON.stringify({rows:rows.slice((page-1)*20,page*20),total:rows.length,page,pageSize:20})),500);return;
  }
  if(url.pathname==='/api/admin/analytics-exclusions'){
    response.setHeader('Content-Type','application/json');response.writeHead(403).end(JSON.stringify({error:'합성 환경: 전용 집계 표시 검수에서만 허용'}));return;
  }
  if(url.pathname==='/api/admin/member-login-email'){
    response.setHeader('Content-Type','application/json');response.writeHead(403).end(JSON.stringify({error:'합성 환경: 관리자 변경 테스트에서만 허용'}));return;
  }
  if(url.pathname==='/brandy-action-logo.png'){response.setHeader('Content-Type','image/png');response.end(brandLogo);return;}
  if(url.pathname==='/api/landing/performance'){
    response.setHeader('Content-Type','application/json');
    const start=url.searchParams.get('start'),end=url.searchParams.get('end');
    response.end(JSON.stringify(start ? {...report,actuals:actual.day>=start&&actual.day<=end?[actual]:[],range:{startDay:start,endDay:end,compareStartDay:null,compareEndDay:null}} : {can_manage_campaign:true,courses:[{id:campaign.landing_id,title:'포커스 검증 클래스',slug:'focus-fixture',status:'published',category:'free',tracking:'active',campaigns:[campaign]}]}));return;
  }
  const asset=assets.get(url.pathname);
  if(asset){response.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css':'text/javascript');response.end(asset);return;}
  // Read-only synthetic defaults let the local visual preview run without login or real data.
  if(['/api/platform/encouragement','/api/platform/question-thread','/api/member/push'].includes(url.pathname)){
    response.setHeader('Content-Type','application/json');
    if(request.method!=='GET'){response.writeHead(405).end(JSON.stringify({error:'합성 화면 조회만 허용합니다.'}));return;}
    const value=url.pathname==='/api/member/push'?{enabled:false}:url.pathname==='/api/platform/encouragement'?(url.searchParams.has('mine')?{publicName:'',message:'',revision:null}:{rows:[],nextCursor:null}):{question:{id:'22222222-2222-4222-8222-222222222222',status:'answered',resolved:false,archived:false,headId:null},answers:[],nextCursor:null,canAnswer:false,canFollowUp:true};
    response.end(JSON.stringify(value));return;
  }
  if(url.pathname==='/api/platform/diagnosis/report'){
    const state=new URL(request.headers.referer||'http://127.0.0.1').searchParams.get('local-report');
    if(!url.search&&['ready','needs_review','queued','processing','access_denied'].includes(state)){
      response.setHeader('Content-Type','application/json');response.end(JSON.stringify({state,updatedAt:'2026-10-01T00:00:00.000Z',canRetry:false,downloadAvailable:state==='ready'}));return;
    }
    const key=(request.headers.cookie || '').match(/(?:^|;\s*)diagnosis_download_fixture=(original|embedded)(?:;|$)/)?.[1] || (state==='ready'?'embedded':undefined);
    const files=key && reportFiles[key],format=url.searchParams.has('html')?'html':'markdown';
    if(!files){response.writeHead(404).end();return;}
    if(!url.search){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({state:'ready',updatedAt:'2026-10-01T00:00:00.000Z',canRetry:false,downloadAvailable:true}));return;}
    const name=format==='html'?'N6-정밀보고서.html':'N6-검사결과.md';
    response.setHeader('Content-Type',format==='html'?'text/html; charset=utf-8':'text/markdown; charset=utf-8');
    response.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    response.end(files[format]);return;
  }
  if(url.pathname==='/api/platform/diagnosis/session' && (/diagnosis_download_fixture=(original|embedded)/.test(request.headers.cookie || '') || new URL(request.headers.referer||'http://127.0.0.1').searchParams.has('local-report'))){
    response.setHeader('Content-Type','application/json');response.end(JSON.stringify({state:'submitted',revision:8,answers:[],submittedAt:'2026-10-01T00:00:00Z',needsReview:false,survey:{code:'needs6_n30',version:'synthetic',title:'합성 N6 검사',coreQuestionCount:0,questions:[]}}));return;
  }
  if(url.pathname==='/diagnosis-test'){
    if(url.searchParams.has('file-qa'))response.setHeader('Set-Cookie','diagnosis_download_fixture=embedded; Path=/; SameSite=Lax');
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Diagnosis fixture</title><link rel="stylesheet" href="/diagnosis-app.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/diagnosis-app.js"></script></body></html>');return;
  }
  if(url.pathname==='/curriculum-ai-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>수업 AI 질문 · 가상 검수</title><link rel="stylesheet" href="/curriculum-ai-app.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/curriculum-ai-app.js"></script></body></html>');return;
  }
  if(url.pathname==='/learning-question-blocks-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Learning question day fixture</title><link rel="stylesheet" href="/learning-question-blocks-app.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/learning-question-blocks-app.js"></script></body></html>');return;
  }
  if(url.pathname==='/learning-question-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Learning question fixture</title><link rel="stylesheet" href="/learning-question-app.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/learning-question-app.js"></script></body></html>');return;
  }
  if(['/community','/admin/community','/question-hub-test'].includes(url.pathname)){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Question hub fixture</title><link rel="stylesheet" href="/question-hub-app.css"></head><body><div id="root"></div><script type="module" src="/question-hub-app.js"></script></body></html>');return;
  }
  if((url.pathname==='/consent-reward-test'||url.pathname==='/optional-consent-test'||url.pathname==='/personalization-consent-test')||url.pathname==='/optional-signup-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>소식 수신 설정 · 합성 검수</title><link rel="stylesheet" href="/optional-consent-app.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/optional-consent-app.js"></script></body></html>');return;
  }
  if(url.pathname==='/signup-consent-test'){
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signup consent fixture</title><link rel="stylesheet" href="/consent-app.css"></head><body><div id="root"></div><script type="module" src="/consent-app.js"></script></body></html>');return;
  }
  response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin focus fixture</title><link rel="stylesheet" href="/app.css"></head><body style="overflow:auto"><div id="root"></div><script type="module" src="/app.js"></script></body></html>');
});
const port = Number(process.env.FIXTURE_PORT || 4173);
server.listen(port,'127.0.0.1',()=>console.log(`Focus fixture ready on port ${port}`));
