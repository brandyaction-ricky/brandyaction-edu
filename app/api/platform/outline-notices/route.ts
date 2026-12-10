import { readNoticeImage } from '@/lib/outline-notice-image-server';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return reply({ error: '로그인이 필요합니다.' }, 401);
    const query = new URL(request.url).searchParams;
    const enrollment = query.get('enrollment');
    if (!uuid(enrollment))
      return reply({ error: '수강권을 확인해 주세요.' }, 400);
    const db = createAdminClient();
    const result = await db.rpc('edu_read_curriculum_notices', {
      p_actor: actor.id,
      p_enrollment: enrollment,
    });
    if (result.error?.message.includes('FORBIDDEN'))
      return reply({ error: '열람할 수 없습니다.' }, 403);
    if (result.error) throw result.error;
    if (query.has('noticeImage') || query.has('noticeMedia')) {
      const owner = await db.from('enrollments').select('course_id').eq('id', enrollment).eq('user_id', actor.id).maybeSingle();
      if (owner.error) throw owner.error;
      return await readNoticeImage(db, query, owner.data?.course_id, result.data || []);
    }
    return reply({ notices: result.data });
  } catch {
    return reply({ error: '목차 공지를 불러오지 못했습니다.' }, 503);
  }
}
