'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient, type Query, type QueryKey } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from './api';

export function useApi<T = any>(key: QueryKey, path: string | null, { keep, ...opts }: { refetchInterval?: number | ((q: Query<T, Error, T, QueryKey>) => number | false); /** Show the last answer while a new one loads, for example after another period is chosen. */ keep?: boolean } = {}) {
  // Without an address there is nothing to ask. Its own key keeps it from taking the address away from another part of the page with the same key.
  const q = useQuery<T>({ queryKey: path ? key : [...key, 'nothing to ask'], queryFn: () => api<T>(path!), enabled: !!path, ...opts, ...(keep ? { placeholderData: keepPreviousData } : {}) });
  // It loaded before and only the next look at it failed: the page stays, with what is typed in it. LoadTrouble says that it may be old.
  return q.isError && q.data !== undefined && isAway(q.error) ? ({ ...q, isError: false, error: null, status: 'success' } as unknown as typeof q) : q;
}

/** No answer at all, or a fault of the server. A clear answer such as "not found" is something else. */
export const isAway = (e: unknown) => !(e instanceof ApiError && e.status < 500);

/** The same call twice is a double click. Files cannot be compared by their text, so they always count as different. */
export function sameCall(v: unknown): string | null {
  try {
    let file = false;
    const s = JSON.stringify(v, (_, x) => { if (typeof Blob !== 'undefined' && x instanceof Blob) file = true; return x; }) ?? '';
    return file || (typeof FormData !== 'undefined' && v instanceof FormData) ? null : s;
  } catch {
    return null;
  }
}

/** Mutation helper: toast on success/error and invalidate related queries. The same action is not started again while it runs. */
export function useAction<V = any, R = any>(fn: (v: V) => Promise<R>, opts: { success?: string | ((r: R, v: V) => string); invalidate?: QueryKey[]; onSuccess?: (r: R, v: V) => void; /** Stay busy until the changed lists are read again: for switches, which would jump back otherwise. */ wait?: boolean } = {}) {
  const qc = useQueryClient();
  const running = useRef(new Set<string>());
  const m = useMutation<R, Error, V>({
    mutationFn: async (v) => { try { return await fn(v); } finally { const key = sameCall(v); if (key !== null) running.current.delete(key); } },
    onSuccess: (r, v) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r, v) : opts.success);
      // The dashboard adds up every part of CareerOS, so any change can alter it.
      for (const k of [['dashboard'], ['briefing'], ['nav'], ['safety']]) void qc.invalidateQueries({ queryKey: k });
      const lists = (opts.invalidate ?? []).map((k) => qc.invalidateQueries({ queryKey: k }));
      opts.onSuccess?.(r, v);
      return opts.wait ? Promise.all(lists) : undefined;
    },
    onError: (e) => {
      toast.error(e.message);
      // A refusal often means that something changed elsewhere, for example "already decided": show how it is now.
      if (!isAway(e)) for (const k of opts.invalidate ?? []) void qc.invalidateQueries({ queryKey: k });
    },
    // Records are connected: an application changes the company, the reports and more. Every page opened next reads its data again.
    onSettled: () => void qc.invalidateQueries({ type: 'inactive', refetchType: 'none' }),
  });
  const start = m.mutate;
  const mutate = useCallback((...a: Parameters<typeof start>) => {
    const key = sameCall(a[0]);
    if (key !== null) {
      if (running.current.has(key)) return;
      running.current.add(key);
    }
    start(...a);
  }, [start]);
  return { ...m, mutate };
}

export interface LocationSettings {
  preferences: { homeCountry: { name: string; code: string; terms: string[]; regionTerms: string[] }; areas: Array<{ label: string; terms: string[] }> };
  saved: boolean;
  labels: Record<number, string>;
  presets: Array<{ name: string; code: string; terms: string[]; regionTerms: string[] }>;
  careerFields: string[];
  fieldChoices: Array<{ key: string; label: string }>;
}

/** The user's own location tier labels (their priority areas and home country), from Career Profile → Locations. */
export function useLocationLabels(): Record<number, string> {
  const q = useApi<LocationSettings>(['location-settings'], '/jobs/location-settings');
  return q.data?.labels ?? FALLBACK_LABELS;
}
const FALLBACK_LABELS: Record<number, string> = { 0: 'Unclassified', 1: 'Priority area 1', 2: 'Priority area 2', 3: 'Priority area 3', 4: 'Remote (home country)', 5: 'Other home-country', 6: 'International remote', 7: 'Freelance', 8: 'International onsite' };
