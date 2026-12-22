'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from './api';

export function useApi<T = any>(key: QueryKey, path: string | null, { keep, ...opts }: { refetchInterval?: number; /** Show the last answer while a new one loads, for example after another period is chosen. */ keep?: boolean } = {}) {
  return useQuery<T>({ queryKey: key, queryFn: () => api<T>(path!), enabled: !!path, ...opts, ...(keep ? { placeholderData: keepPreviousData } : {}) });
}

/** Mutation helper: toast on success/error and invalidate related queries. */
export function useAction<V = any, R = any>(fn: (v: V) => Promise<R>, opts: { success?: string | ((r: R) => string); invalidate?: QueryKey[]; onSuccess?: (r: R, v: V) => void; /** Stay busy until the changed lists are read again: for switches, which would jump back otherwise. */ wait?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      // The dashboard adds up every part of CareerOS, so any change can alter it.
      for (const k of [['dashboard'], ['briefing'], ['nav'], ['safety']]) void qc.invalidateQueries({ queryKey: k });
      const lists = (opts.invalidate ?? []).map((k) => qc.invalidateQueries({ queryKey: k }));
      opts.onSuccess?.(r, v);
      return opts.wait ? Promise.all(lists) : undefined;
    },
    onError: (e) => toast.error(e.message),
  });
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
