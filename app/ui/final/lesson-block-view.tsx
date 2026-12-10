"use client";
import { lessonImageColumns } from '@/lib/lesson-image-row';
import { parseLessonDocument, type LessonNode } from '@/lib/lesson-body';
import { lessonEmbeddedImageIds } from '@/lib/lesson-toggle-images';
import { LessonDownload } from './lesson-download';
import { LessonImage } from './lesson-image';
import { LessonLinkCard } from './lesson-link-preview';

import { AnswerFiles } from './lesson-answer-files';
import { LessonAudio } from './lesson-audio';
import { LessonPrivateMedia } from './lesson-private-media';
import type { LessonMediaKind } from '@/lib/lesson-media';
import type { AnswerFileContext } from '@/lib/lesson-files';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { defaultBlockCompletion, fillBlockPrompt, type BlockAnswer, type LessonBlockAnswers, type PublicBlockDocument, type PublicLessonBlock } from '@/lib/lesson-blocks';
import { LessonText } from './lesson-text';
import { Video } from './primitives';
import { hasGuidedDefinition, isGuidedTool } from '@/lib/lesson-guided-tools';
import { LessonGuidedTool } from './lesson-guided-tool';
import { hasCalculatorDefinition, isCalculator } from '@/lib/lesson-calculators';
import { LessonCalculator } from './lesson-calculator';
import './lesson-blocks.css';
import { LessonTag } from './lesson-tag';

