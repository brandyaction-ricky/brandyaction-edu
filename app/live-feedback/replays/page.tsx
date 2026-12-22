import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { readFeedbackAudience } from '@/lib/live-feedback-server';
import { ReplayLibrary } from './library';
import styles from './replays.module.css';

export const metadata = { title: '피드백 라이브 다시보기 | 브랜디에듀', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function ReplaysPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect('/login?next=%2Flive-feedback%2Freplays');
  if (!await readFeedbackAudience(user)) return <main className={styles.page}>
    <Link href="/my">← 마이페이지</Link>
    <h1>피드백 라이브 다시보기</h1>
    <p>유료 과정 수강생과 졸업생만 시청할 수 있어요.</p>
  </main>;
  return <ReplayLibrary />;
}
