/** Every program that this run started, so that exactly those are stopped again and nothing else. */
import { execFile, spawn } from 'node:child_process';
import { closeSync, createWriteStream, fstatSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const running = new Set();
const cleanups = [];

/** Starts a program in its own group. Its words go to a file; the last lines are kept for the report. */
export function start(name, cmd, args, /** @type {any} */ { cwd, env, log, onLine } = {}) {
  if (log) mkdirSync(dirname(log), { recursive: true });
  if (log && !onLine) return direct(name, cmd, args, { cwd, env, log });
  const out = log ? createWriteStream(log, { flags: 'a' }) : null;
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  const entry = { name, p, tail: '', exited: null };
  let rest = '';
  const take = (d) => {
    const s = String(d);
    out?.write(s);
    entry.tail = (entry.tail + s).slice(-6000);
    if (!onLine) return;
    const lines = (rest + s).split('\n');
    rest = lines.pop() ?? '';
    for (const l of lines) onLine(l);
  };
  p.stdout.on('data', take);
  p.stderr.on('data', take);
  entry.done = new Promise((ok) => {
    p.once('error', (e) => { entry.tail += e.message; entry.exited = { code: 127, signal: null }; running.delete(entry); out?.end(); ok(entry.exited); });
    p.once('close', (code, signal) => { entry.exited = { code, signal }; running.delete(entry); if (rest && onLine) onLine(rest); out?.end(); ok(entry.exited); });
  });
  running.add(entry);
  return entry;
}

/** Writes into its file without this program in between, so that it can stay when this program ends (--keep). */
function direct(name, cmd, args, { cwd, env, log }) {
  const fd = openSync(log, 'a'); const from = fstatSync(fd).size;
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], detached: process.platform !== 'win32' });
  closeSync(fd);
  let failed = '';
  const entry = { name, p, exited: null, get tail() { try { return readFileSync(log).subarray(from).toString().slice(-6000) + failed; } catch { return failed; } } };
  entry.done = new Promise((ok) => {
    const end = (x) => { entry.exited ??= x; running.delete(entry); ok(entry.exited); };
    p.once('error', (e) => { failed = e.message; end({ code: 127, signal: null }); });
    p.once('exit', (code, signal) => end({ code, signal }));
  });
  running.add(entry);
  return entry;
}

const signalGroup = (e, sig) => { try { process.platform === 'win32' ? e.p.kill(sig) : process.kill(-e.p.pid, sig); } catch { /* already gone */ } };

export async function stop(entry, graceMs = 6000) {
  if (!entry || entry.exited) return;
  signalGroup(entry, 'SIGTERM');
  const quiet = await Promise.race([entry.done.then(() => true), new Promise((r) => setTimeout(() => r(false), graceMs))]);
  if (!quiet) { signalGroup(entry, 'SIGKILL'); await entry.done; }
}

/** Something to undo when the run ends, also after Ctrl+C. The last one is undone first. `copy`: a part of the private copy, which stays with --keep. */
let kept = false;
export const keepCopy = () => { kept = true; };
export const onEnd = (f, { copy = false } = {}) => { const fn = () => (copy && kept ? undefined : f()); cleanups.push(fn); return () => { const i = cleanups.indexOf(fn); if (i >= 0) cleanups.splice(i, 1); }; };
let ending = null;
export function endAll() {
  ending ??= (async () => {
    await Promise.all([...running].filter((e) => !e.keep).map((e) => stop(e)));
    for (const fn of cleanups.splice(0).reverse()) await Promise.resolve().then(fn).catch(() => {});
    ending = null;
  })();
  return ending;
}

/** Runs a short program to its end and gives back what it said. */
export const run = (cmd, args, /** @type {any} */ { timeout = 60_000, ...o } = {}) => new Promise((ok) => {
  execFile(cmd, args, { maxBuffer: 64 << 20, timeout, ...o }, (e, stdout, stderr) => ok({ code: e ? (typeof e.code === 'number' ? e.code : 127) : 0, out: String(stdout), err: String(stderr || (e?.message ?? '')) }));
});
