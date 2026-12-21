import { notFound, redirect } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { CommunityAdmin } from '@/features/edu-community/admin';

// These pages depend on the current member's cookies and must never be prerendered.
export const dynamic = 'force-dynamic';

export default async function ManageCommunity() {
  if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED !== 'true') notFound();
  const actor = await getAuthenticatedUser();
  if (!actor) redirect('/login?next=%2Fadmin%2Fcommunity');
  if (actor.role !== 'admin') notFound();
  return <CommunityAdmin />;
}
