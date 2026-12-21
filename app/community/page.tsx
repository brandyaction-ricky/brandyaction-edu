import { notFound, redirect } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { Community } from '@/features/edu-community/community';

// These pages depend on the current member's cookies and must never be prerendered.
export const dynamic = 'force-dynamic';

export default async function CommunityPage() {
  if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED !== 'true') notFound();
  if (!(await getAuthenticatedUser())) redirect('/login?next=%2Fcommunity');
  return <Community />;
}