export type BlockGrade = { correct: number; total: number; passed: boolean; results: { id: string; answered: boolean; correct: boolean }[] };
const supported = new Set(['heading', 'subheading', 'text', 'video', 'audio', 'image', 'file', 'question', 'divider', 'link', 'prompt', 'prompt-generator', 'quiz']);
export function canRenderLessonBlocks(document: PublicBlockDocument) {
  return document.blocks.every(block => isGuidedTool(block.type) ? hasGuidedDefinition(block) : isCalculator(block.type) ? hasCalculatorDefinition(block) : supported.has(block.type) && (block.type !== 'question' || ['text', 'image', 'file'].includes(block.question?.kind || '')));
}
function mediaUrl(value?: string) {
  try { const url = new URL(value || ''); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
function stringValues(answer: BlockAnswer | undefined): Record<string, string> {
  return answer && typeof answer === 'object' ? Object.fromEntries(Object.entries(answer).filter(([, value]) => typeof value === 'string')) as Record<string, string> : {};
}

function CopyPrompt({ text }: { text: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(text); setMessage('복사했습니다. 사용할 AI에 붙여 넣어 주세요.'); }
    catch { setMessage('자동 복사가 되지 않았습니다. 아래 내용을 선택해 복사해 주세요.'); }
  }
  return <div className="lb-prompt"><pre tabIndex={0} role="region" aria-label="프롬프트 내용">{text}</pre><button type="button" className="btn small" onClick={() => void copy()}>프롬프트 복사</button><span role="status">{message}</span></div>;
}

function PromptGenerator({ block, answer, disabled, onChange, live = false, review = false }: { live?: boolean; review?: boolean; block: PublicLessonBlock; answer?: BlockAnswer; disabled: boolean; onChange: (value: BlockAnswer) => void }) {
  const [localValues, setLocalValues] = useState<Record<string, string>>({});
  // The source shows the template before applying inputs and keeps the previous
  // result while editing. Reopened drafts start from their saved public inputs.
  const [appliedValues, setAppliedValues] = useState(() => stringValues(answer));
  const [error, setError] = useState('');
  const values = { ...stringValues(answer), ...localValues };
  const dirty = (block.fields || []).some(field => (values[field.id] || '') !== (appliedValues[field.id] || ''));
  const result = fillBlockPrompt(block.content || '', block.fields || [], live ? values : appliedValues);
  function changeField(id: string, sensitive: boolean, value: string) {
    setError('');
    if (review || sensitive) setLocalValues(previous => ({ ...previous, [id]: value }));
    else onChange({ ...stringValues(answer), [id]: value });
  }
  function generate() {
    const missing = block.fields?.find(field => field.required && !values[field.id]?.trim());
    if (missing) { setError(`‘${missing.label}’ 항목을 입력해 주세요.`); return; }
    setError(''); setAppliedValues({ ...values });
  }
  return <section className="lb-card" aria-label="프롬프트 생성기"><h3>프롬프트 생성기</h3>
    {review && <p>복습 중에도 프롬프트를 다시 만들 수 있어요. 새로 입력한 내용은 이 화면에서만 사용되며, 기존 답변과 진도는 그대로 유지됩니다.</p>}
    {(block.fields || []).map(field => <label className="lb-field" key={field.id}>
      <span>{field.label}{field.required ? ' (필수)' : ''}</span>
      {field.options?.length ? <select value={values[field.id] || ''} disabled={disabled} onChange={event => changeField(field.id, field.sensitive, event.target.value)}><option value="">선택해 주세요</option>{field.options.map(option => <option key={option}>{option}</option>)}</select>
        : <input type={field.sensitive ? 'password' : 'text'} autoComplete="off" maxLength={20000} value={values[field.id] || ''} placeholder={field.placeholder} disabled={disabled} onChange={event => changeField(field.id, field.sensitive, event.target.value)} />}
      {field.sensitive && <small>이 항목은 저장되지 않으며 화면을 닫으면 지워집니다.</small>}
    </label>)}
    {!live && <button type="button" className={disabled ? 'btn' : 'btn primary'} onClick={generate} disabled={disabled}>프롬프트 만들기</button>}
    {dirty && !live && <p role="status">입력을 수정했습니다. ‘프롬프트 만들기’를 누르면 아래 결과에 반영됩니다.</p>}
    {error && <p role="alert">{error}</p>}{result && <CopyPrompt key={result} text={result} />}
  </section>;
}

function BlockQuiz({ block, answer, disabled, onChange, grade, start = 0 }: { block: PublicLessonBlock; answer?: BlockAnswer; disabled: boolean; onChange: (value: BlockAnswer) => void; grade?: (blockId: string) => Promise<BlockGrade>; start?: number }) {
  const radioGroup = useId();
  const [result, setResult] = useState<BlockGrade | null>(null), [message, setMessage] = useState(''), [pending, setPending] = useState(false);
  const choices = answer && typeof answer === 'object' ? answer : {};
  async function check() {
    if (!grade) return;
    if (block.quiz?.questions.some(question => !Object.hasOwn(choices, question.id))) { setMessage('모든 문제에 답한 뒤 확인해 주세요.'); return; }
    setPending(true); setMessage('');
    try { setResult(await grade(block.id)); } catch (error) { setMessage((error as Error).message); }
    finally { setPending(false); }
  }
  return <section className="lb-card" aria-label={block.content || '확인 문제'}><h3>{block.content || '확인 문제'}</h3>
    {(block.quiz?.questions || []).map((question, index) => <fieldset key={question.id} disabled={disabled || pending}>
      <legend>{start + index + 1}. {question.prompt}</legend>
      {question.options.map((option, n) => <label className="lb-choice" key={n}><input type="radio" name={`${radioGroup}-${block.id}-${question.id}`} checked={choices[question.id] === n} onChange={() => { setResult(null); setMessage(''); onChange({ ...choices, [question.id]: n }); }} />{option}</label>)}
      {result && <p>{result.results.find(item => item.id === question.id)?.correct ? '정답입니다.' : '다시 살펴보세요.'}</p>}
    </fieldset>)}
    {grade && <button type="button" className="btn" disabled={disabled || pending} onClick={() => void check()}>{pending ? '확인 중…' : '답안 확인'}</button>}
    {message && <p role="alert">{message}</p>}{result && <p role="status">{result.total}문제 중 {result.correct}문제 정답 · {result.passed ? '통과' : '다시 도전해 보세요.'}</p>}
  </section>;
}

type OutlineItem = { blockId: string; index: number; label: string };
function lessonOutline(blocks: PublicLessonBlock[]): OutlineItem[] {
  const result: OutlineItem[] = [];
  const textOf = (node: LessonNode): string => (node.text || '') + (node.content || []).map(textOf).join('');
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'subheading') {
      if (block.content?.trim()) result.push({ blockId: block.id, index: 0, label: block.content.trim() });
    } else if (block.type === 'text') {
      const rich = parseLessonDocument(block.content || '');
      let index = 0;
      const visit = (node: LessonNode) => {
        if (node.type === 'heading') {
          const label = textOf(node).trim();
          if (label) result.push({ blockId: block.id, index, label });
          index++;
        }
        node.content?.forEach(visit);
      };
      if (rich) visit(rich);
    }
  }
  return result;
}

function firstInlineImage(node?: LessonNode | null): string | undefined {
  if (!node || node.type === 'detailsContent') return;
  if (node.type === 'lessonImage') return String(node.attrs?.blockId || '') || undefined;
  for (const child of node.content || []) {
    const id = firstInlineImage(child);
    if (id) return id;
  }
}

