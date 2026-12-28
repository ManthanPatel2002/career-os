/** Trap 5: the closed internet, below fetch. Each way out is tried in a real program with the guard in front. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { GUARD } from '../src/stack/env.mjs';
import { startDoor } from '../src/stack/side.mjs';
import { endAll } from '../src/stack/processes.mjs';

let dir; let site; let port;
before(async () => { dir = mkdtempSync(join(tmpdir(), 'qa-guard-')); site = http.createServer((_q, r) => r.end('here')).listen(0, '127.0.0.1'); await new Promise((r) => site.once('listening', r)); port = /** @type {any} */ (site.address()).port; });
after(async () => { site.close(); await endAll(); rmSync(dir, { recursive: true, force: true }); });
const go = (name, code) => new Promise((ok) => {
  const log = join(dir, `${name}.jsonl`);
  execFile(process.execPath, ['--require', GUARD, '--input-type=module', '-e', `const say = (x) => process.stdout.write(String(x));\n${code}`], { env: { PATH: process.env.PATH, QA_GUARD_LOG: log, QA_PART: 'test', QA_WORLD_NAMES: 'known.example.com' }, timeout: 15_000 }, (_e, out, err) => ok({ out: out + err, log: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] }));
});
const WAYS = {
  fetch: "try { await fetch('https://example.com'); say('OPEN'); } catch (e) { say('closed'); }",
  'fetch-ip': "try { await fetch('http://93.184.216.34'); say('OPEN'); } catch (e) { say('closed'); }",
  https: "import https from 'node:https'; https.get('https://example.com', () => say('OPEN')).on('error', () => say('closed'));",
  socket: "import net from 'node:net'; net.connect(443, '93.184.216.34', () => say('OPEN')).on('error', () => say('closed'));",
  'socket-object': "import net from 'node:net'; const s = new net.Socket(); s.on('error', () => say('closed')); s.connect({ host: '10.0.0.1', port: 27018 }, () => say('OPEN'));",
  tls: "import tls from 'node:tls'; tls.connect(465, 'smtp.example.com', () => say('OPEN')).on('error', () => say('closed'));",
  lookup: "import dns from 'node:dns/promises'; try { await dns.lookup('example.com'); say('OPEN'); } catch { say('closed'); }",
  resolve: "import dns from 'node:dns/promises'; try { await dns.resolve4('example.com'); say('OPEN'); } catch { say('closed'); }",
  datagram: "import d from 'node:dgram'; try { d.createSocket('udp4').send('x', 53, '8.8.8.8', () => say('OPEN')); } catch { say('closed'); }",
};
for (const [name, code] of Object.entries(WAYS)) test(`the way out by ${name} is closed and written down`, async () => {
  const r = await go(name, code);
  assert.equal(r.out, 'closed');
  assert.ok(r.log.length >= 1);
  assert.equal(r.log[0].part, 'test');
});
test('this computer stays open, and nothing is written down', async () => {
  const r = await go('local', `say(await (await fetch('http://127.0.0.1:${port}')).text()); say(await (await fetch('http://localhost:${port}')).text());`);
  assert.equal(r.out, 'herehere');
  assert.deepEqual(r.log, []);
});
test('a name of the stand-in world is known, but a connection to it is still refused', async () => {
  const r = await go('known', "import dns from 'node:dns/promises'; say((await dns.lookup('known.example.com')).address); try { await fetch('http://known.example.com'); say(' OPEN'); } catch { say(' closed'); }");
  assert.equal(r.out, '203.0.113.10 closed');
  assert.equal(r.log[0].what, 'connection');
});
test('.env is never opened', async () => assert.equal((await go('env', "process.loadEnvFile('/etc/hostname'); say('quiet');")).out, 'quiet'));
test('Chrome gets a closed door: every outside address is refused and written down', async () => {
  const free = await new Promise((ok) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = /** @type {any} */ (s.address()).port; s.close(() => ok(p)); }); });
  const door = await startDoor({ port: free, logs: dir });
  const status = (o) => new Promise((ok) => { const r = http.request({ host: '127.0.0.1', port: free, ...o }); r.on('response', (x) => { x.resume(); ok(x.statusCode); }); r.on('connect', (x, s) => { s.destroy(); ok(x.statusCode); }); r.end(); });
  assert.equal(await status({ path: 'http://example.com/' }), 403);
  assert.equal(await status({ method: 'CONNECT', path: 'example.com:443' }), 403);
  assert.deepEqual(door.seen.map((x) => x.target), ['example.com', 'example.com:443']);
});
