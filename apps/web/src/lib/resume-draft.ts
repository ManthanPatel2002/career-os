'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from './api';
import type { LeftOut, ResumeContent, ResumeDocument, ResumeFacts } from './constants';
import { useApi } from './hooks';

export interface ResumeRecord { _id: string; name: string; status: string; isDefault: boolean; rev: number; step?: number; jobId?: string | null; archivedAt?: string | null; content: ResumeContent; facts?: ResumeFacts; tailoring?: { at: string; job: { id: string | null; title: string; company: string | null } } | null }
export interface ResumeData { version: ResumeRecord; facts?: ResumeFacts; document: ResumeDocument; leftOut: LeftOut }
export type SaveState = 'saved' | 'waiting' | 'saving' | 'failed' | 'stale';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** What a field is when it is empty: the server does not take "nothing" for lists. */
const EMPTY: Partial<Record<keyof ResumeContent, unknown>> = { skills: [], experienceIds: [], projectIds: [], educationIds: [], certificationIds: [], extraIds: [], bulletOverrides: {}, intros: {}, details: {}, links: {}, hideContact: [], hidden: [] };
/** The fields that differ, ready for an autosave. A name is never sent empty. */
export function changedFields(old: ResumeContent, now: ResumeContent): Partial<ResumeContent> {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(old), ...Object.keys(now)]) as Set<keyof ResumeContent>) if (!same(old[k], now[k])) out[k] = now[k] ?? EMPTY[k] ?? null;
  if ('name' in out && !String(out.name ?? '').trim()) delete out.name;
  return out as Partial<ResumeContent>;
}

const WAIT = 800;
const ONE_EDIT = 1500;
const KEEP = 100;

/**
 * A resume that is being edited. Changes show at once and are saved by themselves, one after the other. Undo goes back through
 * the changes of this visit; earlier days are in the version history.
 */
