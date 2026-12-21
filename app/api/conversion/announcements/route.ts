import { createAdminClient } from '@/lib/supabase/admin';
import { getOperatorUser } from '@/lib/operator-permissions';
import { conversionCapabilities, conversionError } from '@/lib/conversion-review-server';
import { recruitmentPeriod } from '@/lib/recruitment-rooms';

const table = 'edu_recruitment_announcements';
const projection = 'period_id,version,body';
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

async function operator() {
  if (!conversionCapabilities(process.env).enabled)
    conversionError('전환 관리 기능이 활성화되지 않았습니다.', 404);
  const user = await getOperatorUser('marketing');
  if (!user?.permissions.products) conversionError('마케팅·상품 관리 권한이 필요합니다.', 403);
  return user;
}
function failure(error: unknown) {
  const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 503;
  return reply(
    {
      error:
        error instanceof Error && [400, 403, 404, 409, 413].includes(status)
          ? error.message
          : '공지 저장 상태를 확인하지 못했습니다. 다시 불러와 주세요.',
    },
    status,
  );
}
function key(value: unknown) {
  try {
    return recruitmentPeriod(value);
  } catch {
    conversionError('모집 구분 코드를 확인해 주세요.');
  }
}
async function latest(period: string) {
  const { data, error } = await createAdminClient()
    .from(table)
    .select(projection)
    .eq('period_id', period)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}
export async function GET(request: Request) {
  try {
    await operator();
    return reply({ draft: await latest(key(new URL(request.url).searchParams.get('period'))) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get('origin') !== new URL(request.url).origin)
      conversionError('요청 출처를 확인해 주세요.', 403);
    const user = await operator();
    const raw = await request.text();
    if (raw.length > 20000) conversionError('공지 내용을 줄여 주세요.', 413);
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      conversionError('요청 형식을 확인해 주세요.');
    }
    const period = key(input?.period),
      body = input?.body,
      expected = input?.expected_version;
    if (typeof body !== 'string' || !body.trim() || body.length > 6000 || body.includes('\0'))
      conversionError('공지 문구를 1~6,000자로 입력해 주세요.');
    const prior = await latest(period);
    const conflict = '다른 작업자가 먼저 저장했습니다. 작성한 문구를 복사한 뒤 다시 불러오세요.';
    if ((prior?.version ?? 0) !== expected) conversionError(conflict, 409);
    // Concurrent writers of the same next revision contend on the database primary key.
    const { data, error } = await createAdminClient()
      .from(table)
      .insert({ period_id: period, version: expected + 1, body, created_by: user.id })
      .select(projection)
      .single();
    if (error?.code === '23505') conversionError(conflict, 409);
    if (error) throw error;
    return reply({ draft: data });
  } catch (error) {
    return failure(error);
  }
}
