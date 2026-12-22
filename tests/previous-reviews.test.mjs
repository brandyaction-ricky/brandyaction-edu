import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTs} from './helpers/question-ai.mjs';
const {maskReviewContacts, PAID_SOURCE, FREE_SOURCE}=loadTs('lib/previous-reviews.ts');
test('public reviews mask contacts without changing original display names or line breaks',()=>{
  assert.equal(maskReviewContacts('복**** 🌱\n010-1234-5678 foo+qa@example.com +82 10 1234 5678'),
    '복**** 🌱\n[전화번호 비공개] [이메일 비공개] [전화번호 비공개]');
});
test('public text masks Korean business, mobile and international contact formats without eating punctuation', () => {
  for (const phone of [
    '010(1234)5678', '(02) 123-4567', '010‑1234‑5678', '010–1234–5678',
    '0507-1234-5678', '050-1234-5678', '+82 50 7123 4567', '+82 (0)10-1234-5678',
  ]) {
    assert.equal(maskReviewContacts('문의 ' + phone + '입니다.'), '문의 [전화번호 비공개]입니다.');
  }
  const line = '연락처 (qa@예시.kr), help+edu@예시.한국입니다.\n수업 2일차';
  const masked = '연락처 ([이메일 비공개]), [이메일 비공개]입니다.\n수업 2일차';
  assert.equal(maskReviewContacts(line), masked);
  assert.equal(maskReviewContacts(masked), masked);
  const ordinary = '2026-12-22 월 매출 1,950,000원 · 9010123456789 · 010개\n1234일 · @홍길동';
  assert.equal(maskReviewContacts(ordinary), ordinary);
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
