import { attachBankDetails } from './bank-deposit-server';
import { curriculumDayNumbers } from '@/lib/curriculum-days';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { hasLearningAccess } from '@/lib/platform-rules';
import { isGraduate } from '@/lib/alumni-access';
import type { Row } from '@/lib/platform';
import { readLearningOverviews } from '@/lib/learning-overview';
import { cohortLessonVisible, cohortWeekVisible } from '@/lib/cohort-curriculum-visibility';

export type MemberView = 'dashboard' | 'classes' | 'missions' | 'questions' | 'orders' | 'coupons' | 'resources' | 'profile' | 'messages' | 'reviews' | 'learn' | 'order-result';
export const MEMBER_ROW_LIMIT = 200;
const enrollmentViews = new Set<MemberView>(['dashboard', 'classes', 'missions', 'resources', 'reviews', 'learn']);
const learningViews = new Set<MemberView>(['dashboard', 'classes', 'missions', 'resources', 'learn']);
const missionViews = new Set<MemberView>(['dashboard', 'missions', 'learn']);
const scheduleViews = new Set<MemberView>(['dashboard', 'classes', 'learn']);

function checked(result: { data: unknown; error: { message: string } | null }, table: string): Row[] {
  if (result.error) throw new Error(result.error.message);
  const rows = (result.data || []) as Row[];
  if (rows.length > MEMBER_ROW_LIMIT) throw new Error(`${table} 자료가 한 화면의 조회 한도를 초과했습니다. 지원팀에 문의해 주세요.`);
  return rows;
}

// Hidden curriculum positions can outnumber the member-facing row limit.
// Page the server-only snapshot; the response still enforces the visible limit.
async function readCurriculumRows(readPage: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, table: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += MEMBER_ROW_LIMIT) {
    const page = checked(await readPage(from, from + MEMBER_ROW_LIMIT - 1), table);
    rows.push(...page);
    if (page.length < MEMBER_ROW_LIMIT) return rows;
  }
}

