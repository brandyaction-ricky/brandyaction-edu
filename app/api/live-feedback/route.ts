import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { readFeedbackAudience } from '@/lib/live-feedback-server';
import { feedbackInput } from '@/lib/live-feedback';

function reply(status: number, error?: string) {
  return Response.json(error ? { error } : { received: true }, {
    status, headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403, '신청 페이지에서 다시 시도해 주세요.');
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, '신청 형식을 확인해 주세요.');
  try {
    const user = await getAuthenticatedUser();
    if (!user) return reply(401, '로그인 후 다시 신청해 주세요.');
    const raw = await request.text();
    if (raw.length > 40000) return reply(413, '신청 내용을 줄여 주세요.');
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return reply(400, '신청 내용을 확인해 주세요.'); }
    if (body && typeof body === 'object' && 'consent_version' in body && body.consent_version === '2026-12-15') {
      return reply(400, '신청서가 변경됐어요. 입력한 내용을 복사한 뒤 새로고침해 주세요.');
    }
    const values = feedbackInput(body);
    if (!values) return reply(400, '입력한 여섯 항목과 신청 동의를 확인해 주세요.');
    const audience = await readFeedbackAudience(user);
    if (!audience) return reply(403, '유료 과정 수강생과 졸업생만 신청할 수 있어요.');
    const { error } = await createAdminClient().from('edu_live_feedback_applications')
      .upsert({ ...values, audience, user_id: user.id }, { onConflict: 'user_id,request_id', ignoreDuplicates: true });
    if (error) throw error;
    return reply(200);
  } catch {
    return reply(503, '접수 여부를 확인하지 못했어요. 같은 화면에서 다시 시도해 주세요.');
  }
}
