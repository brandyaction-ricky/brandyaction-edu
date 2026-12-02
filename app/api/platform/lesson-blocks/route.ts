import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { uuid } from '@/lib/edu-workflows';
import { assessBlockCompletion, gradeBlockQuiz, publicLessonBlocks, validateBlockAnswers, validateLessonBlocks } from '@/lib/lesson-blocks';
import { readAlumniPractice } from '@/lib/alumni-practice-server';
import { assertParticipationOpen } from '@/lib/alumni-access-server';

const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
function fail(message: string, status = 400): never { throw Object.assign(new Error(message), { status }); }
function requiredId(value: unknown): string { if (!uuid(value)) fail('학습과 저장 요청을 확인해 주세요.'); return value as string; }
function optionalId(value: unknown) { return value == null ? null : requiredId(value); }
async function readBody(request: Request) {
  const maximum = 2_100_000;
  if (Number(request.headers.get('content-length')) > maximum) fail('입력 내용이 너무 큽니다.', 413);
  const reader = request.body?.getReader();
  if (!reader) fail('입력 형식을 확인해 주세요.');
  const decoder = new TextDecoder(), pieces: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); fail('입력 내용이 너무 큽니다.', 413); }
      pieces.push(decoder.decode(value, { stream: true }));
    }
    pieces.push(decoder.decode());
  } finally { reader.releaseLock(); }
  try { return JSON.parse(pieces.join('')); } catch { fail('입력 형식을 확인해 주세요.'); }
}
function failure(error: unknown) {
  const e = error as { status?: number; message?: string };
  const known: Record<string, [string, number]> = {
    EDITION_BASELINE_PINNED: ['기수 기본판으로 고정된 수업입니다. 변경 내용을 초안에 저장한 후 기수별 커리큘럼 판 관리에서 발행해 주세요.',409],
    ALUMNI_PARTICIPATION_CLOSED: ['졸업 후 공식 제출과 멘토 검수는 종료됩니다. 개인 실습은 계속 이용할 수 있습니다.', 403],
    ONGOING_INVALID: ['지속 챌린지는 자체 완료 방식으로 설정하고 일차 진행 번호를 비워 주세요.', 400],
    ONGOING_PERIOD_REQUIRED: ['지속 챌린지의 기간별 답변 화면을 다시 열어 주세요.', 409],
    BLOCK_FORBIDDEN: ['이 학습에 접근할 권한이 없습니다.', 403],
    BLOCK_NOT_FOUND: ['학습 내용을 찾을 수 없습니다.', 404],
    BLOCK_CONTENT_CHANGED: ['수업 내용이 변경되었습니다. 작성한 답변은 보관하고 최신 수업을 다시 열어 주세요.', 409],
    BLOCK_DRAFT_CHANGED: ['다른 화면에서 답변을 저장했습니다. 현재 입력을 보관하고 저장된 답변을 확인해 주세요.', 409],
    BLOCK_REQUEST_REUSED: ['이미 사용한 저장 요청입니다. 내용을 확인한 뒤 다시 저장해 주세요.', 409],
    BLOCK_FILE_INVALID: ['다른 수강권의 첨부파일을 사용할 수 없습니다.', 400],
    BLOCK_MEDIA_INVALID: ['파일 업로드가 끝났는지, 같은 상품의 자료인지 확인해 주세요.', 400],
    BLOCK_INVALID: ['저장할 내용을 확인해 주세요.', 400],
    BLOCK_ALREADY_SUBMITTED: ['이미 제출한 답변입니다. 제출 기록을 다시 확인해 주세요.', 409],
    BLOCK_REVIEW_CHANGED: ['제출 상태가 바뀌었습니다. 최신 답변과 검토 결과를 다시 확인해 주세요.', 409],
    BLOCK_LESSON_LOCKED: ['아직 열리지 않은 학습입니다. 이전 학습 완료 또는 운영자의 주차 공개를 기다려 주세요.', 403],
    BLOCK_PROGRESSION_DUPLICATE: ['같은 상품에 동일한 학습 종류·일차가 이미 있습니다. 학습 번호를 확인해 주세요.', 409],
    BLOCK_REQUIREMENTS_MISSING: ['필수 질문과 체크리스트를 완료해 주세요.', 422],
    BLOCK_QUIZ_NOT_PASSED: ['시험 통과 기준을 확인하고 다시 풀어 주세요.', 422],
  };
  const match = known[e.message ?? ''];
  if (match) return reply({ error: match[0], code: e.message }, match[1]);
  if (e.status && e.status < 500) return reply({ error: e.message }, e.status);
  // Database errors can include content/keys. Never echo or log raw DB errors.
  return reply({ error: '학습 정보를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503);
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return reply({ error: '로그인이 필요합니다.' }, 401);
    const params = new URL(request.url).searchParams;
    const db = createAdminClient();
    if (params.get('campus') === '1') {
      const { cohortReaderEnabled } = await import('@/features/campus/cohort-reader');
      const { data: owned, error } = await db.from('enrollments').select('cohort_id')
        .eq('id', requiredId(params.get('enrollment'))).eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (!owned || !await cohortReaderEnabled(db, owned.cohort_id))
        return reply({ error: '이 기수의 수업은 기존 강의실에서 열어 주세요.' }, 403);
    }
    if (params.get('action') === 'progression') {
      const { data, error } = await db.rpc('edu_read_lesson_progression', { p_actor: user.id, p_enrollment: requiredId(params.get('enrollment')) });
      if (error) throw error;
      return reply({ lessons: data });
    }
    if (params.has('submission')) {
      const { data, error } = await db.rpc('edu_read_block_submission', {
        p_actor: user.id, p_submission: requiredId(params.get('submission')), p_enrollment: requiredId(params.get('enrollment')),
      });
      if (error) throw error;
      return reply({ ...data, document: publicLessonBlocks(validateLessonBlocks(data.document)) });
    }
    const read = (enrollmentId: string | null) => db.rpc('edu_read_lesson_blocks', {
      p_actor: user.id, p_lesson: requiredId(params.get('lesson')), p_enrollment: enrollmentId, p_revision: optionalId(params.get('revision')),
    });
    let { data, error } = await read(optionalId(params.get('enrollment')));
    // Staff and admins open lessons their own enrollment has not unlocked yet (CEO 11-18) as a read-only preview.
    // The RPC itself only allows the enrollment-free read to lesson editors, so a member cannot take this path.
    const staffPreview = error?.message === 'BLOCK_LESSON_LOCKED' && !params.get('revision') && ['admin', 'staff'].includes(String((user as { role?: string }).role));
    if (staffPreview) ({ data, error } = await read(null));
    if (error) throw error;
    if (!data) fail('학습 내용을 찾을 수 없습니다.', 404);
    const document = data.document ? validateLessonBlocks(data.document) : null;
    const enrollment = optionalId(params.get('enrollment'));
    const practice = enrollment && data.revision ? await readAlumniPractice(db, user.id, requiredId(params.get('lesson')), enrollment, data.revision) : null;
    let campus;
    if (params.get('campus') === '1' && enrollment && data.revision === data.currentRevision) {
      const studentDb = await createClient();
      const fields = document ? 'resource_name,resource_storage_path' : 'resource_name,resource_storage_path,body_text,external_url,vod_url';
      const {data: row, error} = await studentDb.from('curriculum_lessons')
        .select(`description,updated_at,lesson_contents(${fields})`).eq('id', requiredId(params.get('lesson'))).single();
      if (error) throw error;
      const {description, updated_at, lesson_contents} = row as unknown as {
        description: string | null; updated_at: string; lesson_contents: Record<string,string | null> | null;
      };
      const content = Array.isArray(lesson_contents) ? lesson_contents[0] : lesson_contents;
      campus = { description, updatedAt: updated_at,
        resourceName: content?.resource_storage_path ? content.resource_name || '학습 자료' : null,
        ...(!document && { body: content?.body_text || '', video: content?.vod_url || '', link: content?.external_url || '' }),
      };
    }
    if (staffPreview) return reply({ ...data, ...(campus && {campus}), editable: false, draft: null, previousDrafts: [], submission: null, submissions: [], practice: null, staffPreview: true, document: document && publicLessonBlocks(document) });
    return reply({ ...data, ...(campus && {campus}), practice, document: document && (data.editable === true ? document : publicLessonBlocks(document)) });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get('origin') !== new URL(request.url).origin) fail('허용되지 않은 요청입니다.', 403);
    const user = await getAuthenticatedUser();
    if (!user) return reply({ error: '로그인이 필요합니다.' }, 401);
    const body = await readBody(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('입력 형식을 확인해 주세요.');
    const lesson = requiredId(body.lessonId), db = createAdminClient();
    if (body.action === 'document') {
      const { data, error } = await db.rpc('edu_save_lesson_blocks', {
        p_actor: user.id, p_lesson: lesson, p_expected_revision: optionalId(body.expectedRevision),
        p_new_revision: requiredId(body.requestId), p_document: validateLessonBlocks(body.document),
      });
      if (error) throw error;
      return reply(data);
    }
    if (!['draft', 'practice-draft', 'grade', 'submit', 'reopen'].includes(body.action)) fail('요청 종류를 확인해 주세요.');
    const enrollment = requiredId(body.enrollmentId), revision = requiredId(body.revision);
    if (body.action !== 'practice-draft' && body.action !== 'grade') await assertParticipationOpen(user.id, enrollment);
    // A learner who has not saved yet cannot read the retired revision. Check access
    // against the current lesson first, then reject a stale write before using its values.
    const loaded = await db.rpc('edu_read_lesson_blocks', { p_actor: user.id, p_lesson: lesson, p_enrollment: enrollment, p_revision: null });
    if (loaded.error) throw loaded.error;
    if (!loaded.data?.document) fail('학습 내용을 찾을 수 없습니다.', 404);
    if (loaded.data.currentRevision !== revision) throw new Error('BLOCK_CONTENT_CHANGED');
    const document = validateLessonBlocks(loaded.data.document);
    if (body.action === 'reopen') {
      if (loaded.data.submission?.id !== requiredId(body.submissionId)) throw new Error('BLOCK_REVIEW_CHANGED');
      const { data, error } = await db.rpc('edu_decide_lesson_blocks', {
        p_actor: user.id, p_submission: body.submissionId, p_expected_state: requiredId(body.expectedStateId),
        p_request: requiredId(body.requestId), p_decision: 'reopened', p_feedback: '',
      });
      if (error) throw error;
      return reply(data);
    }
    if (body.action === 'submit') {
      const writeId = requiredId(body.writeId), requestId = requiredId(body.requestId);
      if (loaded.data.draft?.writeId !== writeId) throw new Error('BLOCK_DRAFT_CHANGED');
      // Only the acknowledged, server-stored draft is submitted. Client scores,
      // completion flags and a different values object are never authoritative.
      const savedValues = validateBlockAnswers(loaded.data.draft.values, document);
      const assessment = assessBlockCompletion(document, savedValues);
      if (!assessment.ready) {
        // Say what is missing: up to two required items, and quiz questions by their number across the lesson.
        const wrong = assessment.quizzes.flatMap(q => q.results).map((r, i) => r.answered && !r.correct ? i + 1 : 0).filter(Boolean);
        const labels = assessment.missing.map(m => m.label.length > 30 ? m.label.slice(0, 30) + '…' : m.label);
        const parts = [labels.length ? `빠진 필수 항목: ${labels.slice(0, 2).join(', ')}${labels.length > 2 ? ` 외 ${labels.length - 2}개` : ''}` : '', wrong.length && (document.completion?.requireQuizPass ?? true) ? `쪽지시험 ${wrong.join('·')}번을 다시 풀어 주세요` : ''].filter(Boolean);
        return reply({ error: parts.length ? parts.join(' / ') : '필수 항목과 시험 통과 기준을 확인해 주세요.', code: 'BLOCK_REQUIREMENTS_MISSING', assessment }, 422);
      }
      const { data, error } = await db.rpc('edu_submit_lesson_blocks', {
        p_actor: user.id, p_lesson: lesson, p_enrollment: enrollment, p_revision: revision,
        p_write: writeId, p_request: requestId, p_values: savedValues,
      });
      if (error) throw error;
      return reply(data);
    }
    const values = validateBlockAnswers(body.values, document);
    if (body.action === 'grade') {
      const block = document.blocks.find(block => block.id === body.blockId && block.type === 'quiz');
      if (!block) fail('시험을 찾을 수 없습니다.', 404);
      const answers = values.blocks[block.id];
      return reply({ revision, blockId: block.id, result: gradeBlockQuiz(block, typeof answers === 'object' ? answers : {}) });
    }
    const { data, error } = await db.rpc(body.action === 'practice-draft' ? 'edu_save_alumni_practice' : 'edu_save_block_draft', {
      p_actor: user.id, p_lesson: lesson, p_enrollment: enrollment, p_revision: revision,
      p_expected_write: optionalId(body.expectedWriteId), p_write: requiredId(body.requestId), p_values: values,
    });
    if (error) throw error;
    return reply(data);
  } catch (error) { return failure(error); }
}
