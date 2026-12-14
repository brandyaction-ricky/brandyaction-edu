import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';
import { readAiBody } from '@/lib/curriculum-ai-server';

const reply = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
});
const denied = () => reply({ error: '관리자만 AI 질문 설정을 변경할 수 있습니다.' }, 403);

async function settings(request?: Request) {
  try {
    if (request && request.headers.get('origin') !== new URL(request.url).origin) return denied();
    if (process.env.EDU_CURRICULUM_AI_ENABLED !== 'true') {
      return reply({ error: '사이트 전체 AI 질문 기능이 꺼져 있습니다.' }, 409);
    }
    const actor = await getOperatorUser('members');
    if (actor?.role !== 'admin') return denied();
    const args: Record<string, unknown> = { p_actor: actor.id };
    if (request) {
      const body = await readAiBody(request).catch(() => null);
      if (!body || !uuid(body.id) || typeof body.enabled !== 'boolean' ||
          (body.version !== null && (typeof body.version !== 'string' ||
           body.version.length > 50 || !Number.isFinite(Date.parse(body.version))))) {
        return reply({ error: '기수와 변경할 설정을 확인해 주세요.' }, 400);
      }
      Object.assign(args, { p_cohort: body.id, p_enabled: body.enabled, p_version: body.version });
    }
    const name = request ? 'edu_admin_set_cohort_ai' : 'edu_admin_ai_cohorts';
    const { data, error } = await createAdminClient().rpc(name, args).abortSignal(AbortSignal.timeout(10000));
    if (error?.message === 'AI_ADMIN_REQUIRED') return denied();
    if (error?.message === 'AI_SETTING_CHANGED' || error?.message === 'AI_COHORT_UNAVAILABLE') {
      return reply({ error: '기수 정보가 변경됐습니다. 목록을 다시 불러와 확인해 주세요.' }, 409);
    }
    if (error || !data) throw error;
    return reply(data);
  } catch {
    return reply({ error: request ? '저장 결과를 확인하지 못했습니다. 목록을 다시 불러와 주세요.' : 'AI 질문 설정을 불러오지 못했습니다.' }, 503);
  }
}

export function GET() { return settings(); }
export function PATCH(request: Request) { return settings(request); }
