import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { FeedbackForm } from './feedback-form';
import styles from './live.module.css';

export function FeedbackView({ access }: { access: 'guest' | 'denied' | 'student' | 'graduate' | 'preview' }) {
  const guest = access === 'guest';
  return <main className={styles.page}>
    <div className={styles.content}>
      <Link className={styles.back} href={guest ? '/' : '/my'}>
        <ArrowLeft size={16} aria-hidden />{guest ? '브랜디에듀 홈' : '마이페이지'}
      </Link>
      <h1>피드백 라이브 신청</h1>
      {guest || access === 'denied' ? <section className={styles.card}>
        <h2>{guest ? '수강 계정으로 로그인해 주세요' : '수강권을 확인해 주세요'}</h2>
        <p>유료 과정 수강생과 졸업생만 신청할 수 있어요. 졸업생은 수강 기간이 끝나도 신청할 수 있어요.</p>
        {guest ? <Link className={styles.primary} href="/login?next=%2Flive-feedback">로그인하고 수강권 확인하기</Link>
          : <Link className={styles.primary} href="/my/classes">내 클래스 확인하기</Link>}
      </section> : <FeedbackForm preview={access === 'preview'} />}
    </div>
  </main>;
}
