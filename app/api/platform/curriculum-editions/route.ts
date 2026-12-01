import { getAuthenticatedUser } from '@/lib/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import type { EditionLesson } from '@/lib/curriculum-editions';
import { uuid } from '@/lib/edu-workflows';
import { editionAccess, editionContent } from '@/lib/curriculum-editions-server';
import { lessonDownloadLocation } from '@/lib/lesson-download-location';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (value: unknown, status = 200) => Response.json(value, { headers, status });
export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return reply({ error: '로그인이 필요합니다.' }, 401);
    const q = new URL(request.url).searchParams;
    const enrollment = q.get('enrollment'),
      edition = q.get('edition'),
      lesson = q.get('lesson'),
      asset = q.get('asset');
    if (
      !uuid(enrollment) ||
      (edition !== null && !uuid(edition)) ||
      (lesson !== null && (!edition || !uuid(lesson))) ||
      (asset !== null && (!lesson || !uuid(asset))) ||
      (q.has('resource') && !lesson)
    )
      return reply({ error: '열람 주소를 확인해 주세요.' }, 400);
    if (!edition) return reply({ editions: await editionAccess(actor.id, enrollment) });
    const db = createAdminClient();
    const outline = await db.rpc('edu_read_curriculum_edition_outline', {
      p_actor: actor.id,
      p_enrollment: enrollment,
      p_edition: edition,
      p_lesson: lesson,
    });
    if (outline.error?.message.includes('EDITION_FORBIDDEN'))
      return reply({ error: '이 수강권으로 열람할 수 없습니다.' }, 403);
    if (outline.error) throw outline.error;
    const visible: (EditionLesson & { course_id: string })[] = outline.data;
    if (!lesson) return reply({ lessons: visible });
    if (!visible.length) return reply({ error: '아직 이 수업을 열람할 수 없습니다.' }, 403);
    const course = visible[0].course_id;
    const { content, path, firstChangedBlock } = await editionContent(
      db,
      edition,
      lesson,
      !asset && !q.has('resource'),
    );
    if (!asset && !q.has('resource')) return reply({ ...content, firstChangedBlock });
    let file =
      path && q.has('resource')
        ? {
            path,
            name: content.resourceName || '학습 자료',
            kind: 'file',
            size: null,
            bucket: 'course-resources',
          }
        : null;
    if (asset) {
      const block = content.document?.blocks.find(
        (b) => b.assetId === asset && ['image', 'video', 'audio', 'file'].includes(b.type),
      );
      if (!block) return reply({ error: '이 판의 수업 자료를 찾을 수 없습니다.' }, 404);
      const result = await db
        .from('edu_lesson_media')
        .select('path,name,kind,size')
        .eq('id', asset)
        .eq('course_id', course)
        .eq('kind', block.type)
        .not('ready_at', 'is', null)
        .maybeSingle();
      if (result.error) throw result.error;
      file = result.data ? { ...result.data, bucket: 'lesson-content-media' } : null;
    }
    if (!file) return reply({ error: '자료를 찾을 수 없습니다.' }, 404);
    if (q.has('metadata')) return reply({ name: file.name, kind: file.kind, size: file.size });
    const signed = await db.storage.from(file.bucket).createSignedUrl(file.path, 60);
    if (signed.error) throw signed.error;
    return new Response(null, {
      status: 303,
      headers: {
        ...headers,
        Location: lessonDownloadLocation(
          signed.data.signedUrl,
          file.kind === 'file' || q.has('download') ? file.name : false,
        ),
      },
    });
  } catch (error) {
    const forbidden = (error as { status?: number }).status === 403;
    return reply(
      { error: forbidden ? '이 수강권으로 열람할 수 없습니다.' : '커리큘럼을 불러오지 못했습니다.' },
      forbidden ? 403 : 503,
    );
  }
}
