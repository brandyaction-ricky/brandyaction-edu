"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LessonBlockAutosave, type AutosaveState } from '@/lib/lesson-block-autosave';
import { defaultBlockCompletion, missingBlockRequirements, type LessonBlockAnswers, type PublicBlockDocument, type PublicLessonBlock } from '@/lib/lesson-blocks';
import { canRenderLessonBlocks, LessonBlockView, type BlockGrade } from './lesson-block-view';
import { blockSubmissionState, canEditBlockSubmission, type BlockSubmission as Submission } from '@/lib/lesson-block-review';
import { OngoingLessonSession } from './ongoing-lesson-session';
import { BlockSubmissionHistory } from './lesson-block-submission-history';

import { ResourceRow, Video } from './primitives';
import { LessonText } from './lesson-text';
import { safeUrl } from '@/lib/platform';
import { LessonSaveStatus } from './lesson-save-status';
import { LessonPages, type RenderContinuation } from './lesson-pages';
import { useCampusDraftGuard } from '@/features/campus/ui/draft-guard';

function CampusLessonGuard({ dirty, busy }: { dirty: boolean; busy: boolean }) {
  useCampusDraftGuard(dirty, busy, 'campus-lesson');
  return null;
}

export type CampusMaterial = { description?: string; updatedAt: string; body?: string; video?: string; link?: string; resourceName: string | null };

type Snapshot = {
  campus?: CampusMaterial;
  ongoing?: string | null;
  practice?: { enabled: boolean; draft: Snapshot['draft'] } | null;
  document: PublicBlockDocument | null; revision: string | null; currentRevision: string | null;
  draft: { values: LessonBlockAnswers; writeId: string; updatedAt: string } | null;
  previousDrafts: { revision: string; updatedAt: string }[];
  submission?: Submission | null;
  submissions?: Submission[];
  /** Staff/admin reading a lesson their enrollment has not unlocked yet: nothing is saved. */
  staffPreview?: boolean;
};
async function request<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', signal, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  let data;
  try { data = await response.json(); } catch { throw new Error('서버 응답을 확인하지 못했습니다. 다시 시도해 주세요.'); }
  if (!response.ok) throw Object.assign(new Error(typeof data?.error === 'string' ? data.error : '학습 정보를 처리하지 못했습니다.'), { status: response.status });
  return data;
}

