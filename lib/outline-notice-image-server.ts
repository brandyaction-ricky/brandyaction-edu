import { createAdminClient } from './supabase/admin';
import { uuid } from './edu-workflows';
import { noticeImageIds } from './outline-notice-body';
import type { OutlineNotice } from './curriculum-outline-notice';

type DB = ReturnType<typeof createAdminClient>;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

export async function readNoticeImage(db: DB, query: URLSearchParams, course: string | undefined, visible: OutlineNotice[]) {
  const asset = query.get('noticeImage');
  const notice = visible.find(row => row.id === query.get('notice'));
  const missing = () => Response.json({ error: '열람할 수 없는 이미지입니다.' }, { status: 404, headers });
  if (!uuid(asset) || !course || !notice || !noticeImageIds(notice.body).includes(asset)) return missing();
  const file = await db.from('edu_lesson_media').select('path').eq('id', asset).eq('course_id', course)
    .eq('kind', 'image').not('ready_at', 'is', null).maybeSingle();
  if (file.error) throw file.error;
  if (!file.data) return missing();
  const signed = await db.storage.from('lesson-content-media').createSignedUrl(file.data.path, 60);
  if (signed.error) throw signed.error;
  return new Response(null, { status: 303, headers: { ...headers, Location: signed.data.signedUrl } });
}
