import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTs} from './helpers/question-ai.mjs';
const {maskReviewContacts, PAID_SOURCE, FREE_SOURCE}=loadTs('lib/previous-reviews.ts');
test('public reviews mask contacts without changing original display names or line breaks',()=>{
  assert.equal(maskReviewContacts('복**** 🌱\n010-1234-5678 foo+qa@example.com +82 10 1234 5678'),
    '복**** 🌱\n[전화번호 비공개] [이메일 비공개] [전화번호 비공개]');
});
function api(course,operator=false) {
  const filter={};
  const query={select(){return this},eq(k,v){filter[k]=v;return this},is(){return this},order(){return this},
    maybeSingle(){return {data:course}}, then(fn){fn({data:[{source:filter.source,author:'이*윤',body:'01012345678',hidden:false}]})}};
  const client={from:()=>query};
  const handlers=loadTs('app/api/previous-reviews/route.ts',{
    '@/lib/supabase/server':{createClient:()=>client},'@/lib/supabase/admin':{createAdminClient:()=>client},
    '@/lib/operator-permissions':{getOperatorUser:scope=>operator && scope==='members'}
  });
  return {filter, get:async(q='')=>handlers.GET(new Request('https://edu.example/?course=11111111-1111-4111-8111-111111111111'+q)),
    patch:(origin)=>handlers.PATCH(new Request('https://edu.example/',{method:'PATCH',headers:{origin},body:'{}'}))};
}
test('server scopes paid reviews, ignores requested source and rejects unauthorized moderation',async()=>{
  const h=api({list_price:900});
  const [row]=await (await h.get('&source='+FREE_SOURCE)).json();
  assert.equal(h.filter.source,PAID_SOURCE);assert.equal(h.filter.hidden,false);
  assert.equal(h.filter.course_id,'11111111-1111-4111-8111-111111111111');
  assert.equal(row.body,'[전화번호 비공개]');assert.equal(row.hidden,undefined);
  assert.equal((await h.get('&manage=1')).status,403);
  assert.equal((await h.patch('https://edu.example')).status,403);
  assert.equal((await api({},true).patch('https://external.example')).status,403);
});
test('all published free classes share only free reviews, digital and unavailable products are excluded', async()=>{
  for (const category of ['free','other']) {
    const h=api({category,list_price:0});await h.get();assert.equal(h.filter.source,FREE_SOURCE);
    assert.equal(h.filter.course_id,undefined);
  }
  for (const course of [null,{category:'digital',list_price:0},{product_type:'digital',list_price:0}])
    assert.deepEqual(await (await api(course).get()).json(),[]);
});
