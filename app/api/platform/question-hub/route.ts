import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { hubBody, hubEnabled, hubError, hubFail, hubId, hubReply } from '@/lib/question-hub-server';
import { questionCategories, questionTitle } from '@/lib/question-hub';
async function actor() { hubEnabled(); const user = await getAuthenticatedUser(); if (!user) hubFail('로그인이 필요합니다.', 401); return user; }
export async function GET(request: Request) {
  try {
    const user = await actor(), params = new URL(request.url).searchParams, db = createAdminClient();
    const mode = params.get('mode') || 'mine', page = Number(params.get('page') || 0);
    if (!Number.isInteger(page) || page < 0 || page > 10000) hubFail('페이지를 확인해 주세요.');
    if (mode === 'reply-notifications') {
      if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && !await (await import('@/features/edu-community/access')).questionBoard(user.id)) return hubReply({count:0,questions:[]});
      const r = await db.rpc('edu_unread_mentor_replies', { p_actor: user.id }).abortSignal(AbortSignal.timeout(5000));
      if (r.error) throw r.error;
      return hubReply(r.data);
    }
    if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && (mode === 'public' || mode === 'shared')) await (await import('@/features/edu-community/access')).requireForumQuestions(user.id,'read');
    if (mode === 'public') {
      const query = params.get('q') || ''; if (query.length > 500) hubFail('검색어가 너무 깁니다.');
      const r = await db.rpc('edu_read_cohort_questions', { p_actor: user.id, p_query: query, p_enrollment: hubId(params.get('enrollment'), true), p_lesson: hubId(params.get('lesson'), true), p_page: page, p_include_own: false });
      if (r.error) throw r.error;
      if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true') return hubReply((await import('@/features/edu-community/access')).maskSharedText(r.data));
      return hubReply(r.data);
    }
    if (mode === 'shared') {
      const query = params.get('q') || ''; if (query.length > 1000) hubFail('검색어가 너무 깁니다.');
      const r = await db.rpc('edu_search_shared_answers', { p_actor: user.id, p_query: query, p_enrollment: hubId(params.get('enrollment'), true), p_lesson: hubId(params.get('lesson'), true), p_page: page });
      if (r.error) throw r.error;
      if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true') return hubReply((await import('@/features/edu-community/access')).maskSharedText(r.data));
      return hubReply(r.data);
    }
    if (mode === 'contexts') {
      const access = await db.rpc('edu_question_contexts', { p_actor: user.id });
      if (access.error) throw access.error;
      const contexts = (access.data || []) as { enrollment_id:string; lesson_id:string; label:string; recent:boolean }[];
      const ids = [...new Set(contexts.map(c=>c.lesson_id))];
      const dayNumbers = new Map<string,number>();
      for(let start=0;start<ids.length;start+=200) {
        const lessons=await db.from('curriculum_lessons').select('id,day_number').in('id',ids.slice(start,start+200));
        if(lessons.error)throw lessons.error;
        for(const lesson of lessons.data || []) if(Number.isInteger(lesson.day_number))dayNumbers.set(lesson.id,lesson.day_number);
      }
      return hubReply({contexts:contexts.map(c=>({enrollmentId:c.enrollment_id,lessonId:c.lesson_id,classLabel:c.label.split(/ · \d+주차 · /)[0],label:(dayNumbers.has(c.lesson_id)?dayNumbers.get(c.lesson_id)+'일차 · ':'')+c.label,recent:c.recent}))});
    }
    if (mode !== 'mine') hubFail('조회 항목을 확인해 주세요.');
    let read = db.from('edu_questions').select('id,title,content,answer,status,is_resolved,created_at,learning_context,image_id,sharing_requested,category,visibility').eq('user_id', user.id).eq('is_archived', false).order('created_at', { ascending: false }).order('id').range(page * 20, page * 20 + 20);
    if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && !await (await import('@/features/edu-community/access')).questionBoard(user.id)) read = read.neq('category','learning');
    if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && params.get('scope') === 'learning') read = read.eq('category','learning');
    const target = hubId(params.get('question'), true); if (target) read = read.eq('id', target);
    const r = await read;
    if (r.error) throw r.error; return hubReply({ questions: (r.data || []).slice(0, 20), hasMore: (r.data || []).length > 20 });
  } catch (e) { return hubError(e); }
}
export async function POST(request: Request) {
  try {
    const user = await actor(), body = await hubBody(request);
    if (body.action === 'read-replies') {
      if (!Array.isArray(body.answerIds) || body.answerIds.length < 1 || body.answerIds.length > 20) hubFail('답변 정보를 확인해 주세요.');
      const r = await createAdminClient().rpc('edu_mark_mentor_replies_read', {
        p_actor: user.id, p_question: hubId(body.questionId), p_answers: body.answerIds.map((answerId: unknown) => hubId(answerId)),
      }).abortSignal(AbortSignal.timeout(5000));
      if (r.error) throw r.error;
      return hubReply({ ok: true });
    }
    if (typeof body.content !== 'string' || body.content.length > 10000 || typeof body.title !== 'string' || body.title.length > 200 || !Object.hasOwn(questionCategories, body.category) || typeof body.share !== 'boolean') hubFail('질문 내용을 확인해 주세요.');
    if (body.imageId && process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED !== 'true') hubFail('이미지 첨부를 사용할 수 없습니다.');
    if (body.visibility !== undefined && !['private', 'cohort'].includes(body.visibility)) hubFail('공개 범위를 확인해 주세요.');
    if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && body.category === 'learning') await (await import('@/features/edu-community/access')).requireForumQuestions(user.id,'write');
    const r = await createAdminClient().rpc(body.visibility === undefined ? 'edu_create_hub_question' : 'edu_create_visible_question', { p_actor: user.id, p_request: hubId(body.requestId), p_enrollment: hubId(body.enrollmentId, true), p_lesson: hubId(body.lessonId, true), p_title: questionTitle(body.content, body.title), p_content: body.content, p_image: hubId(body.imageId, true), p_category: body.category, ...(body.visibility === undefined ? { p_share: body.share } : { p_visibility: body.visibility }) });
    if (r.error) throw r.error; return hubReply({ question: r.data });
  } catch (e) { return hubError(e); }
}
