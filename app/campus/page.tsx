import { notFound, redirect } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { loadCampusSnapshot } from '@/features/campus/repository';
import { createClient } from '@/lib/supabase/server';
import { canReviewCampus } from '@/features/campus/operator-access';
import { LearnerLive } from '@/features/campus/ui/live';
export const dynamic = 'force-dynamic';
export const metadata = {title:'나의 문샷 성장보드',robots:{index:false,follow:false}};
export default async function Page() {
  if(process.env.EDU_CAMPUS_ENABLED!=='true')notFound();
  const user = await getAuthenticatedUser();
  if (!user) redirect('/login?next=%2Fcampus');
  if (!canReviewCampus(user)) {
    const snapshot = await loadCampusSnapshot(await createClient(), user, null);
    if (!snapshot.scopes.length) redirect('/my/classes');
  }
  return <LearnerLive/>;
}
