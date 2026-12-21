/**
 * Thin client for the CareerOS API, authenticated with an MCP access token (cos_pat_…).
 * The API decides what a token may do: endpoints that approve, confirm or send stay session-only.
 */
export interface ClientOptions {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export class CareerOSClient {
  private readonly base: string;
  private readonly f: typeof fetch;
  constructor(private readonly o: ClientOptions) {
    if (!/^cos_pat_[A-Za-z0-9_-]{20,}$/.test(o.token)) throw new Error('CAREEROS_TOKEN must be a CareerOS MCP access token (cos_pat_…). Create one in Settings → MCP access tokens.');
    const u = new URL(o.baseUrl);
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname)) throw new Error('CAREEROS_API_URL must be https, or http on localhost.');
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.f = o.fetch ?? fetch;
  }

  async request<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.f(`${this.base}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.o.token}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 60_000),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const msg = (data && typeof data === 'object' && (Array.isArray(data.message) ? data.message.join(', ') : data.message)) || `HTTP ${res.status}`;
      throw new ApiError(res.status, String(msg).slice(0, 500), data?.code);
    }
    return data as T;
  }
  get<T = any>(path: string) {
    return this.request<T>('GET', path);
  }
  post<T = any>(path: string, body: unknown = {}) {
    return this.request<T>('POST', path, body);
  }
  patch<T = any>(path: string, body: unknown) {
    return this.request<T>('PATCH', path, body);
  }
}

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
