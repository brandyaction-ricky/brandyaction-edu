"use client";
import { useCurriculumConfirm } from './use-curriculum-confirm';
import { PreviewCount } from './course-preview';
import { curriculumDay } from '@/lib/curriculum-days';
import { outlineDraft, type OutlineDraft } from '@/lib/curriculum-outline-draft';

import { LessonAuthorHistory } from './lesson-author-history';
import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { ArrowLeft, Download, ExternalLink, FileText, Plus, Video as VideoIcon, X } from "lucide-react";
import { number as num, safeUrl, text as t, type Row } from "@/lib/platform";
import { validateQuiz, type QuizDefinition, type QuizQuestion } from "@/lib/mission-quiz";
import { UploadField } from "../editor-fields";
import type { Data, WorkflowSend } from "../learning-workflows";
import { AdminHeading } from "./admin-shell";
import { AdminButton, AdminEmptyState, AdminFormField, AdminLinkButton, AdminStatusBadge } from "@/features/admin-ui";
import { Badge, Video } from "./primitives";
import { LessonText } from "./lesson-text";
import { LessonBodyEditor } from "./lesson-body-editor";
import { lessonBodyHasText } from "@/lib/lesson-body";
import { OngoingLessonSettings } from './ongoing-lesson-settings';
import { LessonBlockAuthor, type BlockAuthorHandle, type BlockAuthorState } from './lesson-block-author';
import type { LessonBlock } from '@/lib/lesson-blocks';
import type { LearningEditorDraft, LearningFormDraft } from '@/lib/learning-editor-draft';
import { LearningAutosaveBackup } from './learning-autosave-backup';
import { LearningEditorDraftPanel, type LearningDraftHandle } from './learning-editor-draft';

import { authorPublicChanged, validateAuthorPayload, type AuthorPayload, type AuthorSnapshot } from '@/lib/lesson-author-drafts';
import { uuid } from '@/lib/edu-workflows';
import { LessonAuthorWorkspace, authorRequest, readAuthor, type AuthorSession } from './lesson-author-workspace';
import { useUnsavedLearningChanges } from './use-unsaved-learning-changes';
import { authorValuesEqual, mergeAuthorDraft, type AuthorChoices, type AuthorConflict } from '@/lib/lesson-author-merge';
import { revealLessonIssue } from '@/lib/lesson-validation-focus';

export type LearningEditorSession = { dirty: boolean; busy: boolean; save: () => Promise<boolean> };
function EditorSettings({ embedded, children }: { embedded?: boolean; children: ReactNode }) {
  return embedded ? <details className="studio-lesson-settings"><summary>수업 설정 <span>주차 · 일차 · 공개 범위</span></summary>{children}</details> : <>{children}</>;
}
type Props = { courseId?: string; serverDraftsEnabled?: boolean; embedded?: boolean; sessionRef?: Ref<LearningEditorSession>; onSaved?: () => void; onOutlineDraft?: (draft: OutlineDraft) => void; data: Data; row?: Row; pending: boolean; send: WorkflowSend; back: () => void; blockEditingEnabled?: boolean; actorId?: string };
type ContentType = "text" | "vod" | "material" | "link";
const formats: { key: ContentType; label: string; icon: typeof FileText }[] = [
  { key: "text", label: "학습 본문", icon: FileText },
  { key: "vod", label: "영상", icon: VideoIcon },
  { key: "material", label: "자료", icon: Download },
  { key: "link", label: "외부 링크", icon: ExternalLink },
];

function Field({ label, children, wide = false, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: string }) {
  return <AdminFormField className={"field" + (wide ? " wide" : "")} label={label} helper={hint}>{children}</AdminFormField>;
}

function LessonQuiz({ mission, current, pending, send, onDirty, stepLabel }: { mission: Row; current?: Row; pending: boolean; send: WorkflowSend; onDirty: (dirty: boolean) => void; stepLabel?: string }) {
  const [questions, setQuestions] = useState<QuizQuestion[]>(() => (current?.questions as QuizQuestion[]) || []);
  const pass = Number(current?.pass_percent || 100);
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  function update(index: number, patch: Partial<QuizQuestion>) {
    setDirty(true);
    setQuestions(previous => previous.map((question, i) => i === index ? { ...question, ...patch } : question));
  }
  function addQuestion() {
    setDirty(true);
    setQuestions(previous => [...previous, { id: crypto.randomUUID(), prompt: "", options: ["", "", "", ""], correctIndex: 0 }]);
  }
  function removeOption(question: QuizQuestion, index: number, optionIndex: number) {
    update(index, {
      options: question.options.filter((_, i) => i !== optionIndex),
      correctIndex: question.correctIndex === optionIndex ? -1 : question.correctIndex > optionIndex ? question.correctIndex - 1 : question.correctIndex,
    });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quiz: QuizDefinition | null = questions.length ? { questions, passPercent: pass } : null;
    const invalid = quiz && validateQuiz(quiz);
    if (invalid) { setMessage(invalid); return; }
    setSaving(true);
    try {
      await send({ action: "quiz", workflow: true, missionId: mission.id, revision: current?.revision || null, quiz }, "퀴즈를 저장했습니다.");
      setDirty(false);
      setMessage(quiz ? "퀴즈를 저장했습니다." : "퀴즈를 해제했습니다.");
    } catch (cause) { setMessage((cause as Error).message); }
    finally { setSaving(false); }
  }
  return <form onSubmit={event => void save(event)}>
    <div className="panel-head learning-quiz-head"><div><h2>{stepLabel && `${stepLabel} · `}확인 퀴즈 <span className="muted">{questions.length}문항</span></h2><p>선택지 앞 원을 눌러 정답을 지정합니다.</p></div><button type="button" className="btn small" onClick={addQuestion} disabled={pending || saving || questions.length >= 20}><Plus size={16} />문제 추가</button></div>
    <fieldset className="section-pad learning-editor-fields" disabled={pending || saving}>
      {questions.length ? questions.map((question, index) => <article className="question-editor" key={question.id}>
        <div className="question-title-row"><span>{index + 1}.</span><input type="text" aria-label={`${index + 1}번 문제`} value={question.prompt} placeholder="문제를 입력해 주세요" maxLength={1000} required onChange={event => update(index, { prompt: event.target.value })} /><button type="button" className="btn iconbtn ghost danger" aria-label={`${index + 1}번 문제 삭제`} onClick={() => { setQuestions(previous => previous.filter((_, i) => i !== index)); setDirty(true); }}><X size={16} /></button></div>
        {question.options.map((choice, optionIndex) => <div className={"option-row" + (question.correctIndex === optionIndex ? " correct" : "")} key={optionIndex}>
          <input type="radio" name={`correct-${question.id}`} checked={question.correctIndex === optionIndex} aria-label={`${index + 1}번 문제 ${String.fromCharCode(65 + optionIndex)} 정답 선택`} onChange={() => update(index, { correctIndex: optionIndex })} />
          <span className="option-letter">{String.fromCharCode(65 + optionIndex)}</span><input type="text" aria-label={`${index + 1}번 문제 선택지 ${String.fromCharCode(65 + optionIndex)}`} value={choice} placeholder="선택지 입력" maxLength={500} required onChange={event => update(index, { options: question.options.map((option, i) => i === optionIndex ? event.target.value : option) })} />
          <button type="button" className="btn iconbtn ghost small" aria-label={`${index + 1}번 문제 선택지 ${String.fromCharCode(65 + optionIndex)} 삭제`} disabled={question.options.length <= 2} onClick={() => removeOption(question, index, optionIndex)}><X size={14} /></button>
        </div>)}
        <div className="q-actions"><button type="button" className="btn small ghost" disabled={question.options.length >= 6} onClick={() => update(index, { options: [...question.options, ""] })}>+ 선택지 추가</button><span className="meta">정답: {question.correctIndex < 0 ? "미지정" : String.fromCharCode(65 + question.correctIndex)}</span></div>
      </article>) : <AdminEmptyState title="퀴즈가 아직 없습니다.">문제 추가로 첫 번째 확인 퀴즈를 작성해 주세요.</AdminEmptyState>}
      <div className="learning-section-actions"><span className="meta">{dirty ? "저장하지 않은 퀴즈 변경사항이 있습니다." : "정답은 관리자와 채점 서버에만 공개됩니다."}</span><button className="btn primary" disabled={!dirty || pending || saving}>{saving ? "저장 중…" : questions.length ? "퀴즈 저장" : "퀴즈 해제"}</button></div>
      {message && <p className="notice mt16" role="status">{message}</p>}
    </fieldset>
  </form>;
}

