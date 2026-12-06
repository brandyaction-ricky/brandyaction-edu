'use client';
import Link from 'next/link';
import { editionUrl, type EditionSummary } from '@/lib/curriculum-editions';
import { useReviewRead } from './use-review-read';
export function CurriculumEditionLink({ enrollment, label }: { enrollment: string; label?: string }) {
  const list = useReviewRead<{ editions: EditionSummary[] }>(editionUrl(enrollment));
  if (!list.data?.editions.some((e) => !e.baseline)) return null;
  return (
    <p className="curriculum-edition-entry">
      <Link className="btn" href={'/my/curriculum-editions?enrollment=' + enrollment}>
        {label && label + ' · '}새 커리큘럼 · 달라진 내용 보기
      </Link>
      {!label && <small>기존 수업 진도를 유지하면서 새 판을 읽을 수 있습니다.</small>}
    </p>
  );
}
