import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { completionGuideSettings, completionGuideSettingsKey, onboardingSettingsKey, purchaseOnboardingSettings, isMoonshotFourth, readIndustry, uuid } from '@/lib/purchase-onboarding';

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

async function handle(request: Request, write: boolean) {
  try {
    const url = new URL(request.url);
    if (write && request.headers.get('origin') !== url.origin) return reply({}, 403);
    const cohort = url.searchParams.get('cohort');
    if (!uuid(cohort)) return reply({}, 400);
    const user = await getAuthenticatedUser(true);
    if (!user) return reply({}, 401);
    const db = createAdminClient();
    const student = await db.from('edu_moonshot_industry_roster').select('category,detail,paid_order_id,course_title,cohort_name')
      .eq('user_id', user.id).eq('cohort_id', cohort).maybeSingle();
    if (student.error) throw student.error;
    if (!student.data) return reply({}, 403);
    if (write) {
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply({}, 415);
      if (Number(request.headers.get('content-length')) > 2048) return reply({}, 413);
      const industry = readIndustry(await request.json().catch(() => null));
      if (!industry) return reply({}, 400);
      const saved = await db.from('edu_moonshot_industries')
        .upsert({ user_id: user.id, ...industry, updated_at: new Date().toISOString() }).select('category,detail').single();
      if (saved.error) throw saved.error;
      return reply({ industry: saved.data });
    }
    const row = await db.from('site_settings').select('value').eq('key', completionGuideSettingsKey(cohort))
      .eq('is_public', false).maybeSingle();
    if (row.error) throw row.error;
    const guide = row.data ? completionGuideSettings(row.data.value) : null;
    // Legacy rooms still use the order-bound admission flow. Never return their invite URL.
    let legacyOrder: string | undefined;
    if (!row.data && student.data.paid_order_id) {
      const legacy = await db.from('site_settings').select('value').eq('key', onboardingSettingsKey(cohort))
        .eq('is_public', false).maybeSingle();
      if (legacy.error) throw legacy.error;
      if (legacy.data) {
        const config = purchaseOnboardingSettings(legacy.data.value);
        if (config.enabled && (config.checklistEnabled || isMoonshotFourth(student.data.course_title, student.data.cohort_name))) {
          legacyOrder = student.data.paid_order_id;
        }
      }
    }
    return reply({ industry: readIndustry(student.data), guide, legacyOrder });
  } catch { return reply({ error: '업종 정보를 확인하지 못했어요.' }, 503); }
}

export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