export function LearningEditor(props: Props) {
  // Resolve the course from the outline before the server draft replaces row.week_id.
  // An unfinished or stale draft must not erase the choices needed to repair it.
  const outlineWeek = (props.data.curriculum_weeks || []).find(item => item.id === props.row?.week_id);
  const scopedCourseId = props.courseId || t(outlineWeek, 'course_id');
  if (props.serverDraftsEnabled === false || !uuid(props.actorId) || (props.row && !uuid(props.row.id))) return <LoadedLearningEditor {...props} courseId={scopedCourseId} />;
  const row=props.row, content=(props.data.lesson_contents || []).find(item=>item.lesson_id===row?.id);
  const initial: AuthorPayload={form:{basic:{week_id:t(row,'week_id'),day_number:String(num(row,'day_number')||1),title:t(row,'title'),description:t(row,'description'),duration_label:t(row,'duration_label'),is_published:Boolean(row?.is_published),is_preview:Boolean(row?.is_preview)},format:(t(row,'content_type')||'text') as ContentType,bodyText:t(content,'body_text'),videoUrl:t(content,'vod_url'),externalUrl:t(content,'external_url'),resourceName:t(content,'resource_name'),resourcePath:t(content,'resource_storage_path')},blocks:{active:false,document:{schemaVersion:1,blocks:[],checklist:[]}}};
  return <LessonAuthorWorkspace lessonId={row?.id ? String(row.id) : undefined} initial={initial}>{publication=>{
    const f=publication.snapshot.payload.form;
    const seededRow={...row,id:publication.snapshot.lessonId,...f.basic,day_number:Number(f.basic.day_number),content_type:f.format};
    const seededContent={id:seededRow.id,lesson_id:seededRow.id,body_text:f.bodyText,vod_url:f.videoUrl,external_url:f.externalUrl,resource_name:f.resourceName,resource_storage_path:f.resourcePath};
    return <LoadedLearningEditor {...props} courseId={scopedCourseId} row={seededRow} publication={publication} data={{...props.data,lesson_contents:[seededContent]}} />;
  }}</LessonAuthorWorkspace>;
}

