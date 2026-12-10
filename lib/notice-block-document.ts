import { isBlockEditorDocument } from './learning-editor-draft';
import { publicLessonBlocks, validateLessonBlocks, type LessonBlockDocument, type PublicBlockDocument } from './lesson-blocks';
import { lessonBodyHasText, parseLessonDocument, serializeLessonDocument, type LessonNode } from './lesson-body';
import type { LessonMediaKind } from './lesson-media';

export const NOTICE_BLOCK_PREFIX = 'edu-notice-blocks:v1\n';
export function encodeNoticeDocument(document: LessonBlockDocument | PublicBlockDocument) {
  return NOTICE_BLOCK_PREFIX + JSON.stringify(document);
}
export function readNoticeBlocks(body: string): PublicBlockDocument | null {
  if (!body.startsWith(NOTICE_BLOCK_PREFIX)) return null;
  try {
    const doc = JSON.parse(body.slice(NOTICE_BLOCK_PREFIX.length));
    return doc?.schemaVersion === 1 && Array.isArray(doc.blocks) && Array.isArray(doc.checklist) ? doc : null;
  } catch {
    // Older plain-text notices could start with the same literal line.
    return null;
  }
}
export function prepareNoticeDocument(body: string) {
  const document = validateLessonBlocks(JSON.parse(body.slice(NOTICE_BLOCK_PREFIX.length)));
  if (document.checklist.length || document.progression || document.completion || document.presentation ||
      !document.blocks.some(block => block.type !== 'text' || lessonBodyHasText(block.content || '')))
    throw new Error('필독글에 넣을 본문이나 학습 항목을 확인해 주세요.');
  return { document, body: encodeNoticeDocument(publicLessonBlocks(document)) };
}
export function noticeMediaReferences(document: PublicBlockDocument) {
  const refs = new Map<string, LessonMediaKind>();
  for (const block of document.blocks) {
    if (block.assetId && ['image','file','audio','video'].includes(block.type)) {
      if (refs.has(block.assetId) && refs.get(block.assetId) !== block.type) throw new Error('자료 종류를 확인해 주세요.');
      refs.set(block.assetId, block.type as LessonMediaKind);
    }
  }
  return refs;
}
// Older rich-text pages store the asset ID directly on each inline image.
// Give each occurrence its own canvas block, including repeated uses of one asset.
export function noticeDocumentForEditor(body: string): LessonBlockDocument {
  const blocks = readNoticeBlocks(body);
  if (blocks && isBlockEditorDocument(blocks)) return blocks;
  if (blocks) return validateLessonBlocks(blocks);
  const document: LessonBlockDocument = {schemaVersion:1, blocks:[], checklist:[]};
  const rich = parseLessonDocument(body);
  function convert(node: LessonNode) {
    if (node.type === 'lessonImage') {
      const id = crypto.randomUUID();
      document.blocks.push({id,type:'image',assetId:String(node.attrs?.blockId)});
      node.attrs = {...node.attrs,blockId:id};
    }
    node.content?.forEach(convert);
  }
  if (rich) convert(rich);
  document.blocks.unshift({id:crypto.randomUUID(),type:'text',content:rich ? serializeLessonDocument(rich) : body});
  return document;
}
