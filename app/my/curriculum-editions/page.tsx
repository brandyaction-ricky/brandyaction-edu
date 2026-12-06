import { notFound, redirect } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { uuid } from '@/lib/edu-workflows';
import { CurriculumEditionReader } from '@/app/ui/final/curriculum-edition-reader';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: '기수별 커리큘럼 | BrandyAction EDU',
  robots: { index: false, follow: false },
};
export default async function Page({ searchParams }: { searchParams: Promise<{ enrollment?: string }> }) {
  const { enrollment } = await searchParams;
  if (!uuid(enrollment)) notFound();
  if (!(await getAuthenticatedUser()))
    redirect('/login?' + new URLSearchParams({ next: '/my/curriculum-editions?enrollment=' + enrollment }));
  return <CurriculumEditionReader enrollment={enrollment} />;
}
