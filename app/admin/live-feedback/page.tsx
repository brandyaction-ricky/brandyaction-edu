import { notFound, redirect } from 'next/navigation';
import { getOperatorUser } from '@/lib/operator-permissions';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { FeedbackInbox, type FeedbackEntry } from './feedback-inbox';

const pageSize = 20;

export default async function FeedbackAdmin({ searchParams }: { searchParams: Promise<{ page?: string; status?: string }> }) {
  const account = await getAuthenticatedUser();
  if (!account) redirect('/login?next=%2Fadmin%2Flive-feedback');
  if (!await getOperatorUser('members', account)) notFound();
  const params = await searchParams;
  const page = Number(params.page || 1);
  const status = params.status ?? 'all';
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) notFound();
  if (status !== 'all' && status !== 'pending' && status !== 'done') notFound();
  const offset = (page - 1) * pageSize;
  const db = createAdminClient();
  const rows = db.from('edu_live_feedback_applications')
    .select('user_id,request_id,created_at,completed_at,audience,funnel_status,funnel_metrics,creative_urls,landing_url,product_package,question,consent_version,show_profile,show_channel,show_brand,show_face,show_metrics,allow_clips,profiles!inner(full_name,contact_email,email)')
    .eq('profiles.status', 'active');
  if (status === 'pending') rows.is('completed_at', null);
  if (status === 'done') rows.not('completed_at', 'is', null);
  const [result, counter] = await Promise.all([
    rows.order('created_at', { ascending: false }).order('request_id', { ascending: false }).order('user_id', { ascending: false })
      .range(offset, offset + pageSize - 1),
    db.rpc('edu_live_feedback_status_counts').single<{
      total_count: number; done_count: number; total_people: number; pending_people: number; done_people: number;
    }>(),
  ]);
  const summary = counter.data;
  const all = summary?.total_count ?? 0;
  const done = summary?.done_count ?? 0;
  const counts = { all, pending: all - done, done };
  const people = { all: summary?.total_people, pending: summary?.pending_people, done: summary?.done_people };
  const failed = result.error || counter.error || !summary;
  if (!failed && page > 1 && !result.data?.length) {
    const last = Math.max(1, Math.ceil(counts[status] / pageSize));
    redirect('/admin/live-feedback?status=' + status + '&page=' + Math.min(page - 1, last));
  }
  return <FeedbackInbox key={status + page} page={page} status={status} counts={counts} people={people[status] ?? 0}
    entries={failed ? null : result.data as unknown as FeedbackEntry[]} hasNext={counts[status] > offset + pageSize} />;
}
