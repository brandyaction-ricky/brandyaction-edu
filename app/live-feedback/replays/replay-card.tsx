import Link from 'next/link';
import { PlayCircle } from 'lucide-react';
import { replayMeta, type ReplaySummary } from '@/lib/feedback-replays';
import s from './replays.module.css';

export function ReplayCard({ item }: { item: ReplaySummary }) {
  return <section className={s.card} aria-label="피드백 라이브 다시보기">
    <h2>피드백 라이브 다시보기</h2>
    <p>놓친 라이브를 녹화본으로 확인하세요.</p>
    <div className={s.latest}>
      <div><strong>{item.title}</strong>
        {item.topic && <p>{item.topic}</p>}
        <small>{replayMeta(item)}</small>
      </div>
      <Link className="btn primary" href="/live-feedback/replays"><PlayCircle size={18} aria-hidden /> 바로 보기</Link>
    </div>
  </section>;
}
