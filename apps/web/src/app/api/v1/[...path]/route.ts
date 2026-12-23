// Same-origin proxy to the CareerOS API. Resolved at request time (unlike next.config rewrites,
// which are fixed at build time), so one build works with any API_INTERNAL_URL.
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer', 'host', 'content-length']);

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const base = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
  const { path } = await ctx.params;
  const target = `${base}/api/v1/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const headers = new Headers();
  req.headers.forEach((v, k) => {
    if (!HOP_BY_HOP.has(k)) headers.set(k, v);
  });
  headers.set('x-forwarded-host', req.headers.get('host') ?? '');
  headers.set('x-forwarded-proto', req.nextUrl.protocol.replace(':', ''));
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let res: Response;
  try {
    res = await fetch(target, { method: req.method, headers, body: hasBody ? req.body : undefined, redirect: 'manual', cache: 'no-store', ...(hasBody ? { duplex: 'half' } : {}) } as RequestInit);
  } catch {
    return Response.json({ statusCode: 502, message: 'CareerOS does not answer. Check that it is running, then try again.' }, { status: 502 });
  }
  const out = new Headers();
  res.headers.forEach((v, k) => {
    if (!HOP_BY_HOP.has(k) && k !== 'set-cookie' && k !== 'content-encoding') out.set(k, v);
  });
  for (const c of res.headers.getSetCookie()) out.append('set-cookie', c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
