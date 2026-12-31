import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {strFromU8, unzipSync} from 'fflate';
import ts from 'typescript';
import * as consent from '../features/campus/arrival/live-reminder-consent.ts';
import * as workbook from '../features/campus/arrival/reminder-workbook.ts';

const source = readFileSync('app/api/admin/crm/live-reminders/export/route.ts','utf8');
const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}).outputText;
const origin = 'https://edu.example';
const request = (from = origin, query = '') => new Request(origin+'/api/admin/crm/live-reminders/export'+query, {method:'POST',headers:{origin:from}});
const phone = i=>'010'+String(i).padStart(8,'0');
const start = Date.parse(consent.arrivalLiveReminderEvent.startsAt);
const purge = Date.parse(consent.arrivalLiveReminderRetentionAt);

function fixture({n=1,actor={id:'test-operator',permissions:{members:true}},at=start-1000,
  ready=true, enabled=true, expireDuring, fail, badPhone}={}) {
  const audits=[],pages=[];
  const db={
    from(table){
      if (table==='audit_logs') return {insert(row){
        audits.push(row);
        if(expireDuring==='audit') at=purge;
        return {abortSignal:async()=>({error:fail==='audit'})};
      }};
      assert.equal(table,'edu_campus_arrival_live_reminders');
      let first, last;
      const filters={};
      return {
        select(fields){assert.equal(fields,'phone');return this;},
        eq(field,value){filters[field]=value;return this;},
        lt(field,value){filters[field]=value;return this;},
        order(field,opts){assert.equal(field,'phone');assert.equal(opts.ascending,true);return this;},
        range(a,b){first=a;last=b;return this;},
        async abortSignal(){
          pages.push({first,last,filters});
          if (expireDuring==='read') at=purge;
          if (first && fail==='read') return {error:true};
          const size=first&&fail==='short'?0:Math.min(n-first,last-first+1);
          const data=Array.from({length:size},(_,i)=>({phone:badPhone || phone(first+i)}));
          return {data,count:first?null:n};
        },
      };
    },
  };
  const deps={
    '@/features/campus/arrival/live-reminder-consent':consent,
    '@/features/campus/arrival/reminder-workbook':workbook,
    '@/features/campus/arrival/live-reminder-server':{arrivalLiveReminderEnabled:()=>enabled,arrivalLiveReminderReady:()=>ready},
    '@/lib/supabase/admin':{createAdminClient:()=>db},
    '@/lib/operator-permissions':{getOperatorUser:async scope=>{assert.equal(scope,'marketing');return actor;}},
  };
  const exports={};
  new Function('exports','require','Date',compiled)(exports,k=>deps[k],class extends Date {static now(){return at;}});
  return {post:exports.POST,pages,audits};
}

test('only the same site and a marketing operator with member permission can request the fixed export', async()=>{
  for(const [options,req,status] of [
    [{enabled:false},request(),404], [{actor:null},request(),403],
    [{actor:{permissions:{members:false}}},request(),403],
    [{},request('https://other.example'),403], [{},request(origin,'?event=old'),403],
    [{at:purge},request(),410], [{ready:false},request(),503],
  ]){
    const h=fixture(options);
    const response=await h.post(req);
    assert.equal(response.status,status);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(await response.text(),'');
    assert.equal(h.pages.length+h.audits.length,0);
  }
});

test('SOLAPI workbook keeps all 8,001 leading zeros in one text column, with only counts in the audit',async()=>{
  const h=fixture({n:8001,at:start+60000});
  const res=await h.post(request());
  assert.equal(res.status,200);
  assert.equal(res.headers.get('x-recipient-count'),'8001');
  assert.match(res.headers.get('content-disposition'),/attachment;.*\.xlsx"/);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  assert.equal(h.pages.length,17);
  for(const [i,page] of h.pages.entries()){
    assert.equal(page.first,i*500);
    assert.deepEqual(page.filters,{event_id:'moonshot-live-20270119',consent_version:3,consented_at:new Date(start).toISOString()});
  }
  const files=unzipSync(new Uint8Array(await res.arrayBuffer()));
  const xml=strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.doesNotMatch(xml,/<f>|<c r="B/);
  assert.deepEqual([...xml.matchAll(/t="inlineStr"><is><t>([^<]+)<\/t>/g)].map(m=>m[1]),
    ['수신번호',...Array.from({length:8001},(_,i)=>phone(i))]);
  assert.equal(h.audits.length,1);
  assert.deepEqual(h.audits[0],{actor_user_id:'test-operator',action:'arrival.reminders_exported',entity_type:'moonshot_live',
    entity_id:'moonshot-live-20270119',after_data:{count:8001,consent_version:3,cutoff:new Date(start).toISOString()}});
});

test('no empty, partial, duplicate, unsafe, unaudited or expired files',async()=>{
  for(const [options,status] of [
    [{n:0},204], [{n:501,fail:'read'},503], [{n:501,fail:'short'},503],
    [{n:2,badPhone:phone(0)},503], [{badPhone:'=123'},503], [{fail:'audit'},503],
    [{expireDuring:'read'},410], [{expireDuring:'audit'},410],
  ]){
    const h=fixture(options);
    const res=await h.post(request());
    assert.equal(res.status,status);
    assert.equal(await res.text(),'');
    assert.equal(res.headers.has('content-disposition'),false);
  }
  const h=fixture({at:start-3000});
  assert.equal((await h.post(request())).status,200);
  assert.equal(h.pages[0].filters.consented_at,new Date(start-3000).toISOString());
});
