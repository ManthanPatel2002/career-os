/** Which program files are tested: taken out of the Docker images you already run, or a fresh build of this folder. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { LOCAL, ROOT, inLocal } from '../paths.mjs';
import { onEnd, run } from './processes.mjs';

const walk = (dir, keep, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const f = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f, keep, out); } else if (keep(e.name)) out.push(f);
  }
  return out;
};
/** One number for the program text of the server. Two versions of the app never share it. */
export function programHash(dist) {
  if (!existsSync(dist)) return null;
  const h = createHash('sha256');
  // The image holds a second copy in dist/dist, which is not used.
  for (const f of walk(dist, (n) => n.endsWith('.js'))) if (!relative(dist, f).startsWith('dist/')) h.update(relative(dist, f)).update(readFileSync(f));
  return h.digest('hex').slice(0, 12);
}
const newest = (dir, keep) => (existsSync(dir) ? walk(dir, keep).reduce((m, f) => Math.max(m, statSync(f).mtimeMs), 0) : 0);

const isTs = (n) => /\.tsx?$/.test(n) && !/\.(spec|test)\./.test(n);
/** Packages and the server are built here with tsc when their text is newer than the last build. One after another: little memory. */
export async function buildServer(/** @type {any} */ { log, force = false, room = () => {} }) {
  const parts = ['shared', 'config', 'ai', 'document-engine', 'integrations', 'mcp-client', 'mcp-servers'].map((p) => join(ROOT, 'packages', p)).concat(join(ROOT, 'apps/api'));
  const done = [];
  let before = false;
  for (const dir of parts) {
    if (!force && !before && newest(join(dir, 'src'), isTs) <= newest(join(dir, 'dist'), (n) => n.endsWith('.js'))) continue;
    room();
    before = true; // what depends on it is built again as well
    log?.(`building ${relative(ROOT, dir)}`);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const r = await run('pnpm', ['--filter', pkg.name, 'run', 'build'], { cwd: ROOT, timeout: 600_000, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=1200' } });
    if (r.code) throw new Error(`Building ${pkg.name} failed:\n${(r.out + r.err).slice(-1500)}`);
    done.push(pkg.name);
  }
  return done;
}

export const images = async (project) => {
  const r = await run('docker', ['image', 'inspect', `${project}-api`, `${project}-web`, '--format', '{{.Id}} {{.Created}}']);
  const [api, web] = r.out.trim().split('\n').map((l) => l.split(' '));
  return r.code === 0 && web ? { api: { id: api[0], created: api[1] }, web: { id: web[0], created: web[1] } } : null;
};

/** Copies /app out of an image. The image is only read; the helper container is ours and is removed again. */
async function takeOut(id, what) {
  const to = join(LOCAL, 'app', `${what}-${id.replace('sha256:', '').slice(0, 12)}`);
  if (existsSync(join(to, '.complete'))) return to;
  mkdirSync(inLocal('app'), { recursive: true });
  const half = `${to}.part-${process.pid}`;
  const name = `careerways-qa-extract-${what}-${process.pid}`;
  const c = await run('docker', ['create', '--name', name, '--label', 'careerways-qa=1', '--network', 'none', id]);
  if (c.code) throw new Error(`The image of the ${what} cannot be read: ${c.err.trim().slice(0, 300)}`);
  const undo = onEnd(() => run('docker', ['rm', '-f', name]));
  try {
    mkdirSync(half, { recursive: true });
    const r = await run('docker', ['cp', `${name}:/app/.`, half], { timeout: 600_000 });
    if (r.code) throw new Error(`Copying the ${what} out of the image failed: ${r.err.trim().slice(0, 300)}`);
    renameSync(half, to);
    (await import('node:fs')).writeFileSync(join(to, '.complete'), new Date().toISOString());
  } finally { rmSync(half, { recursive: true, force: true }); undo(); await run('docker', ['rm', '-f', name]); }
  // Older versions are not needed any more.
  for (const old of readdirSync(join(LOCAL, 'app'))) if (old.startsWith(`${what}-`) && !to.endsWith(old) && !old.startsWith(`${what}-build`)) rmSync(join(LOCAL, 'app', old), { recursive: true, force: true });
  return to;
}

function webBuild() {
  const next = join(ROOT, 'apps/web/.next');
  const idFile = join(next, 'BUILD_ID');
  if (!existsSync(join(next, 'standalone/apps/web/server.js')) || !existsSync(idFile)) return null;
  const to = join(inLocal('app'), `web-build-${readFileSync(idFile, 'utf8').trim()}`);
  if (!existsSync(join(to, '.complete'))) {
    for (const old of existsSync(join(LOCAL, 'app')) ? readdirSync(join(LOCAL, 'app')) : []) if (old.startsWith('web-build-')) rmSync(join(LOCAL, 'app', old), { recursive: true, force: true });
    cpSync(join(next, 'standalone'), to, { recursive: true, verbatimSymlinks: true });
    cpSync(join(next, 'static'), join(to, 'apps/web/.next/static'), { recursive: true });
    cpSync(idFile, join(to, '.complete'));
  }
  return to;
}

/** Decides and prepares. `auto`: the images when this computer has them, otherwise the build. */
export async function prepareSource({ settings, log }) {
  // The proof of a repair: the server of the separate copy with the website that was tested before.
  if (process.env.QA_WEBSITE) { const v = programHash(join(ROOT, 'apps/api/dist')); return { kind: 'build', api: join(ROOT, 'apps/api'), web: process.env.QA_WEBSITE, version: v, code: v, same: true, created: null, label: 'separate copy of the code' }; }
  const img = settings.source === 'build' ? null : await images(settings.yourApp.composeProject);
  if (settings.source === 'image' && !img) throw new Error(`This computer has no images named ${settings.yourApp.composeProject}-api and ${settings.yourApp.composeProject}-web. Start CareerWays once, or use a build (QA_SOURCE=build).`);
  const code = programHash(join(ROOT, 'apps/api/dist'));
  if (img) {
    log?.('taking the program files out of your Docker images');
    const api = await takeOut(img.api.id, 'server');
    const web = await takeOut(img.web.id, 'website');
    const tested = programHash(join(api, 'dist'));
    return { kind: 'image', api, web: join(web, 'apps/web/server.js'), version: tested, code, same: tested === code, created: img.api.created, label: `Docker images from ${img.api.created.slice(0, 10)}` };
  }
  const web = webBuild();
  if (!web) throw new Error('There is no finished website. Build it once with "pnpm build", or start CareerWays with Docker, then the files are taken from there.');
  const old = newest(join(ROOT, 'apps/web/src'), isTs) > statSync(join(ROOT, 'apps/web/.next/BUILD_ID')).mtimeMs;
  return { kind: 'build', api: join(ROOT, 'apps/api'), web: join(web, 'apps/web/server.js'), version: code, code, same: !old, created: null, label: old ? 'build of this folder; the website is older than its code' : 'build of this folder' };
}
