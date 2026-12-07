import { revalidateTag } from 'next/cache';
import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';
import { hubBody, hubError } from '@/lib/question-hub-server';
import { PUBLIC_CACHE_TAG } from '@/lib/public-platform-plan';

function layout(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length >= 1 && entries.length <= 2 && entries.every(([week, ids]) =>
    uuid(week) && Array.isArray(ids) && ids.length <= 1000 && ids.every(uuid));
}
export async function POST(request: Request) {
  try {
    const actor = await getOperatorUser('products');
    if (!actor) return Response.json({ error: '상품 관리 권한이 필요합니다.' }, { status: 403 });
    const b = await hubBody(request);
    if (!uuid(b.course) || (b.cohort !== null && !uuid(b.cohort)) || !layout(b.before) || !layout(b.after))
      return Response.json({ error: '이동할 항목과 위치를 확인해 주세요.' }, { status: 400 });
    const { error } = await createAdminClient().rpc('edu_move_curriculum_outline', {
      p_actor: actor.id, p_course: b.course, p_cohort: b.cohort, p_before: b.before, p_after: b.after,
    });
    if (error) {
      if (error.message === 'LAYOUT_ANCHORED_NOTICE') return Response.json({ error: '기존 수업에 연결된 공지를 먼저 다른 수업으로 옮겨 주세요.' }, { status: 409 });
      if (error.message === 'LAYOUT_DRAFT_POSITION') return Response.json({ error: '저장된 초안에 별도의 주차·순서 변경이 있습니다. 해당 수업의 기본 정보를 먼저 확인해 주세요.' }, { status: 409 });
      if (error.message === 'EDITION_BASELINE_PINNED') return Response.json({ error: '이미 고정한 기수의 수업입니다. 새 커리큘럼에서 순서를 바꿔 주세요.' }, { status: 409 });
      if (error.message === 'LAYOUT_CHANGED') return Response.json({ error: '목차가 변경됐습니다. 최신 순서에서 다시 옮겨 주세요.' }, { status: 409 });
      if (error.message === 'LAYOUT_FORBIDDEN') return Response.json({ error: '상품 관리 권한이 필요합니다.' }, { status: 403 });
      throw error;
    }
    revalidateTag(PUBLIC_CACHE_TAG, { expire: 0 });
    return Response.json({ ok: true });
  } catch (error) { return hubError(error); }
}