function SessionContent({ snapshot, lessonId, enrollmentId, readOnly, onSelectRevision, onPracticeSaved, onCompleted, campusGuided, inRoom, renderContinuation, completed }: { renderContinuation?: RenderContinuation; completed?: boolean; campusGuided?: boolean; inRoom?: boolean; snapshot: Snapshot; lessonId: string; enrollmentId: string; readOnly: boolean; onSelectRevision: (revision: string | null) => void; onPracticeSaved?: () => void; onCompleted?: () => void }) {
  const practice = snapshot.practice?.enabled === true;
  const draft = practice ? snapshot.practice?.draft : snapshot.draft;
  const canPractice = practice && snapshot.revision === snapshot.currentRevision;
  const [values, setValues] = useState<LessonBlockAnswers>(() => draft?.values || snapshot.draft?.values || { blocks: {}, checklist: [] });
  const [status, setStatus] = useState<AutosaveState>({ phase: 'saved', message: '', updatedAt: draft?.updatedAt || null });
  const saver = useRef<LessonBlockAutosave | null>(null);
  const valuesRef = useRef(values);
  const uploadsRef = useRef(new Set<string>());
  const [uploading, setUploading] = useState(false);
  function filePending(id: string, pending: boolean) { if (pending) uploadsRef.current.add(id); else uploadsRef.current.delete(id); setUploading(uploadsRef.current.size > 0); }
  const historical = snapshot.revision !== snapshot.currentRevision;
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (historical || (!hash.startsWith('lesson-block-') && hash !== 'lesson-reading-start')) return;
    (document.getElementById(hash) || document.getElementById('lesson-reading-start'))?.scrollIntoView({ block: 'start' });
  }, [historical]);
  const [submission, setSubmission] = useState(snapshot.submission || null);
  const [submitting, setSubmitting] = useState(false), [submitError, setSubmitError] = useState('');
  const [submitUncertain, setSubmitUncertain] = useState(false);
  const submissionRequest = useRef<{ requestId: string; writeId: string } | null>(null);
  const reopenRequest = useRef<string | null>(null);
  const [reopening, setReopening] = useState(false);
  const locked = !practice && !canEditBlockSubmission(submission);
  const reviewPrompts = (snapshot.staffPreview === true || (locked && !readOnly)) && !historical && !submitting && !submitUncertain;
  const submissionState = submission && blockSubmissionState(submission);
  const submissionHistory = submission ? [submission, ...(snapshot.submissions || []).filter(item => item.id !== submission.id)] : snapshot.submissions || [];
  const credited = useRef(false);
  useEffect(() => {
    if (!practice && !historical && !credited.current && ['approved', 'completed'].includes(submissionState || '')) { credited.current = true; onCompleted?.(); }
  }, [practice, historical, submissionState, onCompleted]);
  const readingOnly = canPractice && !snapshot.document?.checklist.length && !pageHasInputs(snapshot.document?.blocks, false);
  const practiceSaved = canPractice && Boolean(draft || status.updatedAt);
  useEffect(() => {
    if (practiceSaved) onPracticeSaved?.();
  }, [practiceSaved, onPracticeSaved]);

  const policy = snapshot.document?.completion || defaultBlockCompletion;
  const missing = snapshot.document ? missingBlockRequirements(snapshot.document, values) : [];
  useEffect(() => {
    if ((readOnly && !canPractice) || historical || (!practice && !canEditBlockSubmission(snapshot.submission))) return;
    // Create inside the effect: StrictMode setup/cleanup must not leave a
    // disposed controller attached to a newly mounted lesson.
    const autosave = new LessonBlockAutosave(draft?.values || snapshot.draft?.values || { blocks: {}, checklist: [] }, draft?.writeId || null, write => request('/api/platform/lesson-blocks', { action: practice ? 'practice-draft' : 'draft', lessonId, enrollmentId, revision: snapshot.revision, ...write }));
    saver.current = autosave;
    const unsubscribe = autosave.subscribe(() => setStatus(autosave.getSnapshot()));
    function unload(event: BeforeUnloadEvent) { if (autosave.hasUnsaved() || uploadsRef.current.size > 0) { event.preventDefault(); event.returnValue = ''; } }
    function leaving(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || link.target === '_blank' || link.hasAttribute('download') || !autosave.hasUnsaved() && !uploadsRef.current.size) return;
      const target = new URL(link.href, location.href);
      if (target.origin === location.origin && target.pathname === location.pathname && target.search === location.search) return;
      if (!window.confirm('저장되지 않은 답변이 있습니다. 이 화면을 나가면 현재 입력을 잃을 수 있습니다. 이동할까요?')) { event.preventDefault(); event.stopPropagation(); }
    }
    if (!campusGuided && !inRoom) {
      window.addEventListener('beforeunload', unload);
      document.addEventListener('click', leaving, true);
    }
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leaving, true); unsubscribe(); autosave.dispose(); saver.current = null; };
  }, [snapshot, lessonId, enrollmentId, historical, readOnly, practice, canPractice, draft, campusGuided, inRoom]);
  function change(next: LessonBlockAnswers) {
    if (submitError && !submitUncertain) setSubmitError('');
    valuesRef.current = next;
    setValues(next);
    saver.current?.change(next);
  }
  function select(revision: string | null) {
    if ((saver.current?.hasUnsaved() || uploadsRef.current.size > 0) && !window.confirm('저장되지 않은 답변이 있습니다. 현재 입력을 보관한 뒤 다른 기록을 열어 주세요. 계속 이동할까요?')) return;
    onSelectRevision(revision);
  }
  async function grade(blockId: string): Promise<BlockGrade> {
    const data = await request<{ result: BlockGrade }>('/api/platform/lesson-blocks', { action: 'grade', lessonId, enrollmentId, revision: snapshot.revision, blockId, values: valuesRef.current });
    return data.result;
  }
  async function submit() {
    if (practice || readOnly || submitting || historical || locked || uploadsRef.current.size > 0 || !saver.current) return;
    if (missing.length) { setSubmitError('아래 필수 항목을 먼저 완료해 주세요.'); return; }
    setSubmitting(true); setSubmitError('');
    try {
      const writeId = await saver.current.finish();
      if (!submissionRequest.current || submissionRequest.current.writeId !== writeId) submissionRequest.current = { requestId: crypto.randomUUID(), writeId };
      const result = await request<Submission>('/api/platform/lesson-blocks', { action: 'submit', lessonId, enrollmentId, revision: snapshot.revision, ...submissionRequest.current });
      if (result.revision !== snapshot.revision || result.writeId !== writeId || !['completed', 'submitted'].includes(result.outcome)) throw new Error('제출 결과를 확인하지 못했습니다. 다시 시도해 주세요.');
      setSubmission(result);
    } catch (error) {
      const failure = error as { message: string; status?: number };
      const uncertain = Boolean(submissionRequest.current) && (!failure.status || failure.status >= 500);
      setSubmitUncertain(uncertain);
      setSubmitError(failure.message + (uncertain ? ' 같은 답변으로 다시 제출해 결과를 확인해 주세요.' : ''));
    }
    finally { setSubmitting(false); }
  }
  async function reopen() {
    if (practice || readOnly || !submission || reopening || !window.confirm('제출한 답변을 수정할까요? 이전 제출물과 검토 의견은 보관되며 이미 완료한 진도는 유지됩니다.')) return;
    setReopening(true); setSubmitError('');
    reopenRequest.current ??= crypto.randomUUID();
    try {
      await request('/api/platform/lesson-blocks', { action: 'reopen', lessonId, enrollmentId, revision: snapshot.revision,
        submissionId: submission.id, expectedStateId: submission.stateId || submission.id, requestId: reopenRequest.current });
      select(null);
    } catch (error) { setSubmitError((error as Error).message); }
    finally { setReopening(false); }
  }
  function downloadAnswers() {
    // Contains only this user's normal answers, never ephemeral secret fields
    // or quiz answer keys. The download is an explicit user action.
    const url = URL.createObjectURL(new Blob([JSON.stringify({ lessonId, revision: snapshot.revision, values }, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = '내-학습-답변.json'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section id="lesson-reading-start" className="lesson-block-session" aria-label="학습 내용과 내 답변">
    {practice && <div className="lb-session-notice">졸업생 개인 실습입니다. 입력·저장과 프롬프트 생성은 계속 이용할 수 있습니다. 공식 미션 제출과 멘토 검수는 종료되었습니다.</div>}
    {snapshot.staffPreview ? <div className="lb-session-notice">운영진 미리보기예요. 수강생에게는 아직 잠긴 수업이라 답변은 저장되지 않아요.</div>
      : readOnly && !practice ? <div className="lb-session-notice">졸업생 열람 모드입니다. 공개된 최신 수업과 기존 답변을 볼 수 있습니다.</div>
      : historical ? <div className="lb-session-notice">이전 수업에서 작성한 답변입니다. 읽기만 할 수 있습니다. <button className="btn small" type="button" onClick={() => select(null)}>현재 수업으로</button></div>
      : null}
    {submission?.feedback && <div className="lb-session-notice"><h3>멘토 피드백</h3><p className="reading-copy">{submission.feedback}</p></div>}
    {(campusGuided || inRoom) && <CampusLessonGuard dirty={status.phase !== 'saved'} busy={uploading || submitting || reopening || status.phase === 'saving'} />}
    <LessonPages lessonId={lessonId} continuation={!historical && renderContinuation?.(Boolean((locked || readOnly || completed) && !uploading && !submitting && !reopening && status.phase === 'saved'))} positionKey={campusGuided ? `campus:page:${enrollmentId}:${lessonId}:${snapshot.revision}` : undefined} enabled={!!campusGuided} document={snapshot.document} busy={uploading || submitting || reopening}>{(pageBlocks, last) => <>
    {snapshot.document && <LessonBlockView pageBlocks={pageBlocks} showChecklist={last} floatingAudio={!campusGuided} showOutline={!campusGuided} document={snapshot.document} values={values} onChange={change} fileContext={{ lessonId, enrollmentId, revision: snapshot.revision! }} onFilePending={filePending} onAnswerChange={(id, value) => change({ ...valuesRef.current, blocks: { ...valuesRef.current.blocks, [id]: value } })} filesReadOnly={practice} readOnly={(readOnly && !canPractice) || historical || submitting || submitUncertain || locked} reviewPrompts={reviewPrompts} grade={(readOnly && !canPractice) || historical || locked ? undefined : grade} />}
    {(!readOnly || canPractice) && !historical && !locked && (status.phase !== 'saved' || (!readingOnly && pageHasInputs(pageBlocks, last))) && <LessonSaveStatus status={status} hasDraft={Boolean(draft)} practice={practice} onSave={() => void saver.current?.flush()} />}
    {(status.phase === 'error' || status.phase === 'conflict') && <div className="lb-session-notice" role="alert"><p>{status.message} 현재 입력은 이 화면에 남아 있습니다.</p><button className="btn small" type="button" onClick={downloadAnswers}>현재 답변 내려받기</button>{status.phase === 'conflict' && <a className="btn small" href={`/learn/${enrollmentId}/${lessonId}`} target="_blank" rel="noopener noreferrer">최신 수업 새 탭에서 열기</a>}</div>}
    {last && readingOnly && status.phase === 'saved' && (practiceSaved
      ? <p className="meta" role="status">읽은 수업으로 기록했어요.</p>
      : onPracticeSaved &&
      <button type="button" className="btn primary" onClick={() => {
        // Explicitly persist a personal reading record for a lesson with no inputs.
        // The autosaver reports failures and retries with the same write id.
        void saver.current?.finish().catch(() => {});
      }}>읽은 수업으로 표시</button>)}
    {last && !practice && !readOnly && !historical && <section className="lb-session-notice" aria-label="학습 제출">
      {locked ? <>
        <p role="status">{submissionState === 'completed' ? '학습을 완료했습니다.' : submissionState === 'approved' ? submission?.approvalKind === 'automatic' ? '자동승인되어 학습을 완료했습니다.' : '멘토가 승인했습니다. 학습을 완료했습니다.' : '미션을 제출했습니다. 멘토의 확인을 기다려 주세요.'}</p>
        <button className="btn small" type="button" disabled={reopening} onClick={() => select(null)}>검토 결과 새로고침</button>
        {submission?.outcome === 'submitted' && <button className="btn small" type="button" disabled={reopening} onClick={() => void reopen()}>{reopening ? '답변을 여는 중…' : '답변 수정하기'}</button>}
        {submitError && <p role="alert">{submitError}</p>}
      </> : <>
        {submission && <p>{submissionState === 'changes_requested' ? '수정 요청을 받았습니다. 피드백을 확인하고 답변을 다시 제출해 주세요.' : '답변을 수정하고 다시 제출할 수 있습니다.'}</p>}
        <p>{policy.mode === 'mentor'
          ? '‘미션 제출하기’를 누른 뒤 승인이 끝나면 진도에 반영돼요.'
          : '‘학습 완료하기’를 누르면 답변이 저장되고 진도에 반영돼요.'}</p>
        {campusGuided && <p>빠뜨린 필수 답변은 목차에서 앞 작업을 열어 채울 수 있어요.</p>}
        {uploading ? <p role="status">파일을 업로드하고 있습니다. 업로드가 끝나면 버튼을 누를 수 있습니다.</p>
          : submitting ? <p role="status">답변을 저장하고 제출하고 있습니다. 완료될 때까지 잠시 기다려 주세요.</p>
          : status.phase === 'conflict' ? <p role="status">위에서 최신 수업을 새 탭으로 열고, 현재 답변을 옮겨 저장한 뒤 학습을 완료해 주세요.</p> : null}
        {submitError && <div role="alert"><p>{submitError}</p>{missing.length > 0 && <ul>{missing.map((item, index) => <li key={`${item.id}:${index}`}>{item.label}</li>)}</ul>}</div>}
        <button className="btn primary" type="button" disabled={uploading || submitting || status.phase === 'conflict'} onClick={() => void submit()}>{submitting ? '저장·제출 중…' : policy.mode === 'mentor' ? '미션 제출하기' : '학습 완료하기'}</button>
      </>}
    </section>}
    </>}</LessonPages>
    <BlockSubmissionHistory submissions={submissionHistory} enrollmentId={enrollmentId} />
    {snapshot.previousDrafts.length > 0 && <details className="mt24"><summary>이전 수업에서 쓴 답변 보기</summary>{snapshot.previousDrafts.map(draft => <p key={draft.revision}><button type="button" className="btn small" onClick={() => select(draft.revision)}>{new Date(draft.updatedAt).toLocaleString('ko-KR')} 답변</button></p>)}</details>}
  </section>;
}

// Integrate only after the lesson-block DB migration is installed. Existing
// lesson_contents are rendered via fallback when no block document exists.
type SessionProps = { renderContinuation?: RenderContinuation; completed?: boolean; campusGuided?: boolean; inRoom?: boolean; lessonId: string; enrollmentId: string; readOnly?: boolean; fallback?: ReactNode; onPracticeSaved?: () => void; onCompleted?: () => void };
export function LessonBlockSession(props: SessionProps) {
  return <SessionLoader key={`${props.enrollmentId}:${props.lessonId}`} {...props} />;
}
function SessionLoader({ lessonId, enrollmentId, readOnly = false, fallback, onPracticeSaved, onCompleted, campusGuided, inRoom, completed, renderContinuation }: SessionProps) {
  const [selection, setSelection] = useState<{ revision: string | null; reload: number }>({ revision: null, reload: 0 });
  const [loaded, setLoaded] = useState<{ key: string; snapshot?: Snapshot; error?: string } | null>(null);
  const key = `${enrollmentId}:${lessonId}:${selection.revision || ''}:${selection.reload}`;
  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ lesson: lessonId, enrollment: enrollmentId });
    if (campusGuided) query.set('campus', '1');
    if (selection.revision) query.set('revision', selection.revision);
    void request<Snapshot>(`/api/platform/lesson-blocks?${query}`, undefined, abort.signal).then(snapshot => { if (!abort.signal.aborted) setLoaded({ key, snapshot }); }).catch(error => { if (!abort.signal.aborted) setLoaded({ key, error: (error as Error).message }); });
    return () => abort.abort();
  }, [lessonId, enrollmentId, selection.revision, key, campusGuided]);
  function select(revision: string | null) { setSelection(previous => ({ revision, reload: previous.reload + 1 })); }
  if (loaded?.key !== key) return <p role="status">학습 내용과 저장된 답변을 불러오고 있습니다.</p>;
  if (loaded.error) return <div className="lb-session-notice" role="alert"><p>{loaded.error}</p><button type="button" className="btn small" onClick={() => select(selection.revision)}>다시 불러오기</button></div>;
  if (loaded.snapshot?.ongoing && !loaded.snapshot.practice?.enabled) return <OngoingLessonSession lessonId={lessonId} enrollmentId={enrollmentId} readOnly={readOnly} renderContinuation={renderContinuation} />;
  const material = loaded.snapshot?.campus;
  const intro = material?.description && <p>{material.description}</p>;
  const resource = material?.resourceName && <ResourceRow content={{id: lessonId, lesson_id: lessonId, resource_name: material.resourceName}} />;
  if (!loaded.snapshot?.document) return campusGuided && material
    ? <>{intro}<LegacyCampusLesson material={material} lessonId={lessonId} enrollmentId={enrollmentId} readOnly={readOnly || loaded.snapshot?.staffPreview === true} completed={completed} onCompleted={onCompleted} renderContinuation={renderContinuation} />{resource}</>
    : <>{fallback}</>;
  if (!canRenderLessonBlocks(loaded.snapshot.document)) return <p role="alert">학습 도구를 준비하고 있습니다. 잠시 후 다시 확인해 주세요.</p>;
  return <>{intro}<SessionContent completed={completed} renderContinuation={renderContinuation} inRoom={inRoom} campusGuided={campusGuided} key={key} snapshot={loaded.snapshot} lessonId={lessonId} enrollmentId={enrollmentId} readOnly={readOnly || loaded.snapshot.staffPreview === true} onSelectRevision={select} onPracticeSaved={onPracticeSaved} onCompleted={onCompleted} />{resource}{loaded.snapshot.ongoing && loaded.snapshot.practice?.enabled && <details className="mt24"><summary>졸업 전 기간별 챌린지 기록 보기</summary><OngoingLessonSession lessonId={lessonId} enrollmentId={enrollmentId} readOnly /></details>}</>;
}

