import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { industryOptions, uuid } from '@/lib/purchase-onboarding';

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  try {
    const operator = await getOperatorUser('products');
    if (!operator?.permissions.orders) return reply({}, 403);
    const cohort = new URL(request.url).searchParams.get('cohort');
    if (!uuid(cohort)) return reply({}, 400);
    const db = createAdminClient();
    const counts = new Map(industryOptions.map(name => [name, 0]));
    const missing: string[] = [];
    const page = 500;
    for (let offset = 0; ; offset += page) {
      const result = await db.from('edu_moonshot_industry_roster').select('category,full_name')
        .eq('cohort_id', cohort).order('user_id').range(offset, offset + page - 1);
      if (result.error) throw result.error;
      for (const row of result.data) {
        if (row.category) counts.set(row.category, (counts.get(row.category) || 0) + 1);
        else missing.push(row.full_name || '이름 미등록');
      }
      if (result.data.length < page) break;
    }
    return reply({ counts: [...counts].filter(([, n]) => n).sort((a, b) => b[1] - a[1]), missing: missing.sort() });
  } catch { return reply({}, 503); }
}
