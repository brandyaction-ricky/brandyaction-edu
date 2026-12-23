import { getAuthenticatedUser } from '@/lib/server-auth';
import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const reply = (status: number, error?: string) => Response.json(error ? { error } : { saved: true }, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function PATCH(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403, '관리자 화면에서 다시 시도해 주세요.');
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply(415, '요청 형식을 확인해 주세요.');
  try {
    const user = await getAuthenticatedUser();
    if (!user) return reply(401, '다시 로그인해 주세요.');
    if (!await getOperatorUser('members', user)) return reply(403, '회원 관리 권한이 필요합니다.');
    const raw = await request.text();
    if (raw.length > 1000) return reply(413, '요청이 너무 깁니다.');
    let input;
    try { input = JSON.parse(raw); } catch { return reply(400, '요청 내용을 확인해 주세요.'); }
    const { userId, requestId, completed, previous } = input ?? {};
    if (typeof userId !== 'string' || !uuid.test(userId) || typeof requestId !== 'string' || !uuid.test(requestId)
      || typeof completed !== 'boolean' || (completed ? previous !== null :
        typeof previous !== 'string' || !Number.isFinite(Date.parse(previous)))) {
      return reply(400, '신청 내역과 완료 상태를 확인해 주세요.');
    }

    // Compare the previous timestamp so a stale screen cannot undo a newer completion.
    const query = createAdminClient().from('edu_live_feedback_applications')
      .update({ completed_at: completed ? new Date().toISOString() : null })
      .eq('user_id', userId).eq('request_id', requestId);
    const { data, error } = await (completed ? query.is('completed_at', null) : query.eq('completed_at', previous))
      .select('request_id').maybeSingle();
    if (error) throw error;
    if (!data) return reply(409, '다른 곳에서 변경된 신청입니다. 목록을 새로고침해 주세요.');
    return reply(200);
  } catch {
    return reply(503, '저장 결과를 확인하지 못했습니다. 새로고침 후 확인해 주세요.');
  }
}
