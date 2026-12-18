import { getOperatorUser } from '@/lib/operator-permissions';
import { signupCSV, validCourseId, type Signup } from '@/lib/next-cohort';
import { createAdminClient } from '@/lib/supabase/admin';

const headers = {'Cache-Control':'private, no-store'};
export async function GET(request: Request) {
  const course = new URL(request.url).searchParams.get('course');
  try {
    if (!await getOperatorUser('members')) return new Response(null,{status:403,headers});
    if (!validCourseId(course)) return new Response(null,{status:400,headers});
    const rows: Signup[] = [];
    const db = createAdminClient();
    // Use the unique contact within this course as a cursor. Avoid a truncated first page export.
    const until = new Date().toISOString();
    let total: number | null = null;
    do {
      let query = db.from('edu_next_cohort_requests').select('full_name,phone,created_at',{count:rows.length ? undefined : 'exact'})
        .eq('course_id',course).lte('created_at',until).order('phone').limit(500);
      if (rows.length) query = query.gt('phone',rows[rows.length-1].phone);
      const {data,error,count} = await query;
      if (error || !data) throw Error();
      total ??= count;
      if (total === null || (!data.length && rows.length < total)) throw Error();
      rows.push(...data);
    } while (rows.length < total);
    if (total !== rows.length) throw Error();
    return new Response(signupCSV(rows),{headers:{
      ...headers, 'Content-Type':'text/csv; charset=utf-8',
      'Content-Disposition':'attachment; filename="next-cohort-'+course+'.csv"',
    }});
  } catch {
    return new Response('목록을 내려받지 못했습니다. 다시 시도해 주세요.',{status:503,headers});
  }
}
