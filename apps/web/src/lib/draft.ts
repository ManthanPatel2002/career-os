'use client';

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** The record was read again: what you typed stays, everything you did not touch follows the record. */
export function mergeDraft<T>(base: T, mine: T, next: T): T {
  if (same(mine, base)) return next;
  if (!plain(mine) || !plain(base) || !plain(next)) return mine;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(next), ...Object.keys(mine)])) {
    const v = mergeDraft(base[k], mine[k], next[k]);
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/**
 * A form filled from a stored record. Reading the record again, after another button on the page or in another tab,
 * does not wipe what is typed but not saved yet. `id` says which record it is: another one fills the form anew.
 * Call `saved` with the values that were stored, so the form takes over how the server keeps them.
 */
export function useDraft<S, T>(data: S | undefined, make: (d: S) => T, id: unknown = ''): [T | null, Dispatch<SetStateAction<T | null>>, (v: T) => void] {
  const [form, setForm] = useState<T | null>(null);
  const base = useRef<{ id: unknown; v: T } | null>(null);
  const fill = useRef(make);
  fill.current = make;
  useEffect(() => {
    if (data === undefined || data === null) return;
    const next = structuredClone(fill.current(data));
    const old = base.current;
    base.current = { id, v: next };
    setForm((mine) => (mine === null || !old || old.id !== id ? next : mergeDraft(old.v, mine, next)));
  }, [data, id]);
  const saved = useCallback((v: T) => { if (base.current) base.current = { ...base.current, v }; }, []);
  return [form, setForm, saved];
}
