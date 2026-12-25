'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AdminConfirmDialog } from '@/features/admin-ui/components/admin-system';

type Choice = { title: string; message: string; confirmLabel: string; destructive?: boolean };

// Keep the pending action scoped to its editor. Leaving the editor is always a cancellation.
export function useCurriculumConfirm() {
  const [choice, setChoice] = useState<Choice | null>(null);
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const ask = useCallback((prompt: Choice) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      pending.current = resolve;
      setChoice(prompt);
    });
  }, []);
  function finish(accepted: boolean) {
    const resolve = pending.current;
    pending.current = null;
    setChoice(null);
    resolve?.(accepted);
  }
  useLayoutEffect(() => () => {
    pending.current?.(false);
    pending.current = null;
  }, []);
  const confirmation = choice && (
    <div className="curriculum-confirm">
      <AdminConfirmDialog {...choice} onCancel={() => finish(false)} onConfirm={() => finish(true)} />
    </div>
  );
  return { ask, confirmation };
}
