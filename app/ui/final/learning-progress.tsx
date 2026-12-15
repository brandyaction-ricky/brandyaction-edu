import './learning-progress.css';
export function LearningProgress({ complete, total, label = '학습 진행률', personal = false }: { complete: number; total: number; label?: string; personal?: boolean }) {
  const count = Math.min(Math.max(0, complete), total), percent = total ? Math.round(count / total * 100) : 0;
  const unit = personal ? '학습 기록' : '완료';
  return <section className="learning-progress-summary" aria-label={label}><div><strong>{label}</strong><span aria-live="polite" aria-atomic="true">{count} / {total}개 {unit} <b>{percent}%</b></span></div><div className="learning-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${total}개 중 ${count}개 ${unit}`}><span style={{ width: `${percent}%` }}/></div>
    {personal && <p className="meta mt8">완료하거나 실습을 저장한 수업을 한 번씩만 세요.</p>}
  </section>;
}
