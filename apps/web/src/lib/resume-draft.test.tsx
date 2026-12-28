import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResumeContent } from './constants';
import { changedFields, useResumeDraft } from './resume-draft';

const start = { name: 'One', skills: ['A'], summary: 'Old', experienceIds: [], projectIds: [], educationIds: [], certificationIds: [] } as unknown as ResumeContent;

describe('autosave of a resume', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends only what differs, empties lists as lists and never sends an empty name', () => {
    expect(changedFields(start, { ...start, summary: 'New' })).toEqual({ summary: 'New' });
    expect(changedFields({ ...start, extraIds: ['x'] }, { ...start, extraIds: undefined })).toEqual({ extraIds: [] });
    expect(changedFields(start, { ...start, name: '  ', summary: null })).toEqual({ summary: null });
  });

  it('saves one change after the other with the number of the last state, and undo is saved like any change', async () => {
    let rev = 1;
    let stored: any = start;
    const patches: any[] = [];
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, o: RequestInit = {}) => {
      if (o.method === 'PATCH') {
        const { rev: seen, step, ...b } = JSON.parse(String(o.body));
        if (seen !== rev) return answer({ message: 'Changed elsewhere', code: 'STALE' }, 409);
        patches.push(b); stored = { ...stored, ...b }; rev += 1;
        return answer({ _id: 'r', rev, content: stored });
      }
      return answer({ version: { _id: 'r', rev, content: stored }, document: {}, leftOut: { entries: [], skills: [] } });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useResumeDraft('r'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.content?.summary).toBe('Old'));
    // Typing in one field is one step back, another field is another one.
    act(() => { result.current.change({ summary: 'N' }, 'summary'); result.current.change({ summary: 'New' }, 'summary'); result.current.change({ skills: ['A', 'B'] }); });
    await act(async () => { expect(await result.current.flush()).toBe(true); });
    act(() => result.current.undo());
    expect(result.current.content?.skills).toEqual(['A']);
    act(() => result.current.undo());
    expect(result.current.content?.summary).toBe('Old');
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redo());
    await act(async () => { await result.current.flush(); });
    expect(patches).toEqual([{ summary: 'New', skills: ['A', 'B'] }, { skills: ['A'] }]);
    expect(result.current.state).toBe('saved');
    // Another window saved in between: nothing is overwritten.
    rev = 40;
    act(() => result.current.change({ summary: 'Mine' }));
    await act(async () => { expect(await result.current.flush()).toBe(false); });
    expect(result.current.state).toBe('stale');
    expect(stored.summary).toBe('New');
    expect(result.current.content?.summary).toBe('Mine');
  });

  it('does not say "saved" while an action of the server has no answer yet, also when it fails', async () => {
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async () => answer({ version: { _id: 'r', rev: 1, content: start }, document: {}, leftOut: { entries: [], skills: [] } })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useResumeDraft('r'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.content?.summary).toBe('Old'));
    const wait: Array<{ ok: (v: any) => void; no: (e: Error) => void }> = [];
    const action = () => result.current.run(() => new Promise<any>((ok, no) => { wait.push({ ok, no }); }));
    await act(async () => { void action(); void action(); });
    expect(result.current.shown).toBe('saving');
    await act(async () => { wait[0]!.ok({ rev: 2, content: start }); });
    expect(result.current.shown).toBe('saving');
    await act(async () => { wait[1]!.no(new Error('No')); });
    expect(result.current.shown).toBe('saved');
  });
});
