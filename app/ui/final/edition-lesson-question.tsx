'use client';
import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { AdminModal } from './admin-system';
import { questionRequest } from './question-composer';
import { useUnsavedLearningChanges } from './use-unsaved-learning-changes';
import './learning-question-dialog.css';
import './floating-learning-question.css';

type Props = { enrollmentId: string; editionId: string; lessonId: string; label: string };

export function EditionLessonQuestion({ enrollmentId, editionId, lessonId, label }: Props) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef('');
  const sending = useRef(false);
  useUnsavedLearningChanges(Boolean(content));
  function close() {
    if (sending.current) return;
    if (content && !window.confirm('작성 중인 질문을 닫을까요? 입력한 내용은 지워집니다.')) return;
    setOpen(false);
    setContent('');
    setError('');
    setUncertain(false);
    requestId.current = '';
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || !content.trim()) return;
    sending.current = true;
    setBusy(true);
    setError('');
    requestId.current ||= crypto.randomUUID();
    try {
      const result = await questionRequest<{question:{id:string}}>('/api/platform/curriculum-editions', {
        requestId: requestId.current, enrollmentId, editionId, lessonId, content,
      });
      if (!result.question?.id) throw new Error('등록 결과를 다시 확인해 주세요.');
      setSaved(true);
      setContent('');
      setUncertain(false);
      requestId.current = '';
    } catch (cause) {
      const failure = cause as { message: string; status?: number };
      const retry = !failure.status || failure.status >= 500;
      setUncertain(retry);
      if (!retry) requestId.current = '';
      setError(failure.message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return <>
    <div className="floating-learning-question">
      <button type="button" className="btn primary floating-learning-question-trigger" aria-haspopup="dialog"
        onClick={() => { setSaved(false); setOpen(true); }}><MessageCircle size={17} aria-hidden="true" />질문하기</button>
    </div>
    {open && <AdminModal title="이 수업에 질문하기" className="learning-question-dialog" initialFocus="textarea" onClose={close}>
      <div className="learning-question-body">
        <p className="learning-question-context">{label}</p>
        {saved ? <div className="learning-question-success" role="status"><h3>질문을 등록했어요</h3>
          <Link href="/my/questions" className="link">내 질문·답변 보기</Link>
          <button type="button" className="btn" onClick={close}>수업 계속 보기</button></div> :
          <form onSubmit={submit} className="edition-question-form">
            <label className="field">질문 내용<textarea rows={5} required maxLength={10000} value={content}
              disabled={busy || uncertain} onChange={(event) => setContent(event.target.value)} /></label>
            <p>나와 담당 운영자만 볼 수 있는 비밀 질문입니다.</p>
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="btn primary" disabled={busy || !content.trim()}>
              {busy ? '등록 중…' : uncertain ? '등록 결과 다시 확인' : '질문 등록'}</button>
          </form>}
      </div>
    </AdminModal>}
  </>;
}
