import { createAdminClient } from './supabase/admin';
import { readNoticeBlocks, noticeMediaReferences } from './notice-block-document';
import { lessonDownloadLocation } from './lesson-download-location';
import { uuid } from './edu-workflows';
import { noticeImageIds } from './outline-notice-body';
import type { OutlineNotice } from './curriculum-outline-notice';

type DB = ReturnType<typeof createAdminClient>;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

export async function readNoticeImage(db: DB, query: URLSearchParams, course: string | undefined, visible: OutlineNotice[]) {
  const blockMedia = query.has('noticeMedia');
  const asset = query.get(blockMedia ? 'noticeMedia' : 'noticeImage');
  const notice = visible.find(row => row.id === query.get('notice'));
  const missing = () => Response.json({ error: '열람할 수 없는 이미지입니다.' }, { status: 404, headers });
  if (!uuid(asset) || !course || !notice) return missing();
  const blocks = blockMedia ? readNoticeBlocks(notice.body) : null;
  const kind = blocks ? noticeMediaReferences(blocks).get(asset)
    : !blockMedia && noticeImageIds(notice.body).includes(asset) ? 'image' : undefined;
  if (!kind) return missing();
  const file = await db.from('edu_lesson_media').select('path,name,size').eq('id', asset).eq('course_id', course)
    .eq('kind', kind).not('ready_at', 'is', null).maybeSingle();
  if (file.error) throw file.error;
  if (!file.data) return missing();
  if (query.get('metadata') === '1') return Response.json({id:asset,kind,name:file.data.name,size:file.data.size},{headers});
  const signed = await db.storage.from('lesson-content-media').createSignedUrl(file.data.path, 60);
  if (signed.error) throw signed.error;
  return new Response(null, { status: 303, headers: { ...headers, Location: kind === 'file' || query.get('download') === '1' ? lessonDownloadLocation(signed.data.signedUrl,file.data.name) : signed.data.signedUrl } });
}
