// Public (전체 공개) 수업 questions for BrandyAction OS (owner 2026-12-22): OS rewrites each one as a short situation summary for its
// writers. Private questions never leave EDU. Names, contacts and links are taken out here, before anything is sent, because only EDU
// knows who the asker and the answerers are.
export const QUESTION_EXPORT_MAX_IDS = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** null = no ids asked (the index); [] is never returned: a malformed list is refused by the route. */
export function questionExportIds(value: string | null): string[] | null | 'invalid' {
  if (value === null) return null;
  const ids = [...new Set(value.split(','))];
  return ids.length <= QUESTION_EXPORT_MAX_IDS && ids.every(id => UUID.test(id)) ? ids : 'invalid';
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TITLE = '(?=\\s*(?:님|씨|쌤|샘|대표|선생|강사|멘토|코치|매니저|원장|사장))';

/** Emails, links, @accounts, phone · business · account numbers, and the thread people's own names. */
export function maskPersonal(text: string, names: string[]) {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '(이메일)')
    .replace(/(?:https?:\/\/|www\.)[^\s가-힣]+/gi, '(링크)')
    .replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|kr|io|me|shop|store|site|link|ly|be|gg|app|ai)\b(?:\/[^\s가-힣]*)?/gi, '(링크)')
    .replace(/(?<![\w가-힣])@[\w.가-힣-]{2,}/g, '(계정)')
    .replace(/(?:\+82[-.\s]?|\b0)\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, '(전화번호)')
    .replace(/\b(?!\d{4}-\d{1,2}-\d{1,2}\b)\d{2,6}(?:-\d{2,8}){2,}\b/g, '(번호)');
  for (const name of [...new Set(names.map(value => value.trim()))].filter(value => value.length >= 2 && value !== '운영자' && value !== '수강생').sort((a, b) => b.length - a.length)) {
    out = out.replaceAll(name, '수강생');
    // 「길동님」 for 홍길동: a given name counts only right before a title, so an everyday word is left alone.
    if (/^[가-힣]{3,4}$/.test(name)) out = out.replace(new RegExp(escape(name.slice(-2)) + TITLE, 'g'), '수강생');
  }
  return out;
}

type Question = { id: string; user_id: string | null; title: string; content: string; learning_context: string | null; image_id: string | null;
  created_at: string; updated_at: string; cohort: { name: string } | null };
type Answer = { question_id: string; actor_id: string | null; author_name: string; source: string; content: string };

/** What OS gets: no user id, no name, no image — whether there was one. */
export function exportQuestion(question: Question, answers: Answer[], fullNames: Map<string, string>) {
  const own = answers.filter(answer => answer.question_id === question.id);
  const names = [question.user_id, ...own.map(answer => answer.actor_id)].map(id => fullNames.get(id ?? '') ?? '').concat(own.map(answer => answer.author_name));
  const clean = (text: string | null) => maskPersonal(text ?? '', names);
  return { id: question.id, updatedAt: question.updated_at, askedAt: question.created_at, lecture: question.learning_context ?? '', cohort: question.cohort?.name ?? '',
    title: clean(question.title), question: clean(question.content), hasImage: Boolean(question.image_id),
    thread: own.map(answer => ({ from: answer.source === 'learner' ? 'learner' as const : 'mentor' as const, text: clean(answer.content) })) };
}
