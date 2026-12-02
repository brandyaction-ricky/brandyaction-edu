'use client';
import Link from 'next/link';
import { editionUrl, type EditionSummary } from '@/lib/curriculum-editions';
import { useReviewRead } from './use-review-read';
export function CurriculumEditionLink({ enrollment, label }: { enrollment: string; label?: string }) {
  const list = useReviewRead<{ editions: EditionSummary[] }>(editionUrl(enrollment));
  if (!list.data?.editions.some((e) => !e.baseline)) return null;
  return (
    <p>
      <Link className="btn" href={'/my/curriculum-editions?enrollment=' + enrollment}>
        {label && label + ' · '}새 커리큘럼 · 달라진 내용 보기
      </Link>
    </p>
  );
}
