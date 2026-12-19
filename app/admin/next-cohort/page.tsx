import { notFound, redirect } from 'next/navigation';
import { getOperatorUser } from '@/lib/operator-permissions';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextInbox } from './next-inbox';

export default async function NextCohortAdmin({searchParams}:{searchParams:Promise<{course?:string;page?:string}>}) {
  const account = await getAuthenticatedUser();
  if (!account) redirect('/login?next=%2Fadmin%2Fnext-cohort');
  if (!await getOperatorUser('members',account)) notFound();
  const params = await searchParams;
  const page = Number(params.page || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) notFound();
  const db = createAdminClient();
  const {data,error} = await db.from('courses')
    .select('id,title,course_code,edu_next_cohort_requests(count)')
    .eq('category','paid_class').order('created_at',{ascending:false}).order('id');
  if (error) return <NextInbox courses={[]} rows={null} page={1}/>;
  const courses = (data || []).map(c=>({
    id:c.id, title:c.title, code:c.course_code, count:c.edu_next_cohort_requests[0]?.count ?? 0,
  })).sort((a,b)=>b.count-a.count);
  const selected = params.course ? courses.find(c=>c.id===params.course) : courses[0];
  if (params.course && !selected) notFound();
  if (!selected) return <NextInbox courses={[]} rows={[]} page={1}/>;
  const offset = (page-1)*20;
  const result = await db.from('edu_next_cohort_requests')
    .select('full_name,phone,created_at',{count:'exact'}).eq('course_id',selected.id)
    .order('created_at',{ascending:false}).order('phone').range(offset,offset+19);
  if (result.count != null) selected.count = result.count;
  return <NextInbox courses={courses} selected={selected.id} page={page} rows={result.error ? null : result.data}/>;
}
