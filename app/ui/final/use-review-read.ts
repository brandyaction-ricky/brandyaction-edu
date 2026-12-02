'use client';
import { useEffect, useState } from 'react';

export function useReviewRead<T>(url: string, keepDuringRefresh = false) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ url: string; key: string; data?: T; error?: string }>();
  const key = `${url}:${attempt}`;
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    void fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: abort.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '화면을 불러오지 못했습니다.');
        if (!abort.signal.aborted) setResult({ url, key, data });
      })
      .catch((error) => {
        if (!abort.signal.aborted) setResult({ url, key, error: error.message });
      });
    return () => abort.abort();
  }, [url, key]);
  // Refreshing progress must not unmount unsaved answers in another form in this lesson.
  const display =
    result?.key === key || (keepDuringRefresh && result?.url === url && result.data !== undefined);
  return { ...(display ? result : {}), retry: () => retry((n) => n + 1) };
}