function LoadedLearningEditor({ publication, courseId, data, row, pending, send, back, actorId, embedded, sessionRef, onSaved, onOutlineDraft, blockEditingEnabled = process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true' }: Props & { publication?: AuthorSession }) {
  const { ask, confirmation } = useCurriculumConfirm();
  const authorSnapshot = publication?.snapshot;
  useEffect(() => { if (authorSnapshot) onOutlineDraft?.(outlineDraft(authorSnapshot)); }, [authorSnapshot, onOutlineDraft]);
  const content = (data.lesson_contents || []).find(item => item.lesson_id === row?.id);
  const [lessonId, setLessonId] = useState(row?.id || "");
  const [contentExists, setContentExists] = useState(Boolean(content));
  const [basic, setBasic] = useState({
    week_id: t(row, "week_id"), day_number: String(num(row, "day_number") || 1), title: t(row, "title"),
    description: t(row, "description"), duration_label: t(row, "duration_label"),
    is_published: Boolean(row?.is_published), is_preview: Boolean(row?.is_preview),
  });
  const [format, setFormat] = useState<ContentType>((t(row, "content_type") || "text") as ContentType);
  const [bodyText, setBodyText] = useState(t(content, "body_text"));
  const [videoUrl, setVideoUrl] = useState(t(content, "vod_url"));
  const [externalUrl, setExternalUrl] = useState(t(content, "external_url"));
  const [resourceName, setResourceName] = useState(t(content, "resource_name"));
  const [resourcePath, setResourcePath] = useState(t(content, "resource_storage_path"));
  const [backupError,setBackupError]=useState('');
  const [saveNote,setSaveNote]=useState('');
  const [autosaving,setAutosaving]=useState(false),[autoStatus,setAutoStatus]=useState('변경 내용은 자동저장됩니다');
  const inFlight=useRef(false),live=useRef<()=>AuthorPayload>(()=>captureAuthorPayload());
  const lastBackedUp=useRef(''),retryBlocked=useRef(false),autoLatest=useRef<()=>void>(()=>{});
  const saveEditorPayload=useRef<AuthorPayload|null>(null);
  const backupIntent=useRef<{requestId:string;payload:AuthorPayload;stamp:string}|null>(null);
  const [uncertain, setUncertain] = useState(false), [rebasing, setRebasing] = useState(false);
  const saveIntent = useRef<{requestId:string;payload:AuthorPayload;expectedRevision:string|null;stamp:string|null;create:boolean;rebase:boolean;saveSource?:'manual'|'autosave';saveNote?:string}|null>(null);
  const [uploadStatus, setUploadStatus] = useState<"idle" | "uploading" | "error">("idle");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewOnly, setPreviewOnly] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const formId = useId();
  const saveFeedbackRef = useRef<HTMLDivElement>(null);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [issueTarget, setIssueTarget] = useState<{ element: HTMLElement | null } | null>(null);
  const validationNavigation = useRef(false);
  const contentSectionRef = useRef<HTMLElement>(null), quizSectionRef = useRef<HTMLElement>(null);
  const [contentIssue, setContentIssue] = useState('');
  function showIssue(message: string, element: HTMLElement | null) {
    validationNavigation.current = true;
    setValidationAttempted(true); setPreviewOnly(false); setMessage(message); setIssueTarget({ element });
  }
  useEffect(() => {
    if (!issueTarget) return;
    const frame = requestAnimationFrame(() => revealLessonIssue(issueTarget.element));
    return () => cancelAnimationFrame(frame);
  }, [issueTarget]);
  const [draftConflict, setDraftConflict] = useState<{base:AuthorPayload;mine:AuthorPayload;latest:AuthorSnapshot;conflicts:AuthorConflict[]}|null>(null);
  const [conflictChoices, setConflictChoices] = useState<AuthorChoices>({});
  const [quizDirty, setQuizDirty] = useState(false);
  const [selectedMissionId, setSelectedMissionId] = useState("");
  const previewRef = useRef<HTMLElement>(null);
  const blockRef = useRef<BlockAuthorHandle>(null);
  const blockSectionRef = useRef<HTMLElement>(null);
  const [blockState, setBlockState] = useState<BlockAuthorState>({ active: false, dirty: false, blocked: blockEditingEnabled });
  const [draftScope]=useState(publication?.isNew ? '' : String(row?.id || ''));
  const draftRef = useRef<LearningDraftHandle>(null), [draftPending, setDraftPending] = useState(Boolean(blockEditingEnabled && actorId));
  const baseline = useRef<LearningFormDraft>({ basic: { ...basic }, format, bodyText, videoUrl, externalUrl, resourceName, resourcePath });
  function captureDraft(): LearningEditorDraft {
    if (!blockRef.current || !actorId) throw new Error('학습 구성과 계정을 확인한 뒤 다시 시도해 주세요.');
    return structuredClone({ version: 1, actorId, scopeLessonId: draftScope, storedLessonId: publication?.isNew ? '' : lessonId, savedAt: new Date().toISOString(), base: baseline.current,
      form: { basic, format, bodyText, videoUrl, externalUrl, resourceName, resourcePath }, blocks: blockRef.current.captureDraft() });
  }
  function restoreDraft(draft: LearningEditorDraft) {
    if (!blockRef.current) throw new Error('학습 구성을 불러온 뒤 다시 시도해 주세요.');
    if(publication){
      const base:AuthorPayload={form:draft.base,blocks:{active:Boolean(draft.blocks.writer.committed),document:draft.blocks.writer.committed||{schemaVersion:1,blocks:[],checklist:[]}}};
      const mine:AuthorPayload={form:draft.form,blocks:{active:draft.blocks.active,document:draft.blocks.document}};
      const current=captureAuthorPayload(),result=mergeAuthorDraft(base,mine,current);
      if(result.conflicts.length){setDraftConflict({base,mine,latest:{...publication.snapshot,payload:current},conflicts:result.conflicts});setConflictChoices({});}
      applyAuthorPayload(result.payload,publication.snapshot,false);
      setMessage(result.conflicts.length?'이전 편집본과 현재 내용을 모두 보관합니다. 겹친 부분은 학생에게 반영하기 전에 골라 주세요.':'이전에 작성하던 내용을 불러왔습니다. 자동저장합니다.');return;
    }
    if (!authorValuesEqual(baseline.current, draft.base) && !authorValuesEqual(baseline.current, draft.form)) throw new Error('서버의 기본 정보나 본문이 변경됐습니다. 임시저장본을 내려받아 비교해 주세요.');
    blockRef.current.restoreDraft(draft.blocks);
    setBasic({ ...draft.form.basic }); setFormat(draft.form.format); setBodyText(draft.form.bodyText); setVideoUrl(draft.form.videoUrl); setExternalUrl(draft.form.externalUrl); setResourceName(draft.form.resourceName); setResourcePath(draft.form.resourcePath);
    setDirty(true); setPreviewOnly(false); setMessage('임시저장본을 불러왔습니다. 내용을 확인한 뒤 학습 저장을 눌러 주세요.');
  }
  const week = (data.curriculum_weeks || []).find(item => item.id === basic.week_id);
  const displayData = { ...data, curriculum_lessons: [...(data.curriculum_lessons || []).filter(item => item.id !== lessonId), { ...row, id: lessonId || '__new_lesson__', week_id: basic.week_id, day_number: Number(basic.day_number), curriculum_day_number: undefined }] };
  const displayDay = curriculumDay(displayData, displayData.curriculum_lessons.at(-1));
  const course = (data.courses || []).find(item => item.id === (courseId || week?.course_id));
  const cardSources = course ? (data.curriculum_weeks || []).filter(item => item.course_id === course.id)
    .sort((a, b) => num(a, 'week_number') - num(b, 'week_number'))
    .flatMap(w => (data.curriculum_lessons || []).filter(item => item.week_id === w.id)
      .sort((a, b) => num(a, 'day_number') - num(b, 'day_number'))
      .map(item => ({ id: item.id, label: `${num(w, 'week_number')}주차 · ${curriculumDay(data, item)}일차 · ${t(item, 'title')}` }))) : [];
  const missions = (data.curriculum_missions || []).filter(item => item.lesson_id === lessonId);
  const mission = missions.find(item => item.id === selectedMissionId) || missions[0];
  const quiz = (data.mission_quizzes || []).find(item => item.mission_id === mission?.id);
  const busy = pending || saving || uploadStatus === "uploading" || Boolean(blockState.uploading);
  const saveBlocked = busy || autosaving || (!publication && (uncertain || draftPending)) || (blockEditingEnabled && blockState.blocked);
  const publishBlocked = saveBlocked || Boolean(draftConflict) || uncertain || Boolean(publication && !rebasing && authorPublicChanged(publication.snapshot));
  const saveStatusId = useId();
  const saveBlockedReason = !saveBlocked ? ''
    : uploadStatus === 'uploading' || blockState.uploading ? '파일을 올리고 있습니다. 업로드가 끝나면 저장할 수 있습니다.'
    : busy || autosaving ? '변경 사항을 처리하고 있습니다. 잠시 기다려 주세요.'
    : !publication && uncertain ? '저장 결과를 확인해야 합니다. ‘편집 내용 내려받기’로 보관한 뒤 ‘서버 초안 다시 불러오기’를 눌러 주세요.'
        : !publication && draftPending ? '이 브라우저에 남은 임시저장본을 확인해야 합니다. ‘편집 임시저장’에서 보관된 내용을 확인해 주세요.'
    : blockState.blockedReason || '학습 구성의 상태를 확인해야 합니다. 편집 안내를 확인해 주세요.';
  const legacyBlocks: LessonBlock[] = format === 'text' && bodyText ? [{ id: 'legacy-body', type: 'text', content: bodyText }]
    : format === 'vod' && videoUrl ? [{ id: 'legacy-video', type: 'video', url: videoUrl }]
    : format === 'link' && externalUrl ? [{ id: 'legacy-link', type: 'link', url: externalUrl, content: '외부 학습 열기' }] : [];
  function changeBasic<K extends keyof typeof basic>(key: K, value: typeof basic[K]) { setBasic(previous => ({ ...previous, [key]: value })); setDirty(true); }
  function changeFormat(value: ContentType) { setFormat(value); setUploadStatus("idle"); setDirty(true); }
  async function close() { if (!(dirty || blockState.dirty || quizDirty) || await ask({ title: '목록으로 이동', message: "저장하지 않은 학습 변경사항이 있습니다. 목록으로 이동할까요?", confirmLabel: '이동' })) { draftRef.current?.saveNow(); back(); } }
  function captureAuthorPayload() {
    return validateAuthorPayload({form:{basic:{...basic},format,bodyText,videoUrl,externalUrl,resourceName,resourcePath},blocks:blockEditingEnabled ? {active:blockState.active,document:blockRef.current?.captureDraft().document || {schemaVersion:1,blocks:[],checklist:[]}} : publication!.snapshot.payload.blocks});
  }
  async function backupAuthor(payload:AuthorPayload,snapshot:AuthorSnapshot){
    while(backupIntent.current || lastBackedUp.current!==JSON.stringify(payload)){
    backupIntent.current??={requestId:crypto.randomUUID(),payload:structuredClone(payload),stamp:snapshot.baseStamp||snapshot.public.stamp};
    const intent=backupIntent.current;
    const receipt=await authorRequest({action:'backup',lessonId:snapshot.lessonId,...intent});
    if(receipt.revision!==intent.requestId)throw new Error('편집본 보관 결과를 확인하지 못했습니다.');
    lastBackedUp.current=JSON.stringify(intent.payload);backupIntent.current=null;
    }
  }
  async function save(publishing = false, prepared?: {payload:AuthorPayload;snapshot:AuthorSnapshot}, automatic=false): Promise<boolean> {
    if (inFlight.current || saveBlocked) { if(!automatic)setMessage(saveBlockedReason); return false; }
    if (!automatic) validationNavigation.current = false;
    draftRef.current?.saveNow();
    if(publishing&&draftConflict){setMessage('두 편집본은 보관되어 있습니다. 겹친 부분만 고른 뒤 학생에게 반영해 주세요.');return false;}
    if(publishing&&publication&&!rebasing&&authorPublicChanged(publication.snapshot)){setMessage('공개된 수업이 바뀌었습니다. 편집본은 보관되어 있으니 현재 공개본과 비교한 뒤 반영해 주세요.');return false;}
    if (quizDirty && (!publication || publishing)) { showIssue("아래 확인 퀴즈의 변경사항을 먼저 저장해 주세요.", quizSectionRef.current); return false; }
    if ((!publication || publishing) && blockState.active && !blockRef.current?.validate()) { validationNavigation.current = true; setMessage('학생 화면에 반영하기 전에 학습 구성의 표시된 항목을 확인해 주세요.'); setPreviewOnly(false); return false; }
    if ((!publication || publishing) && format === "material" && uploadStatus !== "idle") {
      setContentIssue("자료 업로드 오류를 확인한 뒤 다시 저장해 주세요.");
      showIssue("자료 업로드 오류를 확인한 뒤 다시 저장해 주세요.", contentSectionRef.current);
      return false;
    }
    const form = formRef.current;
    if (!form) { setMessage("편집 화면을 준비하고 있습니다. 잠시 후 다시 저장해 주세요."); return false; }
    if ((!publication || publishing) && !form.checkValidity()) {
      const field = Array.from(form.elements).find(element => element instanceof HTMLElement && 'validity' in element && !(element as HTMLInputElement).validity.valid) as HTMLElement | undefined;
      showIssue("학생 화면에 반영하기 전에 표시된 입력 항목을 확인해 주세요.", field || form);
      return false;
    }
    const selectedValue = { text: lessonBodyHasText(bodyText) ? bodyText : "", vod: videoUrl, material: resourcePath, link: externalUrl }[format].trim();
    if ((!publication || publishing) && !blockState.active && (contentExists || publishing) && !selectedValue) {
      setContentIssue("선택한 콘텐츠 유형에 맞는 본문·영상·자료·링크를 입력해 주세요.");
      showIssue("학습 본문에서 표시된 항목을 확인해 주세요.", contentSectionRef.current?.querySelector<HTMLElement>('[role="tabpanel"]') || contentSectionRef.current);
      return false;
    }
    inFlight.current=true;if(automatic)setAutosaving(true);else setSaving(true);
    if(!automatic)setMessage("");setAutoStatus('서버에 저장 중…');
    let storedId = lessonId;
    let attempted = false;
    try {
      if (publication) {
        const payload=validateAuthorPayload(prepared?.payload || captureAuthorPayload(),publishing);
        const snap=prepared?.snapshot || publication.snapshot;

        if(!publishing&&!prepared&&(draftConflict||(!rebasing&&authorPublicChanged(snap)))){
          await backupAuthor(payload,snap);setAutoStatus('편집본 보관됨 · 반영 전 비교 필요');
          if(!automatic)setMessage('작성 내용은 서버에 보관했습니다. 다른 편집본도 유지됩니다. 학생에게 반영하기 전에 겹친 내용을 확인해 주세요.');return true;
        }
        if(!saveIntent.current)saveEditorPayload.current=structuredClone(payload);
        const submittedPayload=saveEditorPayload.current || payload;
        saveIntent.current ??= {requestId:crypto.randomUUID(),payload,expectedRevision:snap.revision,stamp:snap.public.stamp || null,create:publication.isNew,rebase:rebasing,saveSource:automatic?'autosave':'manual',saveNote:automatic?'':saveNote.trim()};
        let intent=saveIntent.current;
        attempted=true;
        let receipt, merged=false;
        try { receipt=await authorRequest({action:'save',lessonId:snap.lessonId,...intent}); }
        catch(error) {
          if(publishing || (error as {status?:number}).status !== 409)throw error;
          saveIntent.current=null;
          const latest=await readAuthor(snap.lessonId) as AuthorSnapshot;
          // Public changes require the existing publication comparison. Only
          // draft-head conflicts with an unchanged public baseline auto-merge.
          if(authorPublicChanged(latest) || latest.public.stamp !== snap.public.stamp) { await backupAuthor(live.current(),snap);publication.accept(latest);setAutoStatus('편집본 보관됨 · 공개본 변경 확인 필요');return true; }
          const result=mergeAuthorDraft(snap.payload,intent.payload,latest.payload);
          if(result.conflicts.length) {
            const current=live.current(),comparison=mergeAuthorDraft(snap.payload,current,latest.payload);
            await backupAuthor(current,snap);
            setDraftConflict({base:snap.payload,mine:current,latest,conflicts:comparison.conflicts});setConflictChoices({});setAutoStatus('두 편집본 모두 보관됨');
            setMessage('다른 분이 같은 부분을 수정했습니다. 두 편집본 모두 보관했습니다. 학생에게 반영하기 전에 아래에서 내용을 골라 주세요.');
            return false;
          }
          intent={requestId:crypto.randomUUID(),payload:validateAuthorPayload(result.payload),expectedRevision:latest.revision,stamp:latest.public.stamp,create:false,rebase:false,saveSource:intent.saveSource,saveNote:intent.saveNote};
          saveIntent.current=intent;
          receipt=await authorRequest({action:'save',lessonId:snap.lessonId,...intent});merged=true;
        }
        if(receipt.revision!==intent.requestId)throw new Error('초안 저장 결과를 확인하지 못했습니다.');
        const fresh=await readAuthor(snap.lessonId) as AuthorSnapshot;
        saveIntent.current=null;saveEditorPayload.current=null;
        const current=live.current();
        const changedDuringSave=!authorValuesEqual(current,submittedPayload);
        const resolved=mergeAuthorDraft(submittedPayload,current,fresh.payload);
        publication.accept(fresh);setRebasing(false);setUncertain(false);
        if(resolved.conflicts.length){
          await backupAuthor(current,snap);
          setDraftConflict({base:submittedPayload,mine:current,latest:fresh,conflicts:resolved.conflicts});setConflictChoices({});
          setAutoStatus('두 편집본 모두 보관됨');return true;
        }
        if(!authorValuesEqual(resolved.payload,current))applyAuthorPayload(resolved.payload,fresh,false);
        else blockRef.current?.acknowledgeDraft(fresh.revision!,fresh.payload.blocks.active?fresh.payload.blocks.document:null);
        const needsSave=!authorValuesEqual(resolved.payload,fresh.payload);
        setDirty(needsSave);baseline.current=structuredClone(fresh.payload.form);
        if(!needsSave)draftRef.current?.clear();
        setDraftConflict(null);setConflictChoices({});
        setAutoStatus(needsSave?'이어 쓴 내용 저장 대기':'자동저장 완료');
        if(publishing&&(changedDuringSave||fresh.revision!==receipt.revision)){setMessage('추가 편집은 보관했습니다. 내용을 확인한 뒤 학생 화면에 반영해 주세요.');return false;}
        if (publishing) {
          await authorRequest({action:'publish',lessonId:snap.lessonId,revision:receipt.revision,requestId:crypto.randomUUID()});
          const published=await readAuthor(snap.lessonId) as AuthorSnapshot;
          if(published.revision!==receipt.revision)throw new Error('다른 화면에서 더 최신 초안을 저장했습니다. 다시 확인해 주세요.');
          publication.accept(published);
        }
        if(!automatic)setMessage(publishing ? '학생 화면에 반영했습니다. 공개 범위는 선택한 설정을 따릅니다.' : intent.saveSource==='autosave' ? '이전 자동저장을 복구했습니다. 직접 저장한 버전과 메모를 남기려면 ‘지금 저장’을 한 번 더 눌러 주세요.' : merged ? '서버에 초안을 저장했습니다. 다른 분의 수정도 함께 보관했습니다. 학생 화면은 바뀌지 않았습니다.' : '서버에 초안을 저장했습니다. 학생 화면은 바뀌지 않았습니다.');
        if(!automatic){setSaveNote(current=>current.trim()===intent.saveNote?'':current);onSaved?.();}return true;
      }
      const result = await send({ action: "save", section: "learning", id: storedId || undefined, values: { ...basic, day_number: Number(basic.day_number), content_type: format } }, "학습 기본 정보를 저장했습니다.");
      storedId ||= String((result.row as Row | undefined)?.id || "");
      if (!storedId) throw new Error("학습 등록 결과를 확인하지 못했습니다. 목록에서 등록 여부를 확인해 주세요.");
      setLessonId(storedId);
      baseline.current = { ...baseline.current, basic: { ...basic }, format };
      if (blockState.active) {
        if (!blockRef.current) throw new Error('학습 구성을 불러온 뒤 저장해 주세요.');
        await blockRef.current.save(storedId);
      } else if (selectedValue) {
        await send({ action: "save", section: "contents", id: contentExists ? storedId : undefined, values: {
          lesson_id: storedId,
          body_text: format === "text" ? bodyText : null,
          vod_url: format === "vod" ? videoUrl : null,
          external_url: format === "link" ? externalUrl : null,
          resource_storage_path: format === "material" ? resourcePath : null,
          resource_name: format === "material" ? resourceName.trim() || resourcePath.split("/").pop() : null,
        } }, "학습 내용을 저장했습니다.");
        setContentExists(true);
      }
      setDirty(false);
      baseline.current = { basic: { ...basic }, format, bodyText, videoUrl, externalUrl, resourceName, resourcePath };
      draftRef.current?.clear();
      setMessage(blockState.active || selectedValue ? "학습 기본 정보와 콘텐츠를 저장했습니다." : "학습 기본 정보를 저장했습니다. 콘텐츠를 이어서 등록해 주세요.");
      onSaved?.();
      return true;
    } catch (cause) {
      const status=Number((cause as {status?:number}).status);
      if(publication&&status>=400&&status<500)saveIntent.current=null;
      if(publication&&attempted&&(!status||status>=500))setUncertain(true);
      retryBlocked.current=true;window.setTimeout(()=>{retryBlocked.current=false;},5000);
      setAutoStatus('서버 저장 재시도 대기');draftRef.current?.saveNow();
      if(!automatic)setMessage((cause as Error).message);return false;
    } finally { inFlight.current=false;setSaving(false);setAutosaving(false); }
  }

  async function saveChosenConflict() {
    if(!draftConflict || busy || draftConflict.conflicts.some(item=>!conflictChoices[item.key]))return;
    try {
      const current=captureAuthorPayload();
      if(!authorValuesEqual(current,draftConflict.mine)) {
        const result=mergeAuthorDraft(draftConflict.base,current,draftConflict.latest.payload);
        setDraftConflict({...draftConflict,mine:current,conflicts:result.conflicts});setConflictChoices({});
        setMessage('비교하는 동안 작성 내용이 바뀌었습니다. 지금 작성한 내용으로 다시 확인해 주세요.');return;
      }
      const result=mergeAuthorDraft(draftConflict.base,current,draftConflict.latest.payload,conflictChoices);
      publication?.accept(draftConflict.latest);saveIntent.current=null;setUncertain(false);
      applyAuthorPayload(result.payload,draftConflict.latest,false);
      await save(false,{payload:result.payload,snapshot:draftConflict.latest});
    }catch(error){setMessage((error as Error).message);}
  }
  function applyAuthorPayload(payload: AuthorPayload, server: AuthorSnapshot, rebase = true) {
    live.current=()=>structuredClone(payload);
    const old=blockRef.current?.captureDraft();
    if(old)blockRef.current?.restoreDraft({...old,active:payload.blocks.active,document:payload.blocks.document,writer:{revision:server.revision,committed:server.payload.blocks.active ? server.payload.blocks.document : null,pending:null}},true);
    baseline.current=structuredClone(server.payload.form);
    const f=payload.form;setBasic({...f.basic});setFormat(f.format);setBodyText(f.bodyText);setVideoUrl(f.videoUrl);setExternalUrl(f.externalUrl);setResourceName(f.resourceName);setResourcePath(f.resourcePath);setDirty(true);setPreviewOnly(false);setRebasing(rebase);
  }
  async function recoverAuthor(version?:string, latest = false) {
    if(!publication || busy || inFlight.current)return;
    if(!await ask({ title: '다른 편집본 불러오기', message: '현재 편집 내용을 내려받거나 초안으로 저장했는지 확인해 주세요. 선택한 내용으로 편집 화면을 바꿀까요? 학생 화면은 그대로입니다.', confirmLabel: '불러오기', destructive: true }))return;
    setSaving(true);
    try {
      const fresh=await readAuthor(publication.snapshot.lessonId) as AuthorSnapshot;
      const selected=latest ? fresh.payload : (await readAuthor(fresh.lessonId,version || 'public')).payload;
      publication.accept(fresh);saveIntent.current=null;setUncertain(false);setDraftConflict(null);setConflictChoices({});applyAuthorPayload(selected,fresh,!latest);setMessage('편집 화면에 불러왔습니다. 내용은 자동저장됩니다. 완성되면 ‘학생 화면에 반영’을 눌러 주세요.');
    }catch(error){setMessage((error as Error).message);}finally{setSaving(false);}
  }
  function downloadAuthor() {
    const payload={form:{basic,format,bodyText,videoUrl,externalUrl,resourceName,resourcePath},blocks:blockRef.current?.captureDraft()};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='수업-편집내용.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  useEffect(() => { if (message && !validationNavigation.current) saveFeedbackRef.current?.scrollIntoView({ block: 'nearest' }); }, [message]);
  const changeKey=JSON.stringify({basic,format,bodyText,videoUrl,externalUrl,resourceName,resourcePath,blocks:blockState.changeKey});
  useEffect(()=>{live.current=captureAuthorPayload;autoLatest.current=()=>{
    if(publication&&(dirty||blockState.dirty)&&!inFlight.current&&!retryBlocked.current)void save(false,undefined,true);
  };});
  useEffect(()=>{if(!publication)return;const timer=window.setTimeout(()=>autoLatest.current(),1500);return()=>clearTimeout(timer);},[changeKey,publication,dirty,blockState.dirty]);
  const automaticEnabled=Boolean(publication);
  useEffect(()=>{if(!automaticEnabled)return;const timer=window.setInterval(()=>autoLatest.current(),5000);const online=()=>autoLatest.current();window.addEventListener('online',online);return()=>{clearInterval(timer);window.removeEventListener('online',online);};},[automaticEnabled]);
  useUnsavedLearningChanges(dirty || blockState.dirty || quizDirty, false, ask);
  useImperativeHandle(sessionRef, () => ({ dirty: dirty || blockState.dirty || quizDirty, busy, save }));
  function showPreview() {
    if (blockState.active) { setPreviewOnly(false); blockRef.current?.showPreview(); blockSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    setPreviewOnly(previous => !previous);
    requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  return <div className={"learning-editor" + (embedded ? " learning-editor--embedded" : "") + (validationAttempted ? " learning-was-validated" : "")}>
    {confirmation}
    {embedded ? <header className="studio-document-header adm-box"><div className="studio-document-heading"><p className="studio-step-label">1 · 수업 정보</p><p className="meta">{num(week, "week_number")}주차 · {displayDay}일차</p></div><div className="studio-document-title-row"><label>수업 제목<input form={formId} aria-label="수업 제목" required pattern={".*\\S.*"} maxLength={300} value={basic.title} onChange={event => changeBasic("title", event.target.value)} disabled={busy} /></label><div className="studio-document-actions"><AdminButton variant="outline" onClick={showPreview}>{previewOnly ? "편집으로" : "학습자 미리보기"}</AdminButton><AdminButton variant="primary" type="button" onClick={() => void save()} disabled={saveBlocked} aria-describedby={saveBlocked ? saveStatusId : undefined} loading={busy}>{publication ? "지금 저장" : "학습 저장"}</AdminButton></div></div><p className="meta studio-document-note" role="status">{publication ? `${autosaving ? "서버에 저장 중…" : autoStatus} · 완성되면 ‘학생 화면에 반영’을 눌러 주세요.` : row?.is_published && week?.is_published ? "공개 수업 · 저장하면 수강생 화면에도 반영됩니다." : row?.is_published ? "상위 주차가 비공개여서 수강생에게 보이지 않습니다." : "비공개 수업 · 공개 설정을 바꾸지 않으면 계속 비공개입니다."}</p></header> : <AdminHeading title="학습 콘텐츠 편집" eyebrow="LEARNING EDITOR" description={lessonId ? `Day ${displayDay} · ${t(week, "week_number") || "—"}주차 / ${basic.title}` : "일차별 학습 본문과 확인 퀴즈를 등록합니다."}>
      <AdminButton variant="outline" type="button" onClick={showPreview}>{previewOnly ? "편집으로" : "학습자 미리보기"}</AdminButton><AdminStatusBadge status={basic.is_published ? "published" : "hidden"} label={basic.is_published ? "공개" : "비공개"} />
    </AdminHeading>}
    {backupError && <p className="notice" role="alert">{backupError}</p>}
    {publication && !embedded && <p className="notice learning-autosave-status" role="status">{autosaving ? "서버에 저장 중…" : autoStatus} · 학생 화면은 ‘학생 화면에 반영’을 눌러야 바뀝니다.</p>}
    {publication && !rebasing && authorPublicChanged(publication.snapshot) && <p className="notice" role="status">학생에게 공개된 내용이 다른 곳에서 바뀌었습니다. 작성 내용은 계속 보관합니다. 반영 전 <button type="button" className="btn small" onClick={()=>{document.getElementById(`${formId}-history`)?.setAttribute("open", "");document.getElementById(`${formId}-history`)?.scrollIntoView({block:"nearest"});}}>공개본 비교하기</button></p>}
    {message && <div ref={saveFeedbackRef} className="notice learning-save-feedback" role="status" aria-live="polite"><strong>저장 안내</strong><span>{message}</span></div>}
    {draftConflict && <section className="notice learning-draft-conflict" aria-label="함께 편집한 내용 비교">
      <h2>같은 부분을 수정했어요</h2><p>서로 다른 부분은 함께 보관합니다. 겹친 부분만 선택해 주세요. 학생 화면은 바뀌지 않습니다.</p>
      {draftConflict.conflicts.length>1 && <div className="learning-draft-actions">{(['mine','latest'] as const).map(choice=><AdminButton key={choice} variant="outline" disabled={busy} onClick={()=>setConflictChoices(Object.fromEntries(draftConflict.conflicts.map(item=>[item.key,choice])))}>{choice==='mine'?'겹친 부분 모두 내 내용 선택':'겹친 부분 모두 다른 분 내용 선택'}</AdminButton>)}</div>}
      {draftConflict.conflicts.map(item=><fieldset key={item.key} disabled={busy}><legend>{item.label}</legend><div className="learning-conflict-options">{(['mine','latest'] as const).map(choice=><label key={choice}><span><input type="radio" name={`${formId}-${item.key}`} checked={conflictChoices[item.key]===choice} onChange={()=>setConflictChoices(previous=>({...previous,[item.key]:choice}))}/>{choice==='mine'?'내가 작성한 내용':'다른 분이 저장한 내용'}</span><pre>{item[choice]}</pre></label>)}</div></fieldset>)}
      <AdminButton variant="primary" onClick={()=>void saveChosenConflict()} disabled={busy || draftConflict.conflicts.some(item=>!conflictChoices[item.key])}>선택한 내용으로 초안 저장</AdminButton>
    </section>}
    {saveBlockedReason && <p id={saveStatusId} className="notice learning-save-status" role="status"><strong>저장 대기</strong> {saveBlockedReason}</p>}
    <div hidden={embedded} className="ops-callout mb16"><b>{basic.title || "새 학습"}</b> <span className="muted">· 본문과 확인 퀴즈를 함께 편집합니다.</span></div>
    <form ref={formRef} id={formId} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      <EditorSettings embedded={embedded}>
      <section className="panel" hidden={previewOnly}>
        <div className="panel-head"><h2>기본 정보</h2><label className="review-switch"><input type="checkbox" checked={basic.is_published} onChange={event => changeBasic("is_published", event.target.checked)} disabled={busy} /> 공개</label></div>
        <fieldset className="section-pad form-grid learning-editor-fields" disabled={busy}>
          <Field label="주차 안 수업 순서 *" hint="표시 일차는 앞 주차의 수업 수를 합산해 자동으로 계산합니다. 0주차는 제외합니다."><input type="number" min={1} max={2147483647} value={basic.day_number} required onChange={event => changeBasic("day_number", event.target.value)} /></Field>
          <Field label="주차 (Week) *"><select value={basic.week_id} required onChange={event => changeBasic("week_id", event.target.value)}><option value="">주차 선택</option>{(data.curriculum_weeks || []).filter(item=>courseId ? item.course_id === courseId : !publication || publication.isNew || item.course_id === course?.id).map(item => <option key={item.id} value={item.id}>{t((data.courses || []).find(entry => entry.id === item.course_id), "title")} · {num(item, "week_number")}주차 · {t(item, "title")}</option>)}</select></Field>
          <Field label="제목 *" wide><input value={basic.title} maxLength={300} required pattern={".*\\S.*"} onChange={event => changeBasic("title", event.target.value)} /></Field>
          {!blockState.active && <Field label="콘텐츠 유형"><select value={format} onChange={event => changeFormat(event.target.value as ContentType)}>{formats.map(item => <option value={item.key} key={item.key}>{item.label}</option>)}</select></Field>}
          <Field label="소요 시간" hint="예: 20분 · 영상 15분 + 실습 10분"><input value={basic.duration_label} onChange={event => changeBasic("duration_label", event.target.value)} /></Field>
          <div className="field wide"><label className="review-switch"><input type="checkbox" checked={basic.is_preview} onChange={event => changeBasic("is_preview", event.target.checked)} /> 무료 미리보기</label>
            <small>기본 커리큘럼의 주차와 수업이 공개된 상태에서 선택하면 누구나 본문과 영상을 볼 수 있습니다. 실습 제출과 파일 다운로드는 제외됩니다.</small>
            {lessonId && <PreviewCount lesson={String(lessonId)}/>}</div>
        </fieldset>
      </section>
      </EditorSettings>
      {blockEditingEnabled && <section ref={blockSectionRef} className="panel mt24 studio-learning-section" hidden={previewOnly}><div className="panel-head"><h2>{embedded && "2 · "}학습 구성</h2></div><div className="section-pad">
        {resourcePath && <p className="notice">등록된 자료 파일은 학습 본문 아래에서 계속 다운로드할 수 있습니다.</p>}
        <LessonBlockAuthor autosave={Boolean(publication)} key={row?.id || 'new'} ref={blockRef} lessonId={lessonId} initialSnapshot={publication ? {revision:publication.snapshot.revision,document:publication.snapshot.payload.blocks.active ? publication.snapshot.payload.blocks.document : null,editable:true} : undefined} courseId={course?.id} sources={cardSources} legacyBlocks={legacyBlocks} disabled={pending || saving || uploadStatus === "uploading"} onState={setBlockState} />
      </div></section>}
      {blockEditingEnabled && blockState.active && lessonId && (!publication || !publication.isNew) && <section className="studio-ongoing-section"><p className="studio-step-label">{embedded && "3 · "}반복 학습 운영</p>{publication && <p className="notice">반복 학습 운영 설정은 아래에서 별도로 저장하며 바로 적용됩니다.</p>}<OngoingLessonSettings lessonId={lessonId} disabled={saveBlocked || dirty || blockState.dirty || Boolean(publication && publication.snapshot.revision !== publication.snapshot.publishedRevision)} /></section>}
      {!blockState.active && !(blockEditingEnabled && blockState.blocked) && <section ref={contentSectionRef} data-validation-error={contentIssue ? true : undefined} className={"panel" + (previewOnly ? "" : " mt24")} onInput={() => setContentIssue("")} onChange={() => setContentIssue("")}>
        {contentIssue && <p className="lesson-validation-error" role="alert">{contentIssue}</p>}<div className="panel-head"><h2>학습 본문</h2><span className="meta">{t(course, "title") || "학습 콘텐츠와 미리보기"}</span></div>
        <div className={"section-pad lesson-body-grid" + (previewOnly ? " learning-preview-only" : "")}>
          <fieldset className="learning-editor-fields learning-content-fields" disabled={busy} hidden={previewOnly}>
            <Field label="도입 · 학습 안내"><textarea rows={3} value={basic.description} onChange={event => changeBasic("description", event.target.value)} /></Field>
            <div className="learning-content-tabs" role="tablist" aria-label="학습 콘텐츠 유형">{formats.map(item => <button className={format === item.key ? "active" : ""} type="button" role="tab" aria-selected={format === item.key} aria-controls={`lesson-content-${item.key}`} key={item.key} onClick={() => changeFormat(item.key)}><item.icon size={15} />{item.label}</button>)}</div>
            <div id={`lesson-content-${format}`} role="tabpanel" aria-label={formats.find(item => item.key === format)?.label}>
              {format === "text" && <LessonBodyEditor value={bodyText} disabled={busy} onChange={value => { setBodyText(value); setDirty(true); }} />}
              {format === "vod" && <Field label="영상 URL" hint="공유할 YouTube·Vimeo 또는 동영상 주소를 입력해 주세요."><input type="url" value={videoUrl} required={contentExists} onChange={event => { setVideoUrl(event.target.value); setDirty(true); }} placeholder="https://" /></Field>}
              {format === "material" && <><Field label="자료 이름"><input value={resourceName} onChange={event => { setResourceName(event.target.value); setDirty(true); }} placeholder="다운로드 목록에 표시할 이름" /></Field><div className="upload-box learning-material-upload"><Download aria-hidden="true" /><p>PDF · 문서 · 템플릿 자료 추가</p><UploadField name="learning_resource" value={resourcePath} image={false} disabled={busy} onChange={value => { setResourcePath(value); setDirty(true); }} onStatusChange={setUploadStatus} /><p className="meta">등록한 파일은 수강 권한이 있는 회원에게 제공됩니다.</p></div></>}
              {format === "link" && <Field label="외부 학습 링크"><input type="url" value={externalUrl} required={contentExists} onChange={event => { setExternalUrl(event.target.value); setDirty(true); }} placeholder="https://" /></Field>}
            </div>
          </fieldset>
          <aside className="preview-window" ref={previewRef}>
            <div className="preview-window-top"><b>학습자 화면</b><span>본문 미리보기</span></div>
            <div className="safe-html-preview"><div className="learning-preview-badges"><Badge>DAY {displayDay}</Badge>{basic.duration_label && <Badge>{basic.duration_label}</Badge>}</div><h2>{basic.title || "학습 제목"}</h2>{basic.description && <p className="intro-preview">{basic.description}</p>}
              {format === "text" && <div className="reading-copy"><LessonText text={bodyText || "학습 내용을 작성하면 이곳에 표시됩니다."} /></div>}
              {format === "vod" && (safeUrl(videoUrl) ? <Video url={videoUrl} /> : <div className="learning-content-placeholder"><VideoIcon /><p>영상 URL을 등록해 주세요.</p></div>)}
              {format === "material" && <div className="learning-resource-preview"><Download size={20} /><div><b>{resourceName || "학습 자료"}</b><p className="meta">{resourcePath ? "자료 파일 등록됨 · 수강 회원에게 제공" : "파일을 등록해 주세요."}</p></div></div>}
              {format === "link" && (safeUrl(externalUrl) ? <a className="btn primary" href={safeUrl(externalUrl)} target="_blank" rel="noreferrer">외부 학습 열기<ExternalLink size={16} /></a> : <div className="learning-content-placeholder"><ExternalLink /><p>외부 학습 주소를 등록해 주세요.</p></div>)}
            </div>
          </aside>
        </div>
      </section>}
      {publication&&<details className="author-save-note"><summary>저장 메모 남기기 (선택)</summary><label>이번 수정 메모<input maxLength={160} value={saveNote} onChange={e=>setSaveNote(e.target.value)} placeholder="예: 설치 설명 보완"/></label><small>‘지금 저장’을 누르면 이 메모와 함께 중요한 버전으로 남습니다. 학생 화면은 바뀌지 않습니다.</small></details>}
      <div className="editor-savebar adm-savebar"><span id={`${saveStatusId}-bottom`} className="dirty-note" role="status">{saveBlockedReason || (publication ? autoStatus : dirty || blockState.dirty ? "저장하지 않은 변경사항이 있습니다." : "기본 정보와 학습 내용을 함께 저장합니다.")}</span><AdminButton variant="outline" type="button" onClick={close} disabled={busy} hidden={embedded}><ArrowLeft size={16} />목록으로</AdminButton><AdminButton variant="primary" type="submit" disabled={saveBlocked} aria-describedby={`${saveStatusId}-bottom`} loading={busy}>{blockState.uploading ? "파일 업로드 중…" : busy || autosaving ? "저장 중…" : publication ? "지금 저장" : lessonId ? "학습 저장" : "학습 등록"}</AdminButton>{publication && <AdminButton variant="primary" type="button" disabled={publishBlocked} aria-describedby={`${saveStatusId}-bottom`} onClick={()=>void save(true)}>학생 화면에 반영</AdminButton>}</div>
    </form>
    <section ref={quizSectionRef} className="panel mt24 learning-quiz-panel studio-quiz-section" data-validation-error={validationAttempted && quizDirty ? true : undefined} hidden={previewOnly}>
      {validationAttempted && quizDirty && <p className="lesson-validation-error" role="alert">확인 퀴즈의 변경사항을 먼저 저장해 주세요.</p>}
      {publication && <p className="notice">아래 미션 확인 퀴즈는 별도 저장됩니다. 퀴즈 저장을 누르면 학생 화면에도 바로 반영됩니다. 본문 안에 넣은 확인 문제는 위 초안에 포함됩니다.</p>}
      {missions.length > 1 && <div className="section-pad learning-mission-picker"><Field label="퀴즈를 연결할 미션"><select value={mission?.id || ""} onChange={event => setSelectedMissionId(event.target.value)} disabled={busy || quizDirty}>{missions.map(item => <option key={item.id} value={item.id}>{t(item, "title")}</option>)}</select></Field></div>}
      {mission ? <LessonQuiz key={`${mission.id}-${quiz?.revision || "new"}`} mission={mission} current={quiz} pending={busy} send={send} onDirty={setQuizDirty} stepLabel={embedded ? "4" : undefined} /> : <><div className="panel-head"><h2>{embedded && "4 · "}확인 퀴즈</h2><AdminLinkButton size="sm" href="/admin/missions">미션 관리</AdminLinkButton></div><div className="section-pad"><AdminEmptyState title={lessonId ? "연결된 미션이 없습니다." : "학습 등록 후 퀴즈를 연결할 수 있습니다."}>미션 관리에서 이 학습에 미션을 등록한 뒤 질문·선택지·정답을 설정하세요.</AdminEmptyState></div></>}
    </section>
    {(publication || (blockEditingEnabled && actorId)) && <details id={`${formId}-history`} className="studio-version-section" aria-label="버전과 임시저장"><summary>저장 기록 · 이전 편집본 복구</summary>
      {embedded && <header className="studio-section-heading"><span>5</span><div><h2>버전·임시저장</h2><p>저장 기록과 기기 복구 옵션을 확인합니다.</p></div></header>}
      <div className="studio-version-grid">
        {publication && <section className="notice lesson-publication-panel" aria-label="초안과 학생 공개본">
          <b>{publication.snapshot.revision === publication.snapshot.publishedRevision && publication.snapshot.publishedStamp === publication.snapshot.public.stamp ? '저장한 초안이 학생 화면에 반영됐습니다.' : publication.snapshot.revision ? '학생 화면에 반영하지 않은 초안이 있습니다.' : '편집 내용은 먼저 초안으로 저장합니다.'}</b>
          <p>제목·본문·질문·영상은 자동저장됩니다. ‘학생 화면에 반영’을 누르기 전까지 학생에게는 기존 수업이 보입니다. 같은 상품의 기수별 공개 설정은 유지됩니다.</p>
          {(uncertain || authorPublicChanged(publication.snapshot)) && <p role="alert">{uncertain ? '서버 저장을 다시 시도하고 있습니다. 계속 작성할 수 있습니다.' : '다른 곳에서 학생 화면의 내용이나 공개 설정을 바꿨습니다. 공개본을 불러와 비교한 뒤 다시 편집해 주세요.'}</p>}
          <div className="learning-draft-actions"><button type="button" className="btn" onClick={downloadAuthor} disabled={busy}>편집 내용 내려받기</button>{(!publication.isNew || uncertain) && <button type="button" className="btn" onClick={()=>void recoverAuthor(undefined,true)} disabled={busy || Boolean(blockEditingEnabled && !blockState.draftReady)}>서버 초안 다시 불러오기</button>}{!publication.isNew && <button type="button" className="btn" onClick={()=>void recoverAuthor()} disabled={busy || Boolean(blockEditingEnabled && !blockState.draftReady)}>현재 공개본 불러오기</button>}</div>
          <LessonAuthorHistory key={publication.snapshot.lessonId} lessonId={publication.snapshot.lessonId} revision={publication.snapshot.revision} disabled={busy || autosaving || Boolean(blockEditingEnabled && !blockState.draftReady)} onRestore={revision=>void recoverAuthor(revision)}/>
        </section>}
        {blockEditingEnabled && actorId && (publication ? <LearningAutosaveBackup actorId={actorId} lessonId={draftScope} dirty={dirty || blockState.dirty} ready={Boolean(blockState.draftReady)} changeKey={changeKey} capture={captureDraft} restore={restoreDraft} handleRef={draftRef} onPending={setDraftPending} onError={setBackupError} /> : <LearningEditorDraftPanel serverDrafts={false} key={`${actorId}:${row?.id || 'new'}`} actorId={actorId} lessonId={row?.id || ''} dirty={dirty || blockState.dirty} ready={!busy && Boolean(blockState.draftReady)} capture={captureDraft} restore={restoreDraft} handleRef={draftRef} onPending={setDraftPending} />)}
      </div>
    </details>}
  </div>;
}
