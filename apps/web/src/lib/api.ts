'use client';

import { setLocked, whenOpen } from './lock';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: any,
  ) {
    super(message);
  }
}

/** The server is off, starting, or out of reach. Not an answer of CareerOS itself, so say what it means. */
const AWAY = 'CareerOS does not answer. Check that it is running, then try again.';

function csrf(): string {
  if (typeof document === 'undefined') return '';
  return document.cookie.split('; ').find((c) => c.startsWith('cos_csrf='))?.slice(9) ?? '';
}

async function handle(res: Response) {
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') ?? '';
  const body = type.includes('json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    let msg = (body && typeof body === 'object' && (Array.isArray(body.message) ? body.message.join(', ') : body.message)) || (res.status >= 500 ? AWAY : `Request failed (${res.status})`);
    // Say which field failed and why, not only "Validation failed".
    const issue = body && typeof body === 'object' && Array.isArray(body.issues) ? body.issues[0] : null;
    if (issue?.message) msg = `${msg}: ${issue.path ? `${issue.path}: ` : ''}${issue.message}`;
    throw new ApiError(res.status, msg, body);
  }
  return body;
}

/** The lock answers with 423. The page behind it stays as it is. */
const lockedOut = (res: Response) => {
  if (res.status !== 423) return false;
  setLocked(true);
  return true;
};

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; form?: FormData; /** A file sent as it is, without being read into memory. */ file?: Blob } = {}): Promise<T> {
  const method = init.method ?? (init.body !== undefined || init.form || init.file ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-csrf-token'] = csrf();
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.file) headers['content-type'] = 'application/octet-stream';
  // Reading waits behind the lock and goes on by itself. A change is refused, so nothing happens that nobody sees.
  const reading = method === 'GET' && !path.startsWith('/auth/me');
  for (;;) {
    if (reading) await whenOpen();
    const res = await fetch(`/api/v1${path}`, { method, headers, credentials: 'same-origin', body: init.file ?? init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) }).catch(() => { throw new ApiError(503, AWAY, null); });
    if (lockedOut(res) && reading) continue;
    return handle(res);
  }
}

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** The name the server gave, in either form of the header: filename*=UTF-8''… or filename="…". */
export function fileNameOf(header: string | null): string | null {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header ?? '')?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      /* use the plain form */
    }
  }
  return /filename="([^"]+)"|filename=([^;\s]+)/i.exec(header ?? '')?.slice(1).find(Boolean) ?? null;
}

/** A file to show on the page, with the headers that say more about it. */
export async function fetchFile(path: string): Promise<{ blob: Blob; headers: Headers }> {
  for (;;) {
    await whenOpen();
    const res = await fetch(`/api/v1${path}`, { credentials: 'same-origin' }).catch(() => { throw new ApiError(503, AWAY, null); });
    if (lockedOut(res)) continue;
    if (!res.ok) await handle(res);
    return { blob: await res.blob(), headers: res.headers };
  }
}

/** Download a file endpoint (keeps auth cookie) and save it. */
export async function download(path: string, fallbackName: string) {
  const res = await fetch(`/api/v1${path}`, { credentials: 'same-origin' });
  lockedOut(res);
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({})))?.message ?? 'Download failed', null);
  const name = fileNameOf(res.headers.get('content-disposition')) ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
