import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  if (!(await getOperatorUser('products'))) return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
  const course = new URL(request.url).searchParams.get('course');
  if (!uuid(course)) return reply({ error: '상품을 선택해 주세요.' }, 400);
  const db = createAdminClient();
  const [tracks, editions] = await Promise.all([
    db.from('edu_curriculum_tracks').select('id,title').eq('course_id', course).order('created_at'),
    db
      .from('edu_curriculum_editions')
      .select('id,title,source_track_id')
      .eq('course_id', course)
      .order('created_at', { ascending: false }),
  ]);
  if (tracks.error || editions.error) return reply({ error: '커리큘럼 목록을 불러오지 못했습니다.' }, 503);
  return reply({ tracks: tracks.data, editions: editions.data });
}

export async function POST(request: Request) {
  const actor = await getOperatorUser('products');
  if (!actor) return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
  const body = await request.json().catch(() => null);
  if (!body || (body.track != null && !uuid(body.track)))
    return reply({ error: '연결하거나 편집할 커리큘럼을 선택해 주세요.' }, 400);
  const db = createAdminClient();
  let result;
  if (
    body.action === 'copy' &&
    uuid(body.id) &&
    uuid(body.course) &&
    (body.edition == null || uuid(body.edition)) &&
    typeof body.title === 'string' &&
    body.title.trim().length > 0 &&
    body.title.trim().length <= 160
  ) {
    result = await db.rpc('edu_copy_curriculum_track', {
      p_actor: actor.id,
      p_course: body.course,
      p_id: body.id,
      p_title: body.title.trim(),
      p_source_track: body.track,
      p_edition: body.edition,
    });
  } else if (
    body.action === 'assign' &&
    uuid(body.cohort) &&
    (body.expected == null || uuid(body.expected))
  ) {
    result = await db.rpc('edu_assign_curriculum_track', {
      p_actor: actor.id,
      p_cohort: body.cohort,
      p_expected: body.expected,
      p_track: body.track,
    });
  } else return reply({ error: '기수와 커리큘럼 정보를 확인해 주세요.' }, 400);
  if (!result.error) return reply({ ok: true });
  if (result.error.message.includes('TRACK_IN_USE'))
    return reply(
      { error: '이미 수강권이 있거나 수업을 보관한 기수입니다. 기존 수업을 계속 이용할 수 있도록 ‘변경 내용 공유’에서 새 내용을 공유해 주세요.' },
      409,
    );
  if (
    result.error.message.includes('TRACK_CONFLICT') ||
    result.error.message.includes('TRACK_SOURCE_CHANGED')
  )
    return reply({ error: '원본이나 기수 설정이 변경됐습니다. 목록을 다시 확인해 주세요.' }, 409);
  return reply({ error: '커리큘럼 설정을 저장하지 못했습니다.' }, 400);
}
