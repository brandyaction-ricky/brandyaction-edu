import { forumActor, forumCall, maskSharedText } from '@/features/edu-community/access';
import { hubBody, hubError, hubReply, hubFail } from '@/lib/question-hub-server';
import { maskReviewContacts } from '@/lib/previous-reviews';

export async function GET(request: Request) {
  try {
    const user = await forumActor();
    const input = Object.fromEntries(new URL(request.url).searchParams);
    if (!['menu', 'feed', 'admin'].includes(input.mode)) hubFail('조회할 게시판을 확인해 주세요.');
    const data = await forumCall(user.id, 'read', input);
    // Existing posts and replies may predate the current contact filters.
    return hubReply(input.mode === 'feed' ? maskSharedText(data) : data);
  } catch (error) {
    return hubError(error);
  }
}

const management = ['settings', 'add', 'resolve', 'sponsor', 'revoke', 'attend', 'unattend'];
const actions = [
  'create',
  'edit',
  'delete',
  'comment',
  'report',
  'pin',
  'move',
  'hide',
  'restore',
  'hideComment',
  'publish',
];
export async function POST(request: Request) {
  try {
    const user = await forumActor();
    const input = await hubBody(request, 32000);
    if (![...management, ...actions].includes(input.action)) hubFail('요청을 확인해 주세요.');
    const manage = management.includes(input.action);
    if (manage && user.role !== 'admin') hubFail('관리자만 이용할 수 있습니다.', 403);
    for (const key of ['title', 'body', 'meeting', 'brand', 'name']) {
      if (input[key] === undefined) continue;
      if (typeof input[key] !== 'string' || !input[key].trim()) hubFail('내용을 입력해 주세요.');
      input[key] = maskReviewContacts(input[key].trim());
    }
    return hubReply(await forumCall(user.id, manage ? 'manage' : 'write', input));
  } catch (error) {
    return hubError(error);
  }
}