export function LessonBlockView({ assetUrl, document, values, onChange, readOnly = false, filesReadOnly = false, grade, fileContext, submissionId, onFilePending, onAnswerChange, livePrompts = false, reviewPrompts = false, floatingAudio = false, showOutline = false, pageBlocks, showChecklist = true }: { assetUrl?: (id: string) => string; pageBlocks?: PublicLessonBlock[]; showChecklist?: boolean; showOutline?: boolean; floatingAudio?: boolean; livePrompts?: boolean; reviewPrompts?: boolean; fileContext?: AnswerFileContext; submissionId?: string; onFilePending?: (blockId: string, pending: boolean) => void; onAnswerChange?: (blockId: string, value: BlockAnswer) => void; document: PublicBlockDocument; values: LessonBlockAnswers; onChange: (values: LessonBlockAnswers) => void; readOnly?: boolean; filesReadOnly?: boolean; grade?: (blockId: string) => Promise<BlockGrade> }) {
  const blocksRef = useRef<HTMLDivElement>(null);
  const outlineToggle = useRef<HTMLElement>(null);
  function answer(id: string, value: BlockAnswer) { if (onAnswerChange) { onAnswerChange(id, value); return; } onChange({ ...values, blocks: { ...values.blocks, [id]: value } }); }
  const embeddedImages = useMemo(() => lessonEmbeddedImageIds(document.blocks), [document.blocks]);
  const visibleBlocks = useMemo(() => document.blocks.filter(block => !embeddedImages.has(block.id)), [document.blocks, embeddedImages]);
  // Quiz questions are numbered across the whole lesson, the same numbers the completion check reports.
  const quizStart = useMemo(() => { const starts = new Map<string, number>(); let n = 0; for (const b of document.blocks) if (b.quiz) { starts.set(b.id, n); n += b.quiz.questions.length; } return starts; }, [document.blocks]);
  const imageColumns = lessonImageColumns(visibleBlocks);
  const displayed = pageBlocks ?? visibleBlocks;
  // Start the first illustration in this task immediately.
  // Leave later illustrations and images inside closed disclosures browser-lazy.
  const leadingImageId = useMemo(() => {
    for (const block of displayed) {
      if (block.type === 'image') return block.id;
      if (block.type === 'text' && block.content?.includes('lessonImage')) {
        const id = firstInlineImage(parseLessonDocument(block.content));
        if (id) return id;
      }
    }
  }, [displayed]);
  const embedded = new Map<string, ReactNode>();
  function renderBlock(block: PublicLessonBlock) {
      const url = mediaUrl(block.url), value = values.blocks[block.id];
      let content;
      if (block.type === 'file') content = block.assetId ? <LessonDownload sourceUrl={assetUrl?.(block.assetId)} key={block.assetId} assetId={block.assetId} caption={block.content} context={fileContext} submissionId={submissionId} /> : <p>다운로드할 파일을 첨부해 주세요.</p>;
      else if (block.assetId && ['image', 'audio', 'video'].includes(block.type)) content = <LessonPrivateMedia sourceUrl={assetUrl?.(block.assetId)} priority={block.id === leadingImageId} key={block.assetId} assetId={block.assetId} floatingAudio={floatingAudio} kind={block.type as LessonMediaKind} alt={block.alt} caption={block.content} context={fileContext} submissionId={submissionId} />;
      else switch (block.type) {
        case 'heading': content = <h2 tabIndex={showOutline ? -1 : undefined}>{block.content}</h2>; break;
        case 'subheading': content = <h3>{block.content}</h3>; break;
        case 'text': content = <div className="reading-copy"><LessonText text={block.content || ''} images={embedded} /></div>; break;
        case 'divider': content = <hr />; break;
        case 'image': content = url && <figure><LessonImage priority={block.id === leadingImageId} src={url} alt={block.alt}/>{block.content && <figcaption>{block.content}</figcaption>}</figure>; break;
        case 'audio': content = url && <figure><figcaption>{block.content || '음성 자료'}</figcaption><LessonAudio key={url} floating={floatingAudio} src={url} aria-label={block.alt || '학습 음성'}><a href={url}>음성 파일 열기</a></LessonAudio></figure>; break;
        case 'video': content = url && <><Video url={url} />{block.content && <p>{block.content}</p>}</>; break;
        case 'link': content = url && <LessonLinkCard url={url} title={block.content}/>; break;
        case 'prompt': content = <CopyPrompt text={block.content || ''} />; break;
        case 'question': content = block.question?.kind === 'text' ? <label className="lb-field lb-card"><span>{block.question.label}{block.question.required && (document.completion || defaultBlockCompletion).requireAnswers ? ' (필수)' : ''}</span><textarea rows={5} maxLength={20000} value={typeof value === 'string' ? value : ''} readOnly={readOnly} onChange={event => answer(block.id, event.target.value)} /></label> : <AnswerFiles block={block} answer={value} onChange={value => answer(block.id, value)} readOnly={readOnly || filesReadOnly} context={fileContext} submissionId={submissionId} onPending={onFilePending} />; break;
        case 'prompt-generator': content = <PromptGenerator live={livePrompts} review={reviewPrompts} block={block} answer={value} disabled={readOnly && !reviewPrompts} onChange={value => answer(block.id, value)} />; break;
        case 'persona-generator':
        case 'landing-planner': content = <LessonGuidedTool block={block} answer={value} readOnly={readOnly} onChange={value => answer(block.id, value)} />; break;
        case 'recipe-calculator':
        case 'margin-calculator':
        case 'marketing-funnel': content = <LessonCalculator block={block} answer={value} readOnly={readOnly} onChange={value => answer(block.id, value)} />; break;
        case 'quiz': content = <BlockQuiz block={block} start={quizStart.get(block.id) ?? 0} answer={value} disabled={readOnly} onChange={value => answer(block.id, value)} grade={grade} />; break;
        default: content = <p role="alert">이 학습 도구의 연결을 확인하고 있습니다.</p>;
      }
      const column = imageColumns.get(block.id);
      return <div key={block.id} id={fileContext ? 'lesson-block-' + block.id : undefined} data-lesson-block={block.id} data-image-columns={column?.count} style={column ? { gridColumn: `${column.start} / span ${6 / column.count}` } : undefined}>{content}</div>;
  }
  // Referenced activities use exactly the same renderer and answer callbacks as
  // top-level activities. Text cannot be embedded, so references cannot recurse.
  for (const block of document.blocks) if (embeddedImages.has(block.id)) embedded.set(block.id, renderBlock(block));
  const outline = useMemo(() => {
    if (!showOutline) return [];
    const embedded = lessonEmbeddedImageIds(document.blocks);
    return lessonOutline(document.blocks.filter(block => !embedded.has(block.id)));
  }, [document, showOutline]);
  function goToBlock(item: OutlineItem) {
    const block = Array.from(blocksRef.current?.querySelectorAll<HTMLElement>('[data-lesson-block]') || []).find(element => element.dataset.lessonBlock === item.blockId);
    const heading = block?.querySelectorAll<HTMLElement>('h1,h2,h3')[item.index];
    if (!heading) return;
    let parent: HTMLElement | null = heading.parentElement;
    while (parent && parent !== blocksRef.current) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
      parent = parent.parentElement;
    }
    heading.scrollIntoView({ block: 'start', behavior: 'auto' });
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
  return <div ref={blocksRef} className={'lesson-blocks' + (imageColumns.size ? ' has-image-rows' : '')}>
    {outline.length > 1 && <details className="lesson-outline"><summary ref={outlineToggle}>이 수업 목차 <span>{outline.length}개 항목</span></summary><nav aria-label="이 수업 목차"><ol>{outline.map(item => <li key={`${item.blockId}:${item.index}`}><button type="button" onClick={() => goToBlock(item)}>{item.label}</button></li>)}</ol></nav></details>}
    <LessonTag label={document.presentation?.tagLabel} />
    {displayed.map(renderBlock)}
    {showOutline && outline.length > 1 && <div className="lesson-back-to-top"><button type="button" className="btn small" onClick={() => {
      outlineToggle.current?.focus({ preventScroll: true });
      (blocksRef.current?.closest('.learning-content') || blocksRef.current)?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }}>학습 맨 위로 ↑</button></div>}
    {showChecklist && document.checklist.length > 0 && <fieldset className="lb-card" disabled={readOnly}><legend>오늘의 체크리스트</legend>{document.checklist.map(item => <label className="lb-choice" key={item.id}><input type="checkbox" checked={values.checklist.includes(item.id)} onChange={event => onChange({ ...values, checklist: event.target.checked ? [...values.checklist, item.id] : values.checklist.filter(id => id !== item.id) })} />{item.label}{item.required ? ' (필수)' : ''}</label>)}</fieldset>}
  </div>;
}
