import { useEffect, useState } from 'react';
export const grades = {
  admin: '관리자',
  mentor: '멘토',
  paid: '수강생',
  free: '무료 회원',
  sponsor: '협찬사',
};
export type Grade = keyof typeof grades;
export type MenuBoard = { id: string; name: string; can_write: boolean; can_comment: boolean };
export type Menu = {
  grade: Grade;
  boards: MenuBoard[];
  meetings: string[];
  brands: { member: string; brand: string }[];
};
type Comment = { id: string; body: string; hidden: boolean; grade: Grade; mine: boolean };
export type Post = {
  id: string;
  board: string;
  grade: Grade;
  state: 'published' | 'pending' | 'hidden';
  revision: number;
  title: string;
  body: string;
  brand: string | null;
  meeting: string | null;
  showcase: boolean;
  mine: boolean;
  canReply: boolean;
  comments: Comment[];
  commentCount: number;
  photoCount: number;
  pinned: boolean;
  created_at: string;
};
export type Payload = Record<string, unknown>;
export function message(error: unknown) {
  return error instanceof Error ? error.message : '잠시 후 다시 시도해 주세요.';
}
export async function api<T>(suffix: string, body?: Payload | File, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/community' + suffix, {
    cache: 'no-store',
    method: body ? 'POST' : 'GET',
    signal,
    ...(body instanceof File
      ? { body }
      : body
        ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }
        : {}),
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('연결을 확인하고 다시 시도해 주세요.');
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '처리하지 못했습니다.');
  return result;
}
export function useRead<T>(suffix: string) {
  const [epoch, reload] = useState(0);
  const key = JSON.stringify([suffix, epoch]);
  const [result, set] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void api<T>(suffix, undefined, signal)
      .then((data) => {
        if (!signal.aborted) set({ key, data });
      })
      .catch((error) => {
        if (!signal.aborted) set({ key, error: message(error) });
      });
    return () => controller.abort();
  }, [suffix, key]);
  return { ...(key === result?.key ? result : {}), retry: () => reload((v) => v + 1) };
}
