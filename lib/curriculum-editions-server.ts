import 'server-only';
import { createAdminClient } from './supabase/admin';
import { hasLearningAccess } from './platform-rules';
import { validateAuthorPayload } from './lesson-author-drafts';
import { publicLessonBlocks, validateLessonBlocks } from './lesson-blocks';
import type { ReviewContent } from './staff-curriculum-review';

const forbidden = () =>
  Object.assign(new Error('이 수강권으로 열람할 수 없는 커리큘럼입니다.'), { status: 403 });
export async function editionAccess(actor: string, enrollment: string) {
  const db = createAdminClient();
  const { data: e, error } = await db
    .from('enrollments')
    .select(
      'id,cohort_id,course_id,status,revoked_at,access_starts_at,access_ends_at,course:courses!enrollments_course_id_fkey!inner(archived_at),cohort:cohorts!enrollments_cohort_id_fkey!inner(archived_at)',
    )
    .is('course.archived_at', null)
    .is('cohort.archived_at', null)
    .eq('id', enrollment)
    .eq('user_id', actor)
    .maybeSingle();
  if (error) throw error;
  if (!e || !hasLearningAccess(e)) throw forbidden();
  const query = db
    .from('edu_curriculum_edition_audiences')
    .select('edition:edu_curriculum_editions!inner(id,title,course_id,created_at,baseline,notice_title,notice_body)')
    .eq('cohort_id', e.cohort_id)
    .eq('edition.course_id', e.course_id);
  const result = await query;
  if (result.error) throw result.error;
  const editions = result.data
    .flatMap((row) => row.edition)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return editions;
}

export async function editionContent(
  db: ReturnType<typeof createAdminClient>,
  edition: string,
  lesson: string,
  compare = false,
) {
  const { data: row, error } = await db
    .from('edu_curriculum_edition_lessons')
    .select('revision,author_revision,body,video,external_url,resource_path,resource_name')
    .eq('edition_id', edition)
    .eq('lesson_id', lesson)
    .maybeSingle();
  if (error) throw error;
  if (!row) throw forbidden();
  let path = row.resource_path || '';
  const content: ReviewContent = {
    revision: row.revision,
    document: null,
    body: row.body || '',
    video: row.video || '',
    external: row.external_url || '',
    resourceName: path ? row.resource_name || '학습 자료' : null,
  };
  if (row.author_revision) {
    const { data, error } = await db
      .from('edu_lesson_author_versions')
      .select('payload')
      .eq('id', row.author_revision)
      .eq('lesson_id', lesson)
      .single();
    if (error) throw error;
    const { form, blocks } = validateAuthorPayload(data.payload, true);
    content.revision = row.author_revision;
    content.document = blocks.active ? publicLessonBlocks(validateLessonBlocks(blocks.document)) : null;
    content.body = form.format === 'text' ? form.bodyText : '';
    content.video = form.format === 'vod' ? form.videoUrl : '';
    content.external = form.format === 'link' ? form.externalUrl : '';
    // New private media is course-scoped below. Legacy downloads are limited to the approved published asset.
    path = form.format === 'material' && path === form.resourcePath ? path : '';
    content.resourceName = path ? form.resourceName || '학습 자료' : null;
  } else if (row.revision) {
    const { data, error } = await db
      .from('edu_lesson_block_versions')
      .select('document')
      .eq('id', row.revision)
      .eq('lesson_id', lesson)
      .single();
    if (error) throw error;
    content.document = publicLessonBlocks(validateLessonBlocks(data.document));
  }
  let firstChangedBlock: string | undefined;
  if (compare && row.author_revision && content.document) {
    const original = row.revision
      ? await db
          .from('edu_lesson_block_versions')
          .select('document')
          .eq('id', row.revision)
          .eq('lesson_id', lesson)
          .single()
      : null;
    if (original?.error) throw original.error;
    const previous = original?.data
      ? publicLessonBlocks(validateLessonBlocks(original.data.document)).blocks
      : [];
    const before = new Map(previous.map((block, index) => [block.id, { block, index }]));
    firstChangedBlock = content.document.blocks.find((block, index) => {
      const old = before.get(block.id);
      return !old || old.index !== index || JSON.stringify(old.block) !== JSON.stringify(block);
    })?.id;
  }
  return { content, path, firstChangedBlock };
}
