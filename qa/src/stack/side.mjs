/** Two small helpers of a run: the closed door for Chrome, and the switch with which a test turns parts of the copy off and on. */
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { onEnd } from './processes.mjs';

const listen = (s, port) => new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', () => ok(s)); });

/** Chrome sends everything that is not on this computer here. Every question is refused and written down. */
export async function startDoor({ port, logs }) {
  const seen = [];
  const note = (host) => { const x = { at: new Date().toISOString(), part: 'chrome', target: String(host).slice(0, 200) }; seen.push(x); try { appendFileSync(join(logs, 'internet-guard-chrome.jsonl'), `${JSON.stringify(x)}\n`); } catch { /* the run is over */ } };
  const s = createServer((req, res) => { let h = req.headers.host; try { h = new URL(req.url).host; } catch { /* only a path */ } note(h); res.writeHead(403); res.end('closed by the QA system'); });
  s.on('connect', (req, socket) => { note(req.url); socket.on('error', () => {}); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); });
  s.on('clientError', (_e, socket) => socket.destroy());
  await listen(s, port);
  onEnd(() => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }));
  return { seen };
}

/** Only for tests of this run: a secret word is needed. */
export async function startControl({ port, actions }) {
  const token = randomBytes(24).toString('hex');
  const s = createServer(async (req, res) => {
    const say = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers['x-qa-control'] !== token || req.method !== 'POST') return say(403, { error: 'not allowed' });
    const f = actions[req.url.slice(1)];
    if (!f) return say(404, { error: 'unknown' });
    try { say(200, (await f()) ?? { ok: true }); } catch (e) { say(500, { error: e.message }); }
  });
  s.requestTimeout = 0;
  await listen(s, port);
  onEnd(() => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }));
  return { url: `http://127.0.0.1:${port}`, token };
}
