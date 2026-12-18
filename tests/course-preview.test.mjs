import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './helpers/question-ai.mjs';
const { introVideo } = loadTs('lib/product-metadata.ts');
const { courseTime, previewParts } = loadTs('lib/course-preview.ts');
const { maskReviewContacts } = loadTs('lib/previous-reviews.ts');

test('preview accepts supported HTTPS video sources and cleans embeds', () => {
  assert.equal(introVideo('https://youtu.be/abcdef12345?secret=abc').src,'https://www.youtube-nocookie.com/embed/abcdef12345');
  assert.equal(introVideo('https://example.org/video.mp4').embed,false);
  for (const url of ['javascript:alert(1)','http://example.org/video.mp4','https://youtube.com.invalid/watch?v=abcdef12345','https://user:key@host/movie.mp4']) assert.equal(introVideo(url),null);
});
test('preview uses published blocks without private fields, fallbacks or quiz keys', () => {
  const data = {body:'hidden',blocks:[{type:'text',content:'안내',assetId:'private'},{type:'quiz',quiz:{correctIndex:2}},{type:'file',url:'secret'},{type:'video',url:'javascript:bad'}]};
  assert.deepEqual(previewParts({body:'stale',blocks:[]}),[]);
  assert.deepEqual(previewParts(data),[{type:'text',value:'안내'}]);
  assert.deepEqual(previewParts({body:'첫 수업'}),[{type:'text',value:'첫 수업'}]);
  assert.deepEqual(previewParts({body:'edu-lesson:v1\n{bad'}),[]);
  assert.equal(courseTime([{duration_label:'1시간 10분'},{duration_label:'영상 15분 + 실습 10분'}]),'1시간 35분');
  assert.equal(courseTime([{duration_label:'10분'},{}]),'10분 이상');
});
test('review masks contacts before the response',()=>{
  assert.doesNotMatch(maskReviewContacts('a.b+qa@example.com +82 (0)10-1234-5678 02-1234-5678 010.1234.5678'), /@|5678/);
});
test('preview endpoint rejects a locked lesson, cross-site calls and anonymous view counts',async()=>{
  let calls=0;
  const {GET,POST}=loadTs('app/api/course-preview/route.ts',{
    '@/lib/supabase/admin':{createAdminClient:()=>({rpc:async()=>{calls++;return{data:null}}})},
    '@/lib/operator-permissions':{getOperatorUser:async()=>null}
  });
  const id='11111111-1111-4111-8111-111111111111',url='https://edu.test/api/course-preview?lesson='+id;
  const post=site=>POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json','Sec-Fetch-Site':site},body:JSON.stringify({course:id,lesson:id})}));
  assert.equal((await GET(new Request(url))).status,403);
  assert.equal((await post('cross-site')).status,403);
  assert.equal((await post('same-origin')).status,404);
  assert.equal(calls,1);
});
