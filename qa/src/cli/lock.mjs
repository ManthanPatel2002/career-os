/** One run at a time. The lock names the program that holds it; a lock of a program that is gone does not count. */
import { closeSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

export class BusyError extends Error {}
/** One for this computer and user, not one for each folder: two copies of the project would share ports and database. */
const file = () => join(tmpdir(), `careerways-qa-${userInfo().uid}.lock`);
const startedAt = (pid) => { try { return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop().split(' ')[19]; } catch { try { process.kill(pid, 0); return 'alive'; } catch { return null; } } };

export function holder() {
  try {
    const l = JSON.parse(readFileSync(file(), 'utf8'));
    // The same number may belong to another program after a restart: its start time must fit too.
    return startedAt(l.pid) === l.started ? l : null;
  } catch { return null; }
}
export function takeLock(what) {
  // The check of a repair is a part of the run that started it.
  if (process.env.QA_PARENT_RUN && holder()?.pid === Number(process.env.QA_PARENT_RUN)) return () => {};
  for (let i = 0; i < 3; i++) {
    try {
      const fd = openSync(file(), 'wx', 0o600);
      writeSync(fd, JSON.stringify({ pid: process.pid, started: startedAt(process.pid), what, at: new Date().toISOString() }));
      closeSync(fd);
      const free = () => { if (holder()?.pid === process.pid) rmSync(file(), { force: true }); };
      process.once('exit', free);
      return free;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const h = holder();
      if (h) throw new BusyError(`Another QA run is working since ${h.at.slice(11, 16)} UTC (${h.what}, program ${h.pid}). Two at the same time would disturb each other. Wait for it, or stop it with Ctrl+C there.`);
      rmSync(file(), { force: true });
    }
  }
  throw new BusyError('The lock of the QA run could not be taken. Try again.');
}
