// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useApi } from './hooks';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

describe('two parts of a page with the same key', () => {
  it('a part that has nothing to ask does not take the address away from the other part', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { asked.push(url); return new Response('{"n":1}', { status: 200, headers: { 'content-type': 'application/json' } }); }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Asks = () => <i>{useApi(['job', '1', 'sources'], '/jobs/1/sources').data?.n}</i>;
    const Silent = () => { const q = useApi(['job', '1', 'sources'], null); return <b>{`${q.isError} ${q.data === undefined}`}</b>; };
    const box = document.createElement('div');
    const root = createRoot(box);
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    act(() => root.render(<QueryClientProvider client={client}><Asks /><Silent /></QueryClientProvider>));
    await settle();
    await act(async () => { await client.invalidateQueries({ queryKey: ['job'] }); });
    await settle();
    expect(asked).toEqual(['/api/v1/jobs/1/sources', '/api/v1/jobs/1/sources']);
    expect(client.getQueryCache().getAll().filter((q) => q.state.status === 'error')).toEqual([]);
    expect(box.textContent).toBe('1false true');
    act(() => root.unmount());
  });
});