export function useResumeDraft(id: string) {
  const qc = useQueryClient();
  const q = useApi<ResumeData>(['resume-version', id], `/resumes/versions/${id}/preview`);
  const [content, setContent] = useState<ResumeContent | null>(null);
  const [state, setState] = useState<SaveState>('saved');
  const [problem, setProblem] = useState('');
  const [depth, setDepth] = useState({ undo: 0, redo: 0 });
  const now = useRef<ResumeContent | null>(null);
  /** What the server has, as it was sent. */
  const sent = useRef<ResumeContent | null>(null);
  const rev = useRef(-1);
  const step = useRef<number | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef<Promise<boolean> | null>(null);
  const past = useRef<ResumeContent[]>([]);
  const future = useRef<ResumeContent[]>([]);
  const last = useRef({ tag: '', at: 0 });
  const [stamp, setStamp] = useState(0);
  /** Actions of the server without an answer yet, such as a new address for the profile. */
  const [acting, setActing] = useState(0);

  const show = useCallback((c: ResumeContent) => { now.current = c; setContent(c); }, []);
  const adopt = useCallback((r: Pick<ResumeRecord, 'rev' | 'content'>) => { rev.current = r.rev ?? 0; sent.current = r.content; show(r.content); setStamp(rev.current); setState('saved'); }, [show]);
  const reread = useCallback(() => { for (const k of [['resume-version', id], ['resume-review', id], ['resume-history', id], ['resume-versions'], ['resume-changes', id]]) void qc.invalidateQueries({ queryKey: k }); }, [id, qc]);

  const dirty = () => !!now.current && !!sent.current && Object.keys(changedFields(sent.current, now.current)).length > 0;
  // Read for the first time, or changed by something else while nothing here is waiting.
  useEffect(() => {
    const v = q.data?.version;
    if (!v) return;
    if (rev.current < 0 || ((v.rev ?? 0) > rev.current && !dirty() && !busy.current)) adopt(v);
  }, [q.data, adopt]);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (busy.current) await busy.current;
    if (!dirty()) return true;
    const mine = now.current!;
    const body = changedFields(sent.current!, mine);
    setState('saving');
    const job = (async () => {
      try {
        const r = await api<ResumeRecord>(`/resumes/${id}`, { method: 'PATCH', body: { ...body, rev: rev.current, ...(step.current ? { step: step.current } : {}) } });
        rev.current = r.rev;
        sent.current = mine;
        setProblem('');
        setStamp(r.rev);
        setState(dirty() ? 'waiting' : 'saved');
        reread();
        return true;
      } catch (e) {
        const stale = e instanceof ApiError && e.status === 409;
        setState(stale ? 'stale' : 'failed');
        setProblem((e as Error).message);
        return false;
      }
    })();
    busy.current = job;
    const ok = await job;
    busy.current = null;
    return ok ? flush() : false;
  }, [id, reread]);

  const later = useCallback(() => {
    setState((s) => (s === 'stale' ? s : 'waiting'));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), WAIT);
  }, [flush]);

  /** Changes with the same `tag` that follow each other quickly, such as typing in one field, are one step for undo. */
  const change = useCallback((patch: Partial<ResumeContent> | ((c: ResumeContent) => Partial<ResumeContent>), tag = '') => {
    const c = now.current;
    if (!c) return;
    const next = { ...c, ...(typeof patch === 'function' ? patch(c) : patch) };
    if (same(c, next)) return;
    const at = Date.now();
    if (!tag || tag !== last.current.tag || at - last.current.at > ONE_EDIT) past.current = [...past.current.slice(1 - KEEP), c];
    last.current = { tag, at };
    future.current = [];
    setDepth({ undo: past.current.length, redo: 0 });
    show(next);
    later();
  }, [later, show]);

  const back = useCallback((from: typeof past, to: typeof past) => {
    const c = from.current.at(-1);
    if (!c || !now.current) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, now.current];
    last.current = { tag: '', at: 0 };
    setDepth({ undo: past.current.length, redo: future.current.length });
    show(c);
    later();
  }, [later, show]);
  const undo = useCallback(() => back(past, future), [back]);
  const redo = useCallback(() => back(future, past), [back]);

  /** An action of the server that changes the resume. What is typed is saved first. */
  const run = useCallback(async <T,>(fn: () => Promise<T>, resumeOf: (r: T) => ResumeRecord | null = (r) => r as unknown as ResumeRecord): Promise<T | null> => {
    if (!(await flush())) return null;
    setActing((n) => n + 1);
    try {
      const r = await fn();
      const next = resumeOf(r);
      if (next?.content) {
        if (now.current && !same(now.current, next.content)) { past.current = [...past.current.slice(1 - KEEP), now.current]; future.current = []; setDepth({ undo: past.current.length, redo: 0 }); }
        adopt(next);
      }
      reread();
      void qc.invalidateQueries({ queryKey: ['items'] });
      return r;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      setActing((n) => n - 1);
    }
  }, [adopt, flush, qc, reread]);

  const goTo = useCallback((n: number) => { step.current = n; void api(`/resumes/${id}`, { method: 'PATCH', body: { step: n } }).catch(() => undefined); }, [id]);

  // Leaving saves; closing the window with something unsaved asks first.
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void flush(); };
    const ask = (e: BeforeUnloadEvent) => { if (dirty()) { void flush(); e.preventDefault(); } };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('beforeunload', ask);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('beforeunload', ask); clearTimeout(timer.current); void flush(); };
  }, [flush]);

  const reload = useCallback(async () => { const r = await q.refetch(); if (r.data) { past.current = []; future.current = []; setDepth({ undo: 0, redo: 0 }); setProblem(''); adopt(r.data.version); } }, [adopt, q]);
  return { id, query: q, data: q.data, content, facts: q.data?.facts, change, flush, run, undo, redo, canUndo: depth.undo > 0, canRedo: depth.redo > 0, state, /** What the page says. It never says "saved" while an action is on its way. */ shown: (state === 'saved' && acting > 0 ? 'saving' : state) as SaveState, problem, reload, stamp, goTo };
}
export type ResumeDraft = ReturnType<typeof useResumeDraft>;
