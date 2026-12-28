/** What this computer has: system, programs, memory, ports, browser. Only looks, changes nothing. */
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, freemem, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { LOCAL, ROOT } from '../paths.mjs';
import { run } from './processes.mjs';

export function memory() {
  try {
    const t = readFileSync('/proc/meminfo', 'utf8');
    const v = (k) => Math.round(Number(t.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] ?? 0) / 1024);
    return { totalMb: v('MemTotal'), freeMb: v('MemAvailable'), swapFreeMb: v('SwapFree') };
  } catch { return { totalMb: Math.round(totalmem() / 2 ** 20), freeMb: Math.round(freemem() / 2 ** 20), swapFreeMb: 0 }; }
}

export const portFree = (port) => new Promise((ok) => {
  const s = createServer();
  s.once('error', () => ok(false));
  s.listen(port, '127.0.0.1', () => s.close(() => ok(true)));
});

/** Your own Chrome first, because that is what you use. Then the browser that came with Playwright. */
export async function findBrowser(want = 'auto') {
  const chrome = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(existsSync);
  const { chromium } = await import('@playwright/test');
  const own = [chromium.executablePath(), '/opt/pw-browsers/chromium', '/usr/bin/chromium', '/snap/bin/chromium'].find((p) => p && existsSync(p));
  const works = async (path, kind) => {
    if (!path) return null;
    const v = await run(path, ['--version'], { timeout: 15_000 });
    return v.code === 0 && /\d+\./.test(v.out) ? { path, kind: /for Testing/.test(v.out) ? 'Chrome for Testing' : kind, version: v.out.trim() } : null;
  };
  if (want === 'chrome') return works(chrome, 'Google Chrome');
  if (want === 'chromium') return works(own, 'Chromium');
  if (want !== 'auto') return works(want, 'the browser you named');
  return (await works(chrome, 'Google Chrome')) ?? (await works(own, 'Chromium'));
}

export async function lookAtComputer({ settings }) {
  const [docker, compose, pnpm, browser, git, claude, commit, dirty] = await Promise.all([
    run('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 15_000 }), run('docker', ['compose', 'version', '--short'], { timeout: 15_000 }), run('pnpm', ['--version'], { timeout: 15_000, cwd: ROOT }),
    findBrowser(settings.browser), run('git', ['--version']), run('claude', ['--version'], { timeout: 15_000 }), run('git', ['rev-parse', 'HEAD'], { cwd: ROOT }), run('git', ['status', '--porcelain'], { cwd: ROOT }),
  ]);
  const say = (r) => (r.code === 0 && r.out.trim() ? r.out.trim().split('\n')[0] : null);
  const disk = (() => { try { const s = statfsSync(existsSync(LOCAL) ? LOCAL : ROOT); return Math.round((s.bavail * s.bsize) / 2 ** 20); } catch { return null; } })();
  const m = memory();
  return {
    system: `${platform()} ${release()}`, cpus: availableParallelism(), node: process.versions.node, pnpm: say(pnpm), docker: say(docker), compose: say(compose), git: say(git), claude: say(claude), browser,
    memory: m, diskFreeMb: disk, installed: existsSync(join(ROOT, 'apps/api/node_modules')) && existsSync(join(ROOT, 'apps/web/node_modules')),
    commit: say(commit), changed: (dirty.out.trim() ? dirty.out.trim().split('\n').length : 0),
  };
}
