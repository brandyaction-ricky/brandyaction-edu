import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { uuid } from '../lib/edu-workflows.ts';

function load(file, imports) {
  const source = fs.readFileSync(new URL('../lib/' + file + '.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result = {};
  new Function('exports','require',code)(result, name => imports[name]);
  return result;
}
const lesson = load('lesson-body', {'./platform': {safeUrl: value => value}});
const notice = load('outline-notice-body', {'./lesson-body':lesson,'./edu-workflows':{uuid}});
const {readNoticeImage} = load('outline-notice-image-server', {'./outline-notice-body':notice,'./edu-workflows':{uuid}});
const asset = 'ba000000-0000-4000-8000-000000000001';
const doc = (type, blockId) => lesson.serializeLessonDocument({type:'doc',content:[{type,attrs:{blockId}}]});
const body = doc('lessonImage',asset);
const params = new URLSearchParams({notice:'item',noticeImage:asset});
test('필독글은 기존 텍스트와 이미지만 있는 본문을 저장하고 다른 첨부 블록을 거부한다', () => {
  assert.equal(notice.validNoticeBody('기존 안내'),true);
  assert.equal(notice.validNoticeBody(body),true);
  assert.deepEqual(notice.noticeImageIds(body),[asset]);
  for (const invalid of [doc('lessonImage','not-a-media-id'),doc('lessonEmbed',asset),doc('lessonFile',asset),'']) {
    assert.equal(notice.validNoticeBody(invalid),false);
  }
});
test('학생에게 보이는 필독글 본문에 있는 같은 과정의 준비된 이미지만 서명한다', async () => {
  const visible = [{id:'item',body}];
  for (const unauthorized of [[], [{id:'other',body}], [{id:'item',body:'공개 안내문'}]]) {
    assert.equal((await readNoticeImage({},params,'course',unauthorized)).status,404);
  }
  let signed = 0;
  const db = {
    from(table) {
      assert.equal(table,'edu_lesson_media');
      const filters = {};
      return {
        select(){return this;},eq(key,value){filters[key]=value;return this;},
        not(key,op,value){assert.deepEqual([key,op,value],['ready_at','is',null]);return this;},
        async maybeSingle(){assert.equal(filters.kind,'image');assert.equal(filters.id,asset);
          return {data:filters.course_id==='course'?{path:'only-this-image'}:null};},
      };
    },
    storage:{from(bucket){assert.equal(bucket,'lesson-content-media');return {
      async createSignedUrl(path,ttl){assert.equal(path,'only-this-image');assert.equal(ttl,60);signed++;return {data:{signedUrl:'https://storage.example/test'}};},
    };}},
  };
  assert.equal((await readNoticeImage(db,params,'different-course',visible)).status,404);
  assert.equal(signed,0);
  const result = await readNoticeImage(db,params,'course',visible);
  assert.equal(result.status,303);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.equal(signed,1);
});
