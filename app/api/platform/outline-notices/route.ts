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
    const enrollment = new URL(request.url).searchParams.get('enrollment');
    if (!uuid(enrollment))
      return reply({ error: '수강권을 확인해 주세요.' }, 400);
    const result = await createAdminClient().rpc('edu_read_curriculum_notices', {
      p_actor: actor.id,
      p_enrollment: enrollment,
    });
    if (result.error?.message.includes('FORBIDDEN'))
      return reply({ error: '열람할 수 없습니다.' }, 403);
    if (result.error) throw result.error;
    return reply({ notices: result.data });
  } catch {
    return reply({ error: '목차 공지를 불러오지 못했습니다.' }, 503);
  }
}
