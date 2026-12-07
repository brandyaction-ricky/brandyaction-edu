import type { AuthorPayload } from './lesson-author-drafts';
import { LESSON_BODY_PREFIX, lessonBodyHasText, parseLessonDocument, type LessonNode } from './lesson-body';

function embeds(node: LessonNode): boolean {
  return ['lessonImage','lessonFile','lessonEmbed'].includes(node.type) || Boolean(node.content?.some(embeds));
}
export function validNoticeBody(body: string) {
  if (!body.startsWith(LESSON_BODY_PREFIX)) return body.trim().length > 0 && body.length <= 6000;
  const doc = parseLessonDocument(body);
  return body.length <= 100000 && !!doc && !embeds(doc) && lessonBodyHasText(body);
}
export function noticeFromLesson(payload: AuthorPayload) {
  const { form,blocks } = payload;
  if (form.format !== 'text' || form.resourcePath || form.videoUrl || form.externalUrl ||
      (blocks.active && (blocks.document.checklist.length || blocks.document.blocks.some(b => b.type !== 'text') || blocks.document.blocks.length > 1)))
    throw new Error('첨부나 실습이 있는 수업입니다. 필독글에는 읽기용 본문만 발행할 수 있습니다.');
  const body = blocks.active && blocks.document.blocks.length ? blocks.document.blocks[0].content || '' : form.bodyText;
  if (!validNoticeBody(body)) throw new Error('필독글로 가져올 수 있는 본문인지 확인해 주세요. 글의 내용이나 첨부를 생략해서 발행할 수 없습니다.');
  return {title:form.basic.title,body};
}
