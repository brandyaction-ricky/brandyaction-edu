import {readWebinar} from '@/features/campus/webinar/server';
import {readWelcome} from '@/features/campus/welcome/server';
import {notFound} from 'next/navigation';
import {campusUser} from '@/features/campus/entry-user';
import {canReviewCampus} from '@/features/campus/operator-access';
import {createAdminClient} from '@/lib/supabase/admin';
import {LunarCampus} from '@/features/campus/tour/lunar-campus';
import {FourSpacesPreview} from '@/features/campus/tour/preview';
import {isCampusId} from '@/features/campus/snapshot';
import {campusDestinations as rooms,type TourRoom} from '@/features/campus/tour/model';
export const dynamic='force-dynamic';
export const metadata={title:'문샷 캠퍼스 · 운영자 둘러보기',robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if(process.env.EDU_CAMPUS_ENABLED!=='true')notFound();
 const q=await searchParams;const user=await campusUser('/campus/operator',q);if(!canReviewCampus(user))notFound();
 if(q.cohort!==undefined&&(typeof q.cohort!=='string'||!isCampusId(q.cohort)))notFound();
 const room=typeof q.room==='string'&&rooms.some(r=>r.id===q.room)?q.room as TourRoom:'study';
 const event=typeof q.event==='string'?await readWebinar(q.event):null;
 const cohortId=typeof q.cohort==='string'?q.cohort:event?.cohortId;
 let officeOpen: boolean | undefined;
 if (cohortId) {
  const db = createAdminClient();
  const {data, error} = await db.from('cohorts').select('campus_office_open').eq('id',cohortId).is('archived_at',null).maybeSingle();
  if (error) throw error;
  if (!data) notFound();
  officeOpen = data.campus_office_open === true;
 }
 const welcome=await readWelcome(cohortId);
 const snapshot = {
  schemaVersion:1 as const, fetchedAt:new Date().toISOString(), viewer:{id:user.id,displayName:user.full_name||'운영자'},
  scopes:[], selectedEnrollmentId:null, lessons:[], links:{classes:'/admin',questions:'/admin'}, launchEligibility:null,
 };
 if (typeof q.cohort === 'string') {
  return <LunarCampus key={q.cohort} snapshot={snapshot} welcome={welcome} program={welcome.stageProgram ?? undefined}
    review={{room, cohortId:q.cohort, officeOpen, role:'student', returnHref:'/my/curriculum-review?cohort='+q.cohort}}/>;
 }
 return <FourSpacesPreview snapshot={snapshot} welcome={welcome} review={{room,cohortId,officeOpen}}/>;
}
