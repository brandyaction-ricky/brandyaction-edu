import type {Metadata} from 'next';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {ArrivalExperience} from '@/features/campus/arrival/experience';
import {getOperatorUser} from '@/lib/operator-permissions';
import {readWebinar} from '@/features/campus/webinar/server';
import {slugPattern, uuid} from '@/features/campus/webinar/domain';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '문샷 체험 · 관리자 미리보기',
  robots: {index: false, follow: false},
};

type PageProps = {searchParams: Promise<Record<string, string | string[] | undefined>>};

export default async function Page({searchParams}: PageProps) {
  const {event, revision} = await searchParams;
  if (typeof event !== 'string' || !slugPattern.test(event) || (revision !== undefined && !uuid(revision))) notFound();
  if (!await getOperatorUser('marketing')) return <main className="container section-pad"><h1>관리자 미리보기입니다.</h1><p>마케팅 운영 권한이 있는 계정으로 관리자 화면에서 열어주세요.</p><Link className="btn" href="/admin/campus/webinars">캠퍼스 관리로</Link></main>;
  const webinar = await readWebinar(event);
  if (!webinar?.arrival) notFound();
  if (revision !== undefined && webinar.revision !== revision) {
    return <main className="container section-pad"><h1>저장된 설정이 바뀌었어요.</h1><p>관리자 화면에서 최신 설정을 다시 열어 주세요.</p><Link className="btn" href="/admin/campus/webinars">캠퍼스 관리로</Link></main>;
  }
  return <ArrivalExperience config={webinar.arrival} persistenceKey={null} preview/>;
}
