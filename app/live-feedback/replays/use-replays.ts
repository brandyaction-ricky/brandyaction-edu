'use client';

import { useEffect, useState } from 'react';
import type { ManagedReplay, Replay, ReplaySummary } from '@/lib/feedback-replays';

type Lists = { latest: ReplaySummary; list: Replay; manage: ManagedReplay };
export const replayApi = '/api/live-feedback/replays';

export function useReplays<K extends keyof Lists>(mode: K, viewer: string | null) {
  const [result, setResult] = useState<{ viewer: string; items?: Lists[K][]; error?: string }>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!viewer) return;
    let controller: AbortController | undefined;
    async function refresh() {
      if (!viewer) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const res = await fetch(replayApi + '?mode=' + mode, { cache: 'no-store', signal });
        const data = await res.json();
        if (signal.aborted) return;
        if (!res.ok || !Array.isArray(data.items)) {
          setResult({ viewer, error: data.error || '녹화본을 불러오지 못했습니다.' });
          return;
        }
        setResult({ viewer, items: data.items });
      } catch {
        if (!signal.aborted) setResult({ viewer, error: '연결을 확인한 뒤 다시 시도해 주세요.' });
      }
    }
    const visible = () => { if (!document.hidden) void refresh(); };
    void refresh();
    window.addEventListener('pageshow', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller?.abort();
      window.removeEventListener('pageshow', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [mode, viewer, version]);
  return { ...(result?.viewer === viewer ? result : {}), reload: () => setVersion(v => v + 1) };
}
