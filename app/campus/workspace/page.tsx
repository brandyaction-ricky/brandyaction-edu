import {canReviewCampus} from '@/features/campus/operator-access';
import {notFound,redirect} from 'next/navigation';
import {campusUser} from '@/features/campus/entry-user';
import {FourSpacesLive} from '@/features/campus/tour/live';
import {getOperatorUser} from '@/lib/operator-permissions';
import {WorkspaceLive} from '@/features/campus/ui/workspace';
import {createClient} from '@/lib/supabase/server';
import {loadCampusScope,loadCampusSnapshot} from '@/features/campus/repository';
export const dynamic='force-dynamic';
async function hasEnrollment(userId: string) {
 const snapshot = await loadCampusSnapshot(await createClient(), { id: userId }, null);
 return snapshot.scopes.length > 0;
}
export const metadata={title:'문샷 캠퍼스 워크스페이스',robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{enrollmentId?:string;as?:string;room?:string;section?:string}>}){const q=await searchParams;if(process.env.EDU_CAMPUS_ENABLED!=='true')notFound();const user=await campusUser('/campus/workspace',q);const staff=canReviewCampus(user),asAdmin=staff&&q.as==='admin';if(q.enrollmentId){
  try {
    const scope = await loadCampusScope(await createClient(), user, q.enrollmentId);
    if (scope.officeOpen === false && (q.room === 'office' || q.section === 'office')) {
      redirect('/campus/workspace?' + new URLSearchParams({enrollmentId:scope.enrollmentId, room:'study', section:'space'}));
    }
  }
  catch(error){ if((error as {status?:number}).status===403)redirect('/my/classes'); throw error; }
}
if(staff&&!q.enrollmentId&&!(await hasEnrollment(user.id)))redirect('/campus/enter');if(!staff&&!q.enrollmentId){const snapshot=await loadCampusSnapshot(await createClient(),user,null);if(!snapshot.scopes.length)redirect('/my/classes');}
if(process.env.EDU_CAMPUS_TOUR_ENABLED==='true')return <FourSpacesLive lunarLobby studyPresence={process.env.EDU_CAMPUS_SPACE_ENABLED==='true'} modules={{focus:process.env.EDU_CAMPUS_FOCUS_ENABLED==='true',support:process.env.EDU_CAMPUS_SUPPORT_ENABLED==='true',community:process.env.EDU_CAMPUS_COMMUNITY_ENABLED==='true',business:process.env.EDU_CAMPUS_BUSINESS_ENABLED==='true'}} publicPresence={process.env.EDU_CAMPUS_VISITOR_QA_ENABLED==='true'&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://vjmjhaidlqkmascdjocw.supabase.co'} operator={(!staff||asAdmin)&&!!await getOperatorUser('members',user)}/>;return <WorkspaceLive/>;}
