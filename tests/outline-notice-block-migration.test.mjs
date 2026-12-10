import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('notice block migration preserves existing rows and accepts large block documents without relaxing the plain text limit', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table public.edu_curriculum_outline_notices
      (body text not null constraint edu_curriculum_outline_notices_body_check check(length(trim(body)) between 1 and 6000), published boolean not null);
      insert into public.edu_curriculum_outline_notices values ('기존 필독글',true),('기존 비공개 부록',false)`);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261210081000_outline_notice_block_document.sql',import.meta.url),'utf8'));
    const {rows} = await db.query('select * from public.edu_curriculum_outline_notices order by published desc');
    assert.deepEqual(rows,[
      {body:'기존 필독글',published:true,author_document:null},
      {body:'기존 비공개 부록',published:false,author_document:null},
    ]);
    const insert = body => db.query('insert into public.edu_curriculum_outline_notices(body,published) values ($1,false)',[body]);
    await insert('edu-notice-blocks:v1\n' + 'a'.repeat(125000));
    await assert.rejects(insert('a'.repeat(6001)),/check constraint/);
  } finally { await db.close(); }
});
