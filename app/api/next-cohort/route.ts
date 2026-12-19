import { canRequestNext, nextRequest } from '@/lib/next-cohort';
import { createAdminClient } from '@/lib/supabase/admin';

function reply(status: number, error?: string) {
  return Response.json(error ? {error} : {received:true}, {status, headers:{'Cache-Control':'private, no-store'}});
}

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403, '클래스 페이지에서 다시 신청해 주세요.');
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(415, '신청 형식을 확인해 주세요.');
  if (Number(request.headers.get('content-length')) > 2048) return reply(413, '입력 내용을 확인해 주세요.');
  const input = nextRequest(await request.json().catch(() => null));
  if (!input) return reply(400, '이름과 휴대폰 번호, 필수 동의 항목을 확인해 주세요.');
  try {
    const db = createAdminClient();
    // Recheck the live offer even if the visitor opened a cached detail page.
    const [course, cohorts] = await Promise.all([
      db.from('courses').select('id,status,category,list_price,cta:metadata->>cta_url,kind:metadata->>productType')
        .eq('id',input.course_id).eq('status','published').is('archived_at',null).maybeSingle(),
      db.from('cohorts').select('id,course_id,status,recruitment_start_at,recruitment_end_at,operation_end_at')
        .eq('course_id',input.course_id).is('archived_at',null).in('status',['upcoming','recruiting']),
    ]);
    if (course.error || cohorts.error) throw Error();
    const c = course.data;
    if (!c || !canRequestNext({...c, metadata:{cta_url:c.cta, productType:c.kind}},cohorts.data || []))
      return reply(409, '현재 알림 신청을 받지 않아요. 새로고침 후 모집 상태를 확인해 주세요.');
    const { error } = await db.from('edu_next_cohort_requests')
      .upsert(input,{onConflict:'course_id,phone',ignoreDuplicates:true});
    if (error) throw error;
    return reply(200);
  } catch {
    return reply(503,'신청을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
