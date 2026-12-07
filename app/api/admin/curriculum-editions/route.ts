import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';
import { validateAuthorPayload } from '@/lib/lesson-author-drafts';
import type { EditionNote } from '@/lib/curriculum-editions';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function GET(request: Request) {
  try {
    if (!(await getOperatorUser('products')))
      return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    const p = new URL(request.url).searchParams;
    const course = p.get('course'),
      lesson = p.get('lesson');
    if (!uuid(course)) return reply({ error: '상품을 선택해 주세요.' }, 400);
    const db = createAdminClient();
    if (lesson) {
      if (!uuid(lesson)) return reply({ error: '수업을 선택해 주세요.' }, 400);
      const scoped = await db
        .from('curriculum_lessons')
        .select('id,curriculum_weeks!inner(course_id)')
        .eq('id', lesson)
        .eq('curriculum_weeks.course_id', course)
        .maybeSingle();
      if (scoped.error) throw scoped.error;
      if (!scoped.data) return reply({ error: '수업을 찾을 수 없습니다.' }, 404);
      const head = await db
        .from('edu_lesson_author_heads')
        .select('revision,published_revision')
        .eq('lesson_id', lesson)
        .maybeSingle();
      if (head.error) throw head.error;
      if (!head.data || head.data.revision === head.data.published_revision)
        return reply({ draft: null });
      const draft = await db
        .from('edu_lesson_author_versions')
        .select('id,payload,created_at')
        .eq('id', head.data.revision)
        .eq('lesson_id', lesson)
        .single();
      if (draft.error) throw draft.error;
      return reply({
        draft: {
          id: draft.data.id,
          title: draft.data.payload?.form?.basic?.title,
          updated: draft.data.created_at,
        },
      });
    }
    const rows = await db
      .from('edu_curriculum_editions')
      .select(
        'id,title,source_cohort_id,baseline,created_at,edu_curriculum_edition_audiences(cohort_id,available_from)',
      )
      .eq('course_id', course)
      .order('created_at', { ascending: false });
    if (rows.error) throw rows.error;
    return reply({ editions: rows.data });
  } catch {
    return reply({ error: '발행 목록을 확인하지 못했습니다.' }, 503);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await getOperatorUser('products');
    if (!actor) return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    const body = await request.json();
    const schedule = body.schedule === undefined ? {} : body.schedule;
    if (
      !schedule ||
      typeof schedule !== 'object' ||
      Array.isArray(schedule) ||
      !Array.isArray(body.audience) ||
      Object.entries(schedule).some(
        ([id, time]) =>
          !body.audience.includes(id) ||
          typeof time !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(time) ||
          !Number.isFinite(Date.parse(time)),
      )
    )
      return reply({ error: '기수별 공개 시간을 확인해 주세요.' }, 400);
    const noticeTitle = body.noticeTitle ?? '';
    const noticeBody = body.noticeBody ?? '';
    if (
      typeof noticeTitle !== 'string' ||
      typeof noticeBody !== 'string' ||
      noticeTitle.length > 160 ||
      noticeBody.length > 6000 ||
      Boolean(noticeTitle.trim()) !== Boolean(noticeBody.trim())
    )
      return reply({ error: '판 공지 제목과 본문을 함께 입력해 주세요.' }, 400);
    if (
      (body.parent != null && !uuid(body.parent)) ||
      !uuid(body.id) ||
      !uuid(body.source) ||
      typeof body.title !== 'string' ||
      typeof body.baseline !== 'boolean' ||
      !Array.isArray(body.audience) ||
      !body.audience.every(uuid) ||
      !Array.isArray(body.notes) ||
      body.notes.length > 1000 ||
      !body.notes.every(
        (n: EditionNote) =>
          n &&
          uuid(n.lesson) &&
          typeof n.summary === 'string' &&
          typeof n.keep === 'string' &&
          typeof n.steps === 'string' &&
          (n.authorRevision === undefined || uuid(n.authorRevision)),
      )
    )
      return reply({ error: '기수와 변경 안내를 확인해 주세요.' }, 400);
    const db = createAdminClient();
    for (const note of body.notes as EditionNote[]) {
      if (!note.authorRevision) continue;
      const draft = await db
        .from('edu_lesson_author_versions')
        .select('payload')
        .eq('id', note.authorRevision)
        .eq('lesson_id', note.lesson)
        .single();
      if (draft.error) return reply({ error: '선택한 수업 초안을 다시 확인해 주세요.' }, 409);
      let validated;
      try {
        validated = validateAuthorPayload(draft.data.payload, true);
      } catch (error) {
        return reply(
          { error: error instanceof Error ? error.message : '선택한 초안을 확인해 주세요.' },
          400,
        );
      }
      const { form, blocks } = validated;
      if (form.format === 'material') {
        const current = await db
          .from('lesson_contents')
          .select('resource_storage_path')
          .eq('lesson_id', note.lesson)
          .maybeSingle();
        if (current.error) throw current.error;
        if (form.resourcePath !== current.data?.resource_storage_path)
          return reply({ error: '새 비공개 첨부는 수업 편집기의 파일 블록으로 등록해 주세요.' }, 400);
      }
      if (blocks.active && !blocks.document.blocks.length && !blocks.document.checklist.length)
        return reply({ error: '빈 수업입니다.' }, 400);
    }
    const result = await db.rpc('edu_publish_scheduled_curriculum_edition', {
      p_schedule: schedule,
      p_actor: actor.id,
      p_id: body.id,
      p_source: body.source,
      p_title: body.title,
      p_notice_title: noticeTitle.trim(),
      p_notice_body: noticeBody.trim(),
      p_audience: body.audience,
      p_notes: body.notes,
      p_baseline: body.baseline,
      p_parent: body.parent || null,
    });
    if (result.error) {
      if (result.error.code === '23505')
        return reply({ error: '이 기수의 수업은 이미 보관되어 있습니다.' }, 409);
      if (result.error.message.includes('EDITION_CONFLICT'))
        return reply({ error: '발행하려는 내용이 달라졌습니다. 현재 초안을 다시 선택해 주세요.' }, 409);
      if (result.error.message.includes('EDITION_NOT_PUBLIC'))
        return reply({ error: '기준 기수에 공개된 수업만 포함할 수 있습니다.' }, 400);
      if (result.error.message.includes('EDITION_INVALID'))
        return reply({ error: '판 이름·기수·변경 안내를 확인해 주세요.' }, 400);
      throw result.error;
    }
    return reply({ id: result.data });
  } catch (error) {
    return (error as { status?: number }).status === 400
      ? reply({ error: (error as Error).message }, 400)
      : reply({ error: '발행 결과를 확인하지 못했습니다. 목록을 다시 확인해 주세요.' }, 503);
  }
}

export async function PATCH(request: Request) {
  const actor = await getOperatorUser('products');
  if (!actor) return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
  const body = await request.json().catch(() => null);
  const timestamp = (value: unknown) =>
    value === null ||
    (typeof value === 'string' &&
      /(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value)));
  if (
    !body ||
    !uuid(body.edition) ||
    !uuid(body.cohort) ||
    typeof body.assigned !== 'boolean' ||
    !timestamp(body.expected) ||
    !timestamp(body.opens)
  )
    return reply({ error: '기수와 공개 시간을 확인해 주세요.' }, 400);
  const result = await createAdminClient().rpc('edu_set_reference_opening', {
    p_actor: actor.id,
    p_edition: body.edition,
    p_cohort: body.cohort,
    p_was_assigned: body.assigned,
    p_expected: body.expected,
    p_opens: body.opens,
  });
  if (!result.error) return reply({ ok: true });
  if (result.error.message.includes('EDITION_CONFLICT'))
    return reply({ error: '다른 관리자가 공개 일정을 바꿨습니다. 현재 일정을 확인해 주세요.' }, 409);
  return reply(
    { error: '공개 일정을 저장하지 못했습니다. 기수의 기존 공개 수업을 확인해 주세요.' },
    400,
  );
}
