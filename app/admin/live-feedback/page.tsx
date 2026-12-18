import { notFound, redirect } from 'next/navigation';
import { getOperatorUser } from '@/lib/operator-permissions';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { FeedbackInbox, type FeedbackEntry } from './feedback-inbox';

export default async function FeedbackAdmin({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const account = await getAuthenticatedUser();
  if (!account) redirect('/login?next=%2Fadmin%2Flive-feedback');
  if (!await getOperatorUser('members', account)) notFound();
  const page = Number((await searchParams).page || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) notFound();
  const offset = (page - 1) * 20;
  const { data, error } = await createAdminClient().from('edu_live_feedback_applications')
    .select('user_id,request_id,created_at,audience,funnel_status,funnel_metrics,creative_urls,landing_url,product_package,question,consent_version,show_profile,show_channel,show_brand,show_face,show_metrics,allow_clips,profiles!inner(full_name,contact_email,email)')
    .eq('profiles.status', 'active')
    .order('created_at', { ascending: false }).order('request_id', { ascending: false }).order('user_id', { ascending: false })
    .range(offset, offset + 20);
  const entries = error ? null : data as unknown as FeedbackEntry[] | null;
  return <FeedbackInbox key={page} page={page} entries={entries?.slice(0, 20) ?? null} hasNext={(entries?.length ?? 0) > 20} />;
}
