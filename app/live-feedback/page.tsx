import { getAuthenticatedUser } from '@/lib/server-auth';
import { readFeedbackAudience } from '@/lib/live-feedback-server';
import { FeedbackView } from './feedback-view';

export const metadata = { title: '수강생 피드백 라이브 신청 | 브랜디에듀', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function LiveFeedbackPage() {
  const user = await getAuthenticatedUser();
  if (!user) return <FeedbackView access="guest" />;
  const audience = await readFeedbackAudience(user);
  return <FeedbackView access={audience ?? 'denied'} />;
}
