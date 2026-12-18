import { createAdminClient } from '@/lib/supabase/admin';
import { getOperatorUser } from '@/lib/operator-permissions';
import { previewParts } from '@/lib/course-preview';

const valid = (id: unknown): id is string => typeof id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
const unavailable = () => reply({ error: '잠시 후 다시 시도해 주세요.' }, 503);

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || request.headers.get('sec-fetch-site') === 'cross-site') return reply({}, 403);
  const body = await request.json().catch(() => null);
  if (!valid(body?.course) || !valid(body?.lesson)) return reply({}, 400);
  try {
    const { data, error } = await createAdminClient().rpc('edu_open_course_preview', { p_course: body.course, p_lesson: body.lesson });
    if (error) return unavailable();
    if (!data) return reply({ error: '공개된 미리보기 수업이 아닙니다.' }, 404);
    return reply({ parts: previewParts(data) });
  } catch { return unavailable(); }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const lesson = params.get('lesson'), course = params.get('course'), cohort = params.get('cohort');
  try {
    if (valid(lesson)) {
      if (!await getOperatorUser('products')) return reply({}, 403);
      const { data, error } = await createAdminClient().from('edu_lesson_preview_views').select('view_count').eq('lesson_id', lesson).maybeSingle();
      return error ? unavailable() : reply({ views: data?.view_count ?? 0 });
    }
    if (!valid(course) || (cohort && !valid(cohort))) return reply({}, 400);
    const db = createAdminClient();
    const product = await db.from('courses').select('id').eq('id',course).eq('status','published').is('archived_at',null).maybeSingle();
    if (product.error) return unavailable();
    if (!product.data) return reply({}, 404);
    const [files, live] = await Promise.all([
      db.from('lesson_contents').select('lesson_id,curriculum_lessons!inner(id,curriculum_weeks!inner(id))', { head:true, count:'exact' })
        .not('resource_storage_path','is',null).neq('resource_storage_path','')
        .eq('curriculum_lessons.is_published', true).is('curriculum_lessons.archived_at', null)
        .eq('curriculum_lessons.curriculum_weeks.course_id', course).eq('curriculum_lessons.curriculum_weeks.is_published', true)
        .is('curriculum_lessons.curriculum_weeks.archived_at',null).is('curriculum_lessons.curriculum_weeks.curriculum_track_id',null),
      cohort ? db.from('cohort_sessions').select('id,cohorts!inner(id)', { head:true, count:'exact' })
        .eq('cohort_id',cohort).eq('is_public',true).eq('cohorts.course_id',course).is('cohorts.archived_at',null) : null,
    ]);
    if (files.error || live?.error) return unavailable();
    return reply({ files: files.count, live: live?.count ?? 0 });
  } catch { return unavailable(); }
}
