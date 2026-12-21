import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { maskReviewContacts } from '@/lib/previous-reviews';
import { getOperatorUser } from '@/lib/operator-permissions';
import { hubFail } from '@/lib/question-hub-server';

export async function forumActor() {
  if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED !== 'true') hubFail('준비 중입니다.', 404);
  const user = await getAuthenticatedUser();
  if (!user) hubFail('로그인이 필요합니다.', 401);
  return user;
}

export async function forumCall(
  actor: string,
  fn: 'read' | 'write' | 'manage',
  input: Record<string, unknown>,
) {
  const { data, error } = await createAdminClient().rpc('edu_forum_' + fn, {
    p_actor: actor,
    p_input: input,
  });
  if (!error) return data;
  switch (error.message) {
    case 'FORUM_DENIED':
      hubFail('이 게시판을 이용할 권한이 없습니다.', 403);
    case 'FORUM_MEETING':
      hubFail('참석한 모임을 선택해 주세요.');
    case 'FORUM_MEMBER':
      hubFail('해당 이메일로 가입한 수강생 계정을 확인해 주세요.');
    case 'FORUM_LIMIT':
      hubFail('최근 24시간 동안 사진 100장을 올렸어요. 나중에 다시 시도해 주세요.', 429);
    case 'FORUM_STALE':
      hubFail('글이 바뀌었습니다. 다시 열어 내용을 확인해 주세요.', 409);
    case 'FORUM_INVALID':
      hubFail('항목과 공개 범위를 확인해 주세요.');
  }
  if (error.code === '23505') hubFail('이미 등록된 항목입니다.', 409);
  if (/^22|^235/.test(error.code)) hubFail('입력값을 확인해 주세요.');
  throw error;
}

export async function questionBoard(actor: string) {
  const { data, error } = await createAdminClient().rpc('edu_forum_access', { p_actor: actor });
  if (error) throw error;
  return data?.find((row: { id: string }) => row.id === 'questions');
}

// Only personal support and authorized support staff can skip board membership.
// The existing question and image RPCs still enforce ownership and operator permissions.
export async function requireForumQuestions(
  actor: string,
  permission: 'read' | 'write' | 'reply',
  question?: string,
) {
  if (process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED !== 'true') return;
  const db = createAdminClient();
  if (question) {
    const support = await db
      .from('edu_questions')
      .select('user_id')
      .eq('id', question)
      .neq('category', 'learning')
      .maybeSingle();
    if (support.error) throw support.error;
    if (support.data && (support.data.user_id === actor || (await getOperatorUser('members'))?.id === actor))
      return;
  }
  const board = await questionBoard(actor);
  if (
    !board ||
    (permission === 'write' && !board.can_write) ||
    (permission === 'reply' && !board.can_comment)
  )
    hubFail('수업 질문을 이용할 권한이 없습니다. 일반 문의는 이용할 수 있어요.', 403);
}

// Never mutate stored questions, support messages, links or identifiers.
export function maskSharedText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSharedText);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      typeof item === 'string' && ['title', 'content', 'answer', 'body'].includes(key)
        ? maskReviewContacts(item)
        : maskSharedText(item),
    ]),
  );
}
