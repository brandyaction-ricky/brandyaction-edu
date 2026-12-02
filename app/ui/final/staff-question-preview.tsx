'use client';

import { MessageCircle, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import './floating-learning-question.css';

export function StaffQuestionPreview({ lesson }: { lesson: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeButton.current?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  return (
    <div className="floating-learning-question">
      <section id={panelId} className="floating-learning-question-panel" role="dialog"
        aria-labelledby={panelId + '-title'} hidden={!open}
        onKeyDown={event => { if (event.key === 'Escape') close(); }}>
        <header>
          <h2 id={panelId + '-title'}>질문하기 미리보기</h2>
          <button ref={closeButton} type="button" className="icon-btn" aria-label="닫기" onClick={close}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="floating-learning-question-body">
          <div className="floating-question-context"><b>지금 보고 있는 수업</b><span>{lesson}</span></div>
          <label className="field">질문 내용<textarea rows={3} aria-describedby={panelId + '-hint'} /></label>
          <p className="meta" id={panelId + '-hint'}>검수용 미리보기입니다. 입력한 질문은 등록되지 않습니다.</p>
          <button type="button" className="btn primary" disabled>질문 등록</button>
        </div>
      </section>
      {!open && <button ref={trigger} type="button" className="btn primary floating-learning-question-trigger"
        aria-haspopup="dialog" aria-controls={panelId} aria-expanded={false} onClick={() => setOpen(true)}>
        <MessageCircle size={17} aria-hidden="true" />질문하기
      </button>}
    </div>
  );
}
