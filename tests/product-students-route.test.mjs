import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../app/api/admin/product-students/route.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function harness({login=true,products=true,members=true,product=true,cohort=true,failure='',deletion=true}={}) {
 const calls=[];const records=Array.from({length:50},(_,n)=>({id:id(n+100),course_id:n<45?id(1):id(2),cohort_id:n%2?id(3):id(4),profiles:{id:id(5),full_name:'시험 회원',status:n<5?'withdrawn':'active'},enrollments:{course_id:n<45?id(1):id(2),cohort_id:n%2?id(3):id(4),profiles:{status:n<5?'withdrawn':'active'}},is_archived:false,deleted_at:n<10?'2026-10-11':null}));
 const db={from(table){const call={table,filters:[],orders:[]};calls.push(call);const q={select(columns,options){Object.assign(call,{columns,options});return q;},eq(k,v){call.filters.push([k,v,false]);return q;},neq(k,v){call.filters.push([k,v,true]);return q;},is(k,v){call.filters.push([k,v,false]);return q;},order(k){call.orders.push(k);return q;},range(a,b){call.range=[a,b];return q;},abortSignal(){return q;},maybeSingle(){return Promise.resolve({data:(table==='courses'?product:cohort)?{id:id(1)}:null,error:failure==='scope'?Error('private detail'):null});},then(resolve){const filtered=records.filter(r=>call.filters.every(([k,v,neg])=>{const actual=k.split('.').reduce((x,key)=>x?.[key],r);return neg?actual!==v:actual===v;}));return Promise.resolve({data:filtered.slice(call.range[0],call.range[1]+1),count:filtered.length,error:failure==='records'?Error('private detail'):(table==='enrollments'||call.columns.includes('enrollments!inner'))&&call.columns.includes('profiles!inner(')?{code:'PGRST201',message:'multiple relationships: user_id and granted_by'}:null}).then(resolve);}};return q;}};
 const dependencies={'@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/server-auth':{getAuthenticatedUser:async()=>login?{id:id(9)}:null},'@/lib/operator-permissions':{getOperatorUser:async scope=>{assert.equal(scope,'products');return products?{permissions:{members}}:null;}},'@/lib/edu-workflows':{uuid:v=>typeof v==='string'&&/^[0-9a-f-]{36}$/i.test(v)},'@/lib/question-deletion-server':{questionDeletionReady:async()=>{if(failure==='deletion')throw Error('private detail');return deletion;}}};
 const exports={};new Function('exports','require',code)(exports,n=>dependencies[n]);return{calls,read:(query='')=>exports.GET(new Request('https://test.example/api/admin/product-students?course='+id(1)+query))};
}
test('student workspace requires login and both scopes before opening DB',async()=>{for(const [options,status] of [[{login:false},401],[{products:false},403],[{members:false},403]]){const h=harness(options);assert.equal((await h.read()).status,status);assert.equal(h.calls.length,0);}});
test('invalid paging, views and identifiers fail before reading records',async()=>{for(const query of ['&page=0','&page=1.5','&page=100001','&view=secret','&cohort=bad']){const h=harness();assert.equal((await h.read(query)).status,400);assert.equal(h.calls.length,0);}});
test('all views filter product and withdrawn members before exact totals and pagination',async()=>{for(const view of ['students','missions','blocks','questions']){const h=harness(),r=await h.read('&view='+view+'&page=2'),b=await r.json();assert.equal(r.status,200);assert.equal(b.total,view==='questions'?35:40);assert.equal(b.rows.length,view==='questions'?15:20);const q=h.calls.at(-1);assert.deepEqual(q.range,[20,39]);assert.equal(q.options.count,'exact');assert.equal(q.orders.at(-1),'id');assert.equal(r.headers.get('Cache-Control'),'private, no-store');assert.equal(r.headers.get('Vary'),'Cookie');assert.doesNotMatch(q.columns,/(?:^|,)content|answer|values|response|email|phone/);}});
test('cohort belongs to product and filters the original question enrollment',async()=>{for(const view of ['students','missions','blocks','questions']){const h=harness();assert.equal((await h.read('&view='+view+'&cohort='+id(3))).status,200);assert.deepEqual(h.calls[1].filters,[['id',id(3),false],['course_id',id(1),false]]);const q=h.calls.at(-1);assert.ok(q.filters.some(([k,v])=>k===(view==='students'?'cohort_id':'enrollments.cohort_id')&&v===id(3)));if(view==='questions')assert.match(q.columns,/enrollments!inner\(cohort_id\)/);}const h=harness({cohort:false});assert.equal((await h.read('&cohort='+id(3))).status,404);assert.equal(h.calls.length,2);});
test('missing products, read failures and deletion readiness fail closed',async()=>{assert.equal((await harness({product:false}).read()).status,404);for(const failure of ['scope','records','deletion']){const r=await harness({failure}).read('&view=questions');assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/private detail/);}});

test('enrollment member joins disambiguate learner and granting operator even for empty scopes',async()=>{for(const view of ['students','missions','blocks']){const h=harness();const r=await h.read('&view='+view);assert.equal(r.status,200);assert.match(h.calls.at(-1).columns,/profiles:profiles!user_id!inner/);}});

test('student and submission views use the enrollment cohort, never preserved lesson access', async () => {
  for (const view of ['students', 'missions', 'blocks']) {
    for (const scope of ['', '&cohort=' + id(3)]) {
      const h = harness();
      assert.equal((await h.read('&view=' + view + scope)).status, 200);
      const { columns } = h.calls.at(-1);
      assert.match(columns, /cohorts!enrollments_cohort_id_fkey\(id,name\)/);
      assert.doesNotMatch(columns, /cohorts\(|edu_preserved_lesson_access/);
    }
  }
});
