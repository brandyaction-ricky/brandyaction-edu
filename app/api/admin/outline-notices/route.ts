import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuid } from '@/lib/edu-workflows';
import { noticeImageIds, validNoticeBody } from '@/lib/outline-notice-body';
import { encodeNoticeDocument, NOTICE_BLOCK_PREFIX, noticeMediaReferences, prepareNoticeDocument } from '@/lib/notice-block-document';
import { hubBody, hubError } from '@/lib/question-hub-server';

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
export async function GET(request: Request) {
  try {
    if (!(await getOperatorUser('products')))
      return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    const cohort = new URL(request.url).searchParams.get('cohort');
    if (!uuid(cohort)) return reply({ error: '기수를 선택해 주세요.' }, 400);
    const rows = await createAdminClient()
      .from('edu_curriculum_outline_notices')
      .select('id,independent,week_id,lesson_id,placement,kind,title,body,author_document,published,version,source_lesson_id')
      .eq('cohort_id', cohort)
      .order('outline_rank').order('created_at')
      .order('id');
    if (rows.error) throw rows.error;
    return reply({ notices: rows.data.map(({author_document, ...row}) => ({...row, body:author_document ? encodeNoticeDocument(author_document) : row.body})) });
  } catch {
    return reply({ error: '공지 목록을 불러오지 못했습니다.' }, 503);
  }
}
export async function POST(request: Request) {
  try {
    if (!(await getOperatorUser('products')))
      return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    const b = await hubBody(request, 2400000);
    if (
      !uuid(b.id) ||
      !uuid(b.cohort) ||
      (!uuid(b.lesson_id) && !uuid(b.week_id)) || (uuid(b.lesson_id) && uuid(b.week_id)) ||
      (b.placement !== undefined && !['before', 'after'].includes(b.placement)) ||
      !['notice', 'required','appendix'].includes(String(b.kind)) ||
      (b.version === 0 && !uuid(b.week_id) && b.independent !== true) ||
      typeof b.title !== 'string' ||
      !b.title.trim() ||
      b.title.length > 160 ||
      typeof b.body !== 'string' ||
      !b.body.trim() ||
      (!b.body.startsWith(NOTICE_BLOCK_PREFIX) && !validNoticeBody(b.body)) ||
      (b.source_lesson_id != null && !uuid(b.source_lesson_id)) ||
      (b.source_revision != null && !uuid(b.source_revision)) ||
      typeof b.published !== 'boolean' ||
      typeof b.version !== 'number' ||
      !Number.isSafeInteger(b.version) ||
      b.version < 0
    )
      return reply({ error: '기수, 위치, 제목과 본문을 확인해 주세요.' }, 400);
    const db = createAdminClient();
    let prepared;
    let media: Map<string,string>;
    try {
      if (b.body.startsWith(NOTICE_BLOCK_PREFIX)) prepared = prepareNoticeDocument(b.body);
      media = prepared ? noticeMediaReferences(prepared.document) : new Map(noticeImageIds(b.body).map(id => [id,'image']));
    } catch (error) {
      return reply({error:error instanceof Error ? error.message : '글에 넣은 항목을 확인해 주세요.'},400);
    }
    if (media.size) {
      const cohort = await db.from('cohorts').select('course_id').eq('id', b.cohort).single();
      if (cohort.error) throw cohort.error;
      const ids = [...media.keys()];
      for (let start = 0; start < ids.length; start += 50) {
        const batch = ids.slice(start, start + 50);
        const files = await db.from('edu_lesson_media').select('id,kind').in('id', batch)
          .eq('course_id', cohort.data.course_id).not('ready_at', 'is', null);
        if (files.error) throw files.error;
        if (files.data.length !== batch.length || files.data.some(f => media.get(f.id) !== f.kind))
          return reply({error:'이 과정에 업로드를 완료한 자료를 선택해 주세요.'},400);
      }
    }
    const values = {
      lesson_id: b.lesson_id || null,
      week_id: b.week_id || null,
      kind: b.kind,
      placement: b.week_id ? 'before' : b.placement ?? 'after',
      title: b.title.trim(),
      body: prepared?.body ?? b.body.trim(),
      author_document: prepared?.document.blocks.some(block => block.quiz) ? prepared.document : null,
      published: b.published,
    };
    const table = db.from('edu_curriculum_outline_notices');
    const write = b.version
      ? table
          .update(values)
          .eq('cohort_id', b.cohort)
          .eq('id', b.id)
          .eq('version', b.version)
      : table.insert({ ...values, independent: Boolean(b.week_id || b.independent === true), source_lesson_id: b.source_lesson_id || null, source_revision: b.source_revision || null, id: b.id, cohort_id: b.cohort });
    const result = await write.select('id').maybeSingle();
    if (result.error?.message === 'NOTICE_SOURCE_CHANGED') return reply({ error: '원본 수업이 변경됐습니다. 글을 다시 끌어와 최신 본문을 확인해 주세요.' }, 409);
    if (result.error?.message.includes('INVALID_OUTLINE_LOCATION'))
      return reply({ error: '이 기수의 수업을 선택해 주세요.' }, 400);
    if (result.error?.code === '23505' || (!result.error && !result.data))
      return reply(
        { error: '공지 목록을 다시 열어 최신 내용을 확인해 주세요.' },
        409,
      );
    if (result.error) throw result.error;
    return reply({ id: b.id });
  } catch (error) {
    return hubError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await getOperatorUser('products');
    if (!actor) return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    const b = await hubBody(request);
    if (!uuid(b.id) || !uuid(b.cohort) || !Number.isSafeInteger(b.version) || b.version < 1 || b.version > 2147483647)
      return reply({ error: '삭제할 글과 기수를 확인해 주세요.' }, 400);
    const { data, error } = await createAdminClient().rpc('edu_delete_outline_notice', {
      p_actor: actor.id, p_cohort: b.cohort, p_notice: b.id, p_version: b.version,
    });
    if (error?.code === '42501') return reply({ error: '상품 관리 권한이 필요합니다.' }, 403);
    if (error) throw error;
    if (!data) return reply({ error: '이미 삭제됐거나 변경된 글입니다. 목차에서 다시 확인해 주세요.' }, 409);
    return reply({ id: b.id });
  } catch (error) {
    return hubError(error);
  }
}