export async function readMemberPlatformData(userId: string, view: MemberView, enrollmentId = '', lessonId = ''): Promise<Record<string, Row[]>> {
  const db = await createClient();
  const admin = createAdminClient();
  const data: Record<string, Row[]> = {};
  const limit = MEMBER_ROW_LIMIT + 1;
  if (view === 'profile' || view === 'messages') return data;
  const readQuestions = async () => checked(await db.from('edu_questions').select('id,user_id,course_id,learning_context,title,content,answer,status,created_at' + (process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED === 'true' ? ',image_id' : '')).eq('user_id', userId).eq('is_archived', false).order('created_at', { ascending: false }).limit(limit), '질문');
  const readCoupons = async () => checked(await db.from('customer_coupons').select('id,user_id,coupon_id,status,issued_at,used_at,expires_at,coupon:coupons(name,code,discount_type,discount_value,ends_at)').eq('user_id', userId).order('issued_at', { ascending: false }).limit(limit), '쿠폰');
  if (enrollmentViews.has(view)) {
    let query = db.from('enrollments').select('id,user_id,course_id,cohort_id,status,access_starts_at,access_ends_at,revoked_at,created_at').eq('user_id', userId);
    if (view === 'learn') query = query.eq('id', enrollmentId);
    if (view === 'classes') {
      const [enrollments, reviews] = await Promise.all([
        query.order('created_at', { ascending: false }).limit(limit),
        db.from('reviews').select('course_id').eq('user_id', userId).limit(limit),
      ]);
      data.enrollments = checked(enrollments, '수강권');
      data.my_reviews = checked(reviews, '후기');
    } else if (view === 'dashboard') {
      // These three owner-scoped reads are independent. Starting them together
      // removes two network round trips from every dashboard navigation.
      const [enrollments, questions, coupons] = await Promise.all([
        query.order('created_at', { ascending: false }).limit(limit),
        readQuestions(),
        readCoupons(),
      ]);
      data.enrollments = checked(enrollments, '수강권');
      data.edu_questions = questions;
      data.customer_coupons = coupons;
    } else {
      data.enrollments = checked(await query.order('created_at', { ascending: false }).limit(limit), '수강권');
    }
    if (view === 'learn' && !data.enrollments.some(enrollment => hasLearningAccess(enrollment))) return { enrollments: [] };
  }
  if (view === 'questions') data.edu_questions = await readQuestions();
  if (view === 'coupons') data.customer_coupons = await readCoupons();
  if (view === 'orders' || view === 'order-result') {
    data.orders = checked(await db.from('orders').select('id,order_number,user_id,status,subtotal,discount_amount,total_amount,customer_name,customer_email,customer_phone,paid_at,cancelled_at,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit), '주문');
    await attachBankDetails(admin,data.orders,userId);
    const orderIds = data.orders.map(order => order.id);
    if (orderIds.length) {
      const [items, payments] = await Promise.all([
        db.from('order_items').select('id,order_id,course_id,cohort_id,item_name,unit_price,quantity').in('order_id', orderIds).limit(limit),
        db.from('payments').select('id,order_id,method,status,approved_amount,cancelled_amount,receipt_url,approved_at').in('order_id', orderIds).limit(limit),
      ]);
      data.order_items = checked(items, '주문 상품');
      data.payments = checked(payments, '결제');
    }
  }
  if (view === 'reviews') {
    data.my_reviews = checked(await db.from('reviews').select('id,course_id,user_id,status,rating,body,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit), '후기');
  }
  const courseIds = [...new Set([
    ...(data.enrollments || []).filter(enrollment => view !== 'resources' || hasLearningAccess(enrollment)).map(enrollment => String(enrollment.course_id)),
    ...(data.order_items || []).map(item => String(item.course_id)),
    ...(data.my_reviews || []).map(review => String(review.course_id)),
  ])];
  const cohortIds = [...new Set((data.enrollments || []).filter(enrollment => view !== 'resources' || hasLearningAccess(enrollment)).map(enrollment => String(enrollment.cohort_id)))];
  const active = (data.enrollments || []).filter(enrollment => hasLearningAccess(enrollment));
  const activeIds = active.map(enrollment => enrollment.id);
  const resourceEntry = view === 'dashboard' || view === 'classes';
  // Once enrollments are known, these reads have no dependencies on each other.
  const [courses, cohorts, weeks, progress, submissions, drafts, sessions, overviews] = await Promise.all([
    courseIds.length ? (async () => {
      const columns = view === 'resources' || resourceEntry
        ? 'id,title,slug,category,list_price,schedule_label,duration_label,resources:metadata->product_resources,digital_sections:metadata->digital_content_sections'
        : 'id,title,slug,category,list_price,schedule_label,duration_label';
      const memberColumns = resourceEntry ? columns + ',thumbnailUrl:metadata->>thumbnailUrl,thumbnail_url:metadata->>thumbnail_url' : columns;
      return checked(await admin.from('courses').select(memberColumns).in('id', courseIds).limit(limit), '상품');
    })() : null,
    cohortIds.length && learningViews.has(view) ? (async () => checked(await admin.from('cohorts').select('id,course_id,name,status,operation_start_at,operation_end_at,alumni_access_on_enroll').in('id', cohortIds).limit(limit), '기수'))() : null,
    courseIds.length && learningViews.has(view) ? (async () => readCurriculumRows((from, to) => admin.from('curriculum_weeks').select('id,course_id,curriculum_track_id,week_number,title,goal,is_published,display_order,archived_at').in('course_id', courseIds).order('week_number').order('id').range(from, to), '커리큘럼 주차'))() : null,
    activeIds.length && (view === 'dashboard' || view === 'classes' || view === 'learn') ? (async () => checked(await db.from('lesson_progress').select('id,enrollment_id,lesson_id,completed_at,updated_at').in('enrollment_id', activeIds).limit(limit), '학습 진도'))() : null,
    activeIds.length && missionViews.has(view) ? (async () => checked(await db.from('mission_submissions').select('id,enrollment_id,mission_id,attempt_number,status,response,submitted_at,reviewed_at,reviewer_feedback').in('enrollment_id', activeIds).limit(limit), '미션 제출'))() : null,
    activeIds.length && view === 'learn' ? (async () => checked(await db.from('edu_mission_drafts').select('id,enrollment_id,mission_id,content,url,updated_at').eq('user_id', userId).in('enrollment_id', activeIds).limit(limit), '미션 초안'))() : null,
    active.length && scheduleViews.has(view) ? (async () => checked(await admin.from('cohort_sessions').select('id,cohort_id,session_number,title,description,scheduled_at,is_public').in('cohort_id', active.map(enrollment => enrollment.cohort_id)).eq('is_public', true).order('session_number').limit(limit), '일정'))() : null,
    process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true' && active.length && (view === 'dashboard' || view === 'classes') ? (() => {
      const signal = AbortSignal.timeout(10_000);
      return readLearningOverviews(active.map(enrollment => enrollment.id), async enrollmentId => {
        const result = await admin.rpc('edu_read_lesson_progression', { p_actor: userId, p_enrollment: enrollmentId }).abortSignal(signal);
        if (result.error) throw new Error('학습 진행 상태를 확인하지 못했습니다.');
        return result.data;
      });
    })() : null,
  ]);
  if (courses) data.courses = view === 'resources' ? courses.map(course => {
    const { resources, digital_sections, ...rest } = course;
    return { ...rest, metadata: { product_resources: resources || [], digital_content_sections: digital_sections || [] } };
  }) : resourceEntry ? courses.map(course => {
    const { resources, digital_sections, ...rest } = course;
    return { ...rest, has_resources: active.some(enrollment => enrollment.course_id === course.id) &&
      ((Array.isArray(resources) && resources.length > 0) || (Array.isArray(digital_sections) && digital_sections.length > 0)) };
  }) : courses;
  if (cohorts) data.cohorts = cohorts;
  if (weeks) {
    const publishedWeeks = weeks.filter(week => week.is_published && !week.archived_at);
    const activeCohorts = [...new Set(active.map(enrollment => String(enrollment.cohort_id)))];
    const visibility = activeCohorts.length && publishedWeeks.length ? checked(await admin.from('edu_cohort_week_visibility')
      .select('cohort_id,week_id,is_published').in('cohort_id', activeCohorts).in('week_id', publishedWeeks.map(week => week.id)).limit(limit), '기수별 주차 공개') : [];
    data.edu_cohort_week_visibility = visibility;
    data.curriculum_weeks = checked({ data: publishedWeeks.filter(week => activeCohorts.some(cohortId => cohortWeekVisible(data, cohortId, week))), error: null }, '커리큘럼 주차');
  }
  if (progress) data.lesson_progress = progress;
  if (submissions) data.mission_submissions = submissions;
  if (drafts) data.edu_mission_drafts = drafts;
  const liveSessions = (sessions || []).filter(session => active.some(enrollment =>
    enrollment.cohort_id === session.cohort_id && !isGraduate(enrollment,
      (courses || []).find(course => course.id === enrollment.course_id),
      (cohorts || []).find(cohort => cohort.id === enrollment.cohort_id))));
  if (sessions) data.cohort_sessions = liveSessions;
  if (overviews) data.learning_overviews = overviews;
  // Include unpublished positions for stable numbering, but never return their rows.
  const weekIds = (data.curriculum_weeks || []).length ? (weeks || []).filter(week => !week.archived_at).map(week => week.id) : [];
  const sessionIds = liveSessions.map(session => session.id);
  // Use the authenticated owner's single active enrollment, never the route id
  // directly. Personal practice must not be added to official lesson_progress.
  const learner = view === 'learn' ? active.find(row => row.id === enrollmentId && row.user_id === userId) : undefined;
  const personal = learner && isGraduate(learner, courses?.find(row => row.id === learner.course_id), cohorts?.find(row => row.id === learner.cohort_id));
  const [lessons, sessionContents, practice] = await Promise.all([
    weekIds.length ? (async () => readCurriculumRows((from, to) => admin.from('curriculum_lessons').select('id,week_id,day_number,title,description,content_type,duration_label,is_preview,is_published,display_order,archived_at').in('week_id', weekIds).order('display_order').order('id').range(from, to), '학습'))() : null,
    sessionIds.length ? (async () => checked(await db.from('cohort_session_contents').select('session_id,live_url,replay_url').in('session_id', sessionIds).limit(limit), '라이브 주소'))() : null,
    personal && weekIds.length ? readCurriculumRows((from, to) => admin.from('edu_alumni_practice_drafts')
      .select('lesson_id').eq('enrollment_id', learner.id).order('lesson_id').order('revision').range(from, to),
      '개인 학습 기록').catch(() => null) : undefined,
  ]);
  if (lessons) {
    const days = curriculumDayNumbers({ curriculum_weeks: weeks || [], curriculum_lessons: lessons });
    const visibleWeeks = new Set((data.curriculum_weeks || []).map(week => week.id));
    const publishedLessons = lessons.filter(lesson => visibleWeeks.has(String(lesson.week_id)) && lesson.is_published && !lesson.archived_at);
    const activeCohorts = [...new Set(active.map(enrollment => String(enrollment.cohort_id)))];
    data.edu_cohort_lesson_visibility = activeCohorts.length && publishedLessons.length ? checked(await admin.from('edu_cohort_lesson_visibility')
      .select('cohort_id,lesson_id,is_published').in('cohort_id', activeCohorts).in('lesson_id', publishedLessons.map(lesson => lesson.id)).limit(limit), '기수별 학습 공개') : [];
    data.curriculum_lessons = checked({ data: publishedLessons.filter(lesson => activeCohorts.some(cohortId => cohortLessonVisible(data, cohortId, lesson)))
      .map(lesson => ({ ...lesson, curriculum_day_number: days.get(lesson.id) })), error: null }, '학습');
  }
  if (learner && practice !== undefined) {
    if (practice === null) {
      // The reading surface remains available if only the personal count failed.
      data.alumni_progress_unavailable = [{ id: learner.id }];
    } else {
      const saved = new Set(practice.map(row => row.lesson_id));
      data.alumni_practice_lessons = (data.curriculum_lessons || []).filter(row => saved.has(row.id))
        .map(row => ({ id: row.id, enrollment_id: learner.id }));
    }
  }
  if (view === 'learn' && process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED !== 'true' && active.length && data.curriculum_lessons?.length) {
    const enrollment = active[0];
    data.preserved_lesson_access = checked(await admin.from('edu_preserved_lesson_access').select('lesson_id')
      .eq('enrollment_id', enrollment.id).eq('cohort_id', enrollment.cohort_id).eq('legacy', true)
      .in('lesson_id', data.curriculum_lessons.map(lesson => lesson.id)).limit(limit), '열린 수업');
  }
  if (sessionContents) data.cohort_session_contents = sessionContents;
  if (activeIds.length && missionViews.has(view)) {
    const lessonIds = (data.curriculum_lessons || []).map(lesson => lesson.id);
    if (lessonIds.length) data.curriculum_missions = checked(await db.from('curriculum_missions').select('id,lesson_id,title,instructions,submission_type,is_required,is_published').in('lesson_id', lessonIds).eq('is_published', true).limit(limit), '미션');
  }
  if (active.length && (view === 'resources' || view === 'learn')) {
    const lessonIds = (data.curriculum_lessons || []).map(lesson => lesson.id);
    const scoped = view === 'learn' && lessonId ? lessonIds.filter(id => id === lessonId) : lessonIds;
    if (scoped.length) data.lesson_contents = checked(await db.from('lesson_contents').select('lesson_id,vod_url,resource_name,resource_storage_path,body_text,external_url').in('lesson_id', scoped).limit(limit), '학습 자료');
  }
  return data;
}
