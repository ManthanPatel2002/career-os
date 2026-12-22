'use client';

import { useQueryClient, type Query } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { ApiError } from '@/lib/api';
import { useShownErrors } from '@/lib/shown-errors';
import { Button } from './ui';

/** Signed out and locked have a screen of their own. */
const own = (e: unknown) => e instanceof ApiError && (e.status === 401 || e.status === 423);
const failed = (q: Query<any, any, any, any>) => q.state.status === 'error' && q.getObserversCount() > 0 && !own(q.state.error);

/** Says it when a part of the page did not load and the page itself does not. An empty list must not look like "there is nothing". */
export function LoadTrouble() {
  const client = useQueryClient();
  const cache = client.getQueryCache();
  const watch = useCallback((f: () => void) => cache.subscribe(() => queueMicrotask(f)), [cache]);
  // The texts as one string, so that React sees when something changed.
  const read = () => [...new Set(cache.getAll().filter(failed).map((q) => (q.state.error as Error).message))].join('\n');
  const texts = useSyncExternalStore(watch, read, () => '');
  const shown = useShownErrors();
  const left = texts.split('\n').filter((t) => t && !shown.includes(t));
  if (!left.length) return null;
  return (
    <div role="alert" className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent">
      <p className="min-w-0 flex-1 basis-64 break-words"><strong className="font-semibold">A part of this page did not load,</strong> so it can look emptier than it is. {left.slice(0, 2).join(' ')}</p>
      <Button size="sm" onClick={() => void client.refetchQueries({ predicate: failed })}>Try again</Button>
    </div>
  );
}
