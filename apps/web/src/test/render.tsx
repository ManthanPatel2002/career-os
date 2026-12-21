import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

/** Render with a fresh React Query client (no retries, so failures show at once). */
export function renderWithQuery(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

type Route = { method?: string; path: string | RegExp; status?: number; body: unknown };

/**
 * A mocked fetch for the CareerOS API (component tests only, never evidence of a real
 * integration). Records every call; unknown routes return 404.
 */
export function mockApi(routes: Route[]) {
  const calls: { method: string; path: string; headers: Record<string, string>; body: any }[] = [];
  const fn = vi.fn(async (input: any, init: any = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init.method ?? 'GET';
    const path = url.pathname.replace(/^\/api\/v1/, '') + url.search;
    calls.push({ method, path, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined });
    const r = routes.find((x) => (x.method ?? 'GET') === method && (typeof x.path === 'string' ? x.path === path : x.path.test(path)));
    if (!r) return new Response(JSON.stringify({ message: `No mock for ${method} ${path}` }), { status: 404, headers: { 'content-type': 'application/json' } });
    return new Response(r.status === 204 ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}
