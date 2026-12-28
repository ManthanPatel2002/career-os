// In front of the server and the worker of the private copy: every question to the outside world goes to the stand-in
// world on this computer instead (src/world/server.mjs). The internet guard stays behind it and refuses all the rest.
const { appendFileSync } = require('node:fs');
const WORLD = process.env.QA_WORLD;
const real = globalThis.fetch;
const inside = (h) => h === '127.0.0.1' || h === 'localhost' || h === '[::1]';

if (WORLD)
  globalThis.fetch = async (input, init = {}) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(String(req?.url ?? input));
    if (inside(url.hostname)) return real(input, init);
    const headers = new Headers(init.headers ?? req?.headers);
    headers.set('x-qa-host', url.host);
    headers.delete('host');
    const body = init.body ?? (req && !['GET', 'HEAD'].includes(req.method) ? await req.arrayBuffer() : undefined);
    const res = await real(`${WORLD}${url.pathname}${url.search}`, { method: init.method ?? req?.method ?? 'GET', headers, body, redirect: init.redirect ?? req?.redirect ?? 'follow', signal: init.signal ?? req?.signal });
    // The stand-in says "this service cannot be reached" with a header, because a real one would not answer at all.
    if (res.headers.get('x-qa-unreachable')) throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) });
    return res;
  };

// Errors that nobody caught. They are findings, also when the page still looks fine.
const log = process.env.QA_ERROR_LOG;
const note = (kind) => (e) => { try { appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), part: process.env.QA_PART, kind, message: String(e?.message ?? e).slice(0, 500), stack: String(e?.stack ?? '').slice(0, 1500) })}\n`); } catch { /* the run is over */ } };
if (log) {
  process.on('uncaughtExceptionMonitor', (e, origin) => note(origin)(e));
  process.on('warning', (w) => { if (/MaxListeners|PromiseRejectionHandled/.test(w.name)) note(w.name)(w); });
}