export function LegacyCampusLesson({ material, lessonId, enrollmentId, readOnly, completed, onCompleted, renderContinuation }: SessionProps & { material: CampusMaterial }) {
  const [saving, setSaving] = useState(false), [done, setDone] = useState(!!completed), [error, setError] = useState('');
  useCampusDraftGuard(false, saving, 'campus-lesson');
  const blocks: PublicBlockDocument['blocks'] = [];
  if (safeUrl(material.video)) blocks.push({id:'video', type:'video', url:safeUrl(material.video)});
  if (safeUrl(material.link)) blocks.push({id:'link', type:'link', url:safeUrl(material.link), content:'외부 학습 열기'});
  blocks.push({id:'body', type:'text', content: material.body || material.description || '학습 콘텐츠를 준비하고 있습니다.'});
  const document: PublicBlockDocument = {schemaVersion:1, blocks, checklist:[]};
  async function complete() {
    setSaving(true); setError('');
    try {
      await request('/api/platform', {action:'progress', enrollmentId, lessonId});
      setDone(true); onCompleted?.();
    } catch (err) { setError((err as Error).message); } finally { setSaving(false); }
  }
  return <LessonPages lessonId={lessonId} continuation={renderContinuation?.(Boolean(!saving && (done || readOnly)))} positionKey={enrollmentId ? `campus:page:${enrollmentId}:${lessonId}:${material.updatedAt}` : undefined} document={document} enabled busy={saving}>{(pageBlocks,last) => <>
    {(pageBlocks ?? blocks).map(block => {
      if (block.type === 'video') return <Video key={block.id} url={block.url!} />;
      if (block.type === 'link') return <a key={block.id} className="btn primary" href={block.url} target="_blank" rel="noreferrer">외부 학습 열기</a>;
      return <div key={block.id} className="reading-copy"><LessonText text={block.content || ''} /></div>;
    })}
    {last && !readOnly && <button className="btn primary" type="button" disabled={saving || done} onClick={() => void complete()}>{done ? '학습 완료' : saving ? '저장 중…' : '학습 완료하기'}</button>}
    {error && <p role="alert">{error}</p>}
  </>}</LessonPages>;
}

// A task with nothing to answer should not say "답변 저장됨" (staff QA 11-17, N9). Unsaved/error states always show.
function pageHasInputs(blocks: PublicLessonBlock[] | undefined, last: boolean) {
  return !blocks || last || blocks.some(b => b.question || b.quiz || (b.fields?.length ?? 0) > 0 || (b.type === 'text' && (b.content || '').includes('lessonEmbed')));
}
