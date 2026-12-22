import { getAuthenticatedUser } from '@/lib/server-auth';
import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { readFeedbackAudience } from '@/lib/live-feedback-server';
import { replayFields } from '@/lib/feedback-replays';

const table = 'edu_live_feedback_replays';
const summary = 'id,live_date,title,topic,minutes';
const reply = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
});
const fail = (error: string, status = 400) => reply({ error }, status);
const denied = () => fail('녹화본을 이용할 권한이 없습니다.', 403);
const guest = () => fail('로그인해 주세요.', 401);

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return guest();
    const mode = new URL(request.url).searchParams.get('mode') || 'list';
    if (!['list','latest','manage'].includes(mode)) return fail('목록을 확인해 주세요.');
    const admin = mode === 'manage';
    if (admin ? !await getOperatorUser('members', user) : !await readFeedbackAudience(user)) return denied();

    const db = createAdminClient();
    const columns = mode === 'latest' ? summary : summary + ',video_url' + (admin ? ',published,revision' : '');
    const items = [];
    const size = mode === 'latest' ? 1 : 250;
    for (let start = 0; ; start += size) {
      const query = db.from(table).select(columns);
      if (!admin) query.eq('published', true);
      const { data, error } = await query.order('live_date', { ascending: false })
        .order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(start, start + size - 1);
      if (error || !data) throw error;
      items.push(...data);
      if (size === 1 || data.length < size) break;
    }
    return reply({ items });
  } catch { return fail('녹화본을 불러오지 못했습니다.', 503); }
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return denied();
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('잘못된 요청입니다.', 415);
  try {
    const user = await getAuthenticatedUser();
    if (!user) return guest();
    if (!await getOperatorUser('members', user)) return denied();
    const raw = await request.text();
    if (raw.length > 8000) return fail('입력 내용을 줄여 주세요.', 413);
    let input;
    try { input = JSON.parse(raw); } catch { return fail('입력 내용을 확인해 주세요.'); }
    const { action, id, revision } = input ?? {};
    if (!['create','update','hide','delete'].includes(action)) return fail('요청을 확인해 주세요.');
    if (action !== 'create' && (typeof id !== 'string' || !uuid.test(id) || typeof revision !== 'string' || !uuid.test(revision)))
      return fail('대상 녹화본을 확인해 주세요.');

    const recordings = createAdminClient().from(table);
    let mutation;
    if (action === 'delete') {
      mutation = recordings.delete().eq('id', id).eq('revision', revision);
    } else if (action === 'hide') {
      mutation = recordings.update({ published: false, revision: crypto.randomUUID() }).eq('id', id).eq('revision', revision);
    } else {
      const fields = replayFields(input);
      if (typeof fields === 'string') return fail(fields);
      const values = { ...fields, revision: crypto.randomUUID(),
        reviewed_at: fields.published ? new Date().toISOString() : null,
        reviewed_by: fields.published ? user.id : null };
      mutation = action === 'create' ? recordings.insert(values) : recordings.update(values).eq('id', id).eq('revision', revision);
    }
    const { data, error } = await mutation.select('id').maybeSingle();
    if (error) throw error;
    if (!data) return fail('다른 관리자가 변경한 녹화본입니다. 목록을 새로고침해 주세요.', 409);
    return reply({ id: data.id });
  } catch { return fail('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503); }
}
