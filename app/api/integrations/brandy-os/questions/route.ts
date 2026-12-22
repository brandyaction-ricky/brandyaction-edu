import { checkOsArticleAuth, OsArticleError } from '@/lib/os-articles';
import { exportQuestion, questionExportIds } from '@/lib/question-export';
import { createAdminClient } from '@/lib/supabase/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Server-to-server only (BrandyAction OS), with the key of /api/integrations/brandy-os/links. Read-only:
// GET            → the public answered 수업 questions, id and last change only (OS sees what is new, changed or gone)
// GET ?ids=a,b   → those questions with names, contacts and links taken out
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' } });
const PAGE = 1000;

export async function GET(request: Request) {
  try {
    checkOsArticleAuth(request.headers, process.env.EDU_OS_LINKS_SECRET?.trim() ?? '');
    const ids = questionExportIds(new URL(request.url).searchParams.get('ids'));
    if (ids === 'invalid') return reply({ message: '질문 번호를 확인해 주세요.' }, 422);
    const db = createAdminClient();
    // The one rule for what may leave: 전체 공개 · 수업 질문 · answered · neither archived nor deleted. The same line serves both reads.
    const open = (columns: string) => db.from('edu_questions').select(columns).eq('visibility', 'cohort').eq('category', 'learning')
      .eq('is_archived', false).is('deleted_at', null).not('answer', 'is', null);
    if (!ids) {
      const items: { id: string; updatedAt: string }[] = [];
      // Every page: a question missing from this list is moved to the trash in OS.
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await open('id,updated_at').order('id').range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = data as unknown as { id: string; updated_at: string }[];
        items.push(...rows.map(row => ({ id: row.id, updatedAt: row.updated_at })));
        if (rows.length < PAGE) return reply({ data: { items } });
      }
    }
    const [questions, answers] = await Promise.all([
      open('id,user_id,title,content,learning_context,image_id,created_at,updated_at,cohort:cohorts!edu_questions_shared_cohort_id_fkey(name)').in('id', ids),
      db.from('edu_question_answers').select('question_id,actor_id,author_name,source,content').in('question_id', ids).is('deleted_at', null).order('sequence'),
    ]);
    if (questions.error || answers.error) throw questions.error ?? answers.error;
    const rows = questions.data as unknown as Parameters<typeof exportQuestion>[0][], replies = answers.data as Parameters<typeof exportQuestion>[1];
    const people = [...new Set([...rows.map(row => row.user_id), ...replies.map(row => row.actor_id)].filter((id): id is string => Boolean(id)))];
    const { data: profiles, error } = await db.from('profiles').select('id,full_name').in('id', people);
    if (error) throw error;
    const names = new Map((profiles as { id: string; full_name: string | null }[]).map(row => [row.id, row.full_name ?? '']));
    return reply({ data: { items: rows.map(row => exportQuestion(row, replies, names)) } });
  } catch (e) {
    // Neither the key nor database errors enter responses.
    if (e instanceof OsArticleError) return reply({ message: e.message }, e.status);
    return reply({ message: '질문을 읽지 못했어요. 잠시 뒤 다시 해 주세요.' }, 503);
  }
}
