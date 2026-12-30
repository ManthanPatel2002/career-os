/**
 * The script that takes a whole CareerOS to another computer. A small stand-in plays Docker, its database and its volume, so no real
 * CareerOS is touched. All keys and records are invented. How the real move was tried: docs/MOVE_TO_ANOTHER_PC.md.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPTS = resolve(__dirname, '../../../infrastructure/scripts');
// $FAKE is the "computer" of Docker: db = the records, volume = the files, calls = what was asked.
const DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$FAKE/calls"
there() { [ -e "$FAKE/db" ]; }
case "$*" in
  "info --format"*) echo "$FAKE" ;;
  "inspect careeros-mongo-1 --format"*) echo "$PROJECT" ;;
  "inspect careeros-api-1 --format"*) echo "CAREEROS_MASTER_KEY=fixture-master-key" ;;
  "inspect careeros-mongo-1" | "volume inspect"*) there ;;
  "image inspect"*) [ -z "\${NO_IMAGE:-}" ] ;;
  "ps -q"*) echo ours ;;
  "compose ps"*) printf 'api\\nworker\\nweb\\n' ;;
  "compose config --services") printf 'mongo\\nredis\\napi\\nworker\\nweb\\nollama\\n' ;;
  "compose up --no-start"*) mkdir -p "$FAKE/volume"; there || : > "$FAKE/db" ;;
  *dbHash*) [ ! -s "$FAKE/db" ] || echo "jobs $(wc -l < "$FAKE/db" | tr -d ' ') $(cksum < "$FAKE/db")" ;;
  "exec -i careeros-api-1 node -") echo "2 of 2" ;;
  "run "*) # a small program inside the volume
    while [ "$1" != --entrypoint ]; do shift; done; program="$2"; shift 3
    words=(); for w in "$@"; do w="\${w//\\/uploads/$FAKE/volume}"; words+=("\${w//\\/s/$FAKE/volume}"); done
    "$program" "\${words[@]}" ;;
esac`;
// The programs of MongoDB. They stand in front of real ones, which would open the real database.
const DUMP = '#!/usr/bin/env bash\n[ "${BREAK:-}" != early ] || { echo "the disk is full" >&2; exit 1; }\nfor a in "$@"; do case "$a" in --archive=*) gzip -c "$FAKE/db" > "${a#*=}" ;; esac; done\n';
const RESTORE = '#!/usr/bin/env bash\n[[ " $* " != *" --dryRun "* ]] || exit 0\nfor a in "$@"; do case "$a" in --archive=*) gunzip -c "${a#*=}" > "$FAKE/db" ;; esac; done\n';
const KEYS = 'OPENROUTER_API_KEY=fixture-openrouter-1\nGOOGLE_CLIENT_SECRET=fixture-google-2\n';
const WORD = 'a long password 1';

// The password is made slow to guess on purpose, so a slow computer needs its time.
describe('move.sh', { timeout: 60_000 }, () => {
  const top = mkdtempSync(join(tmpdir(), 'careeros-move-'));
  const at = (...p: string[]) => join(top, ...p);
  const read = (...p: string[]) => readFileSync(at(...p), 'utf8');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  /** A computer: its own home folder, project folder and Docker. */
  const computer = (name: string) => { for (const d of ['home', 'docker']) mkdirSync(at(name, d), { recursive: true }); return git(top, 'clone', '-q', at('github.git'), at(name, 'project')); };
  const run = (name: string, args: string[], { password = WORD, env = {} as Record<string, string> } = {}) => {
    writeFileSync(at('password'), `${password}\n`);
    const r = spawnSync('bash', [at(name, 'project/infrastructure/scripts/move.sh'), ...args, '--password-file', at('password')], { env: { PATH: `${at('bin')}:${process.env.PATH}`, HOME: at(name, 'home'), FAKE: at(name, 'docker'), PROJECT: at(name, 'project'), ...env }, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const leftovers = (name: string) => readdirSync(at(name, 'project/storage/backups')).filter((f) => f.startsWith('.move'));
  let file = '';

  beforeAll(() => {
    mkdirSync(at('bin'));
    for (const [name, text] of Object.entries({ docker: DOCKER, mongodump: DUMP, mongorestore: RESTORE, mongosh: '#!/bin/sh\n: > "$FAKE/db"\n', id: '#!/bin/sh\necho "${USER_ID:-1000}"\n', cat: '#!/bin/sh\n[ "${BREAK:-}" != late ] || { echo "the disk is full" >&2; exit 1; }\nexec /bin/cat "$@"\n' })) { writeFileSync(at('bin', name), text); chmodSync(at('bin', name), 0o755); }
    mkdirSync(at('work/infrastructure'), { recursive: true });
    cpSync(SCRIPTS, at('work/infrastructure/scripts'), { recursive: true });
    writeFileSync(at('work/.gitignore'), '.env\nstorage\ndocker-compose.override.yml\n');
    git(at('work'), 'init', '-q'); git(at('work'), 'add', '.'); git(at('work'), 'commit', '-qm', 'one'); git(top, 'clone', '-q', '--bare', at('work'), at('github.git'));
    computer('old');
    writeFileSync(at('old/project/.env'), KEYS);
    writeFileSync(at('old/project/docker-compose.override.yml'), 'services: {}\n');
    mkdirSync(at('old/docker/volume/backups'), { recursive: true });
    writeFileSync(at('old/docker/db'), 'record 1\nrecord 2\nrecord 3\n');
    writeFileSync(at('old/docker/volume/resume.pdf'), 'an invented resume');
    writeFileSync(at('old/docker/volume/backups/one.cosbackup'), 'a backup made in the app');
    const r = run('old', ['pack', at('old/home')]);
    expect(r.code, r.out).toBe(0);
    file = at('old/home', readdirSync(at('old/home')).find((f) => f.endsWith('.enc'))!);
    expect(r.out).toContain('3 records, 2 files');
    expect(r.out).toContain('Stored sign-ins that can be opened: 2 of 2');
    expect(r.out).toContain(`git clone ${at('github.git')} ~/projects/career-os`);
  }, 60_000);
  afterAll(() => rmSync(top, { recursive: true, force: true }));

  it('takes everything along, and shows or leaves no key anywhere', () => {
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file).toString('latin1')).not.toMatch(/fixture-|record 1|invented resume/);
    expect(read('old/docker/calls').trim().split('\n').at(-1)).toBe('compose stop');
    computer('new');
    const r = run('new', ['unpack', file]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('Records: 3, all the same');
    expect(r.out).toContain('Files: 2, all the same');
    expect(r.out).toContain('not started: ollama');
    expect(r.out).not.toContain('fixture-');
    for (const f of ['project/.env', 'project/docker-compose.override.yml', 'docker/db', 'docker/volume/resume.pdf', 'docker/volume/backups/one.cosbackup']) expect(read('new', f), f).toBe(read('old', f));
    expect(read('new/home/.config/careeros/master.key')).toBe('CAREEROS_MASTER_KEY=fixture-master-key\n');
    for (const f of ['project/.env', 'home/.config/careeros/master.key']) expect(statSync(at('new', f)).mode & 0o777, f).toBe(0o600);
    expect([...leftovers('old'), ...leftovers('new')]).toEqual([]);
  });

  it('changes nothing when the password, the file, the code or the disk does not fit', () => {
    computer('other');
    const no = (args: string[], says: RegExp, more = {}) => { const r = run('other', args, more); expect(r.code, r.out).toBe(1); expect(r.out).toMatch(says); };
    no(['unpack', file], /password is not right/, { password: 'a wrong password' });
    writeFileSync(at('cut.enc'), readFileSync(file).subarray(0, 2000));
    no(['unpack', at('cut.enc')], /damaged, or it was not copied completely/);
    no(['unpack', at('password')], /not a move file/);
    no(['unpack', file], /without sudo/, { env: { USER_ID: '0' } });
    writeFileSync(at('bin/df'), '#!/bin/sh\necho head; echo "/dev/x 100 96 4194304 96% /"\n'); chmodSync(at('bin/df'), 0o755);
    no(['unpack', file], /Only 4 GB are free/, { env: { NO_IMAGE: '1' } });
    rmSync(at('bin/df'));
    // The file comes from a computer with newer code.
    writeFileSync(at('old/project/new.txt'), 'x'); git(at('old/project'), 'add', '.'); git(at('old/project'), 'commit', '-qm', 'two');
    expect(run('old', ['pack', at('old/home')]).out).toMatch(/not on GitHub.*git push/s);
    git(at('old/project'), 'push', '-q', 'origin', 'HEAD');
    mkdirSync(at('newer')); expect(run('old', ['pack', at('newer')]).code).toBe(0);
    no(['unpack', at('newer', readdirSync(at('newer'))[0]!)], /git pull/);
    expect(existsSync(at('other/project/.env')) || existsSync(at('other/docker/db')) || existsSync(at('other/home/.config'))).toBe(false);
    expect(run('old', ['pack', at('newer')], { password: 'too short' }).out).toMatch(/at least 12 signs/);
  });

  it('replaces a CareerOS only when told to, and saves what was there', () => {
    computer('used');
    writeFileSync(at('used/docker/db'), 'other record\n'); mkdirSync(at('used/docker/volume')); writeFileSync(at('used/project/.env'), 'OTHER=1\n');
    expect(run('used', ['unpack', file])).toMatchObject({ code: 1, out: expect.stringContaining('already a CareerOS on this computer') });
    expect(read('used/docker/db') + read('used/project/.env')).toBe('other record\nOTHER=1\n');
    expect(run('used', ['unpack', file, '--replace']).code).toBe(0);
    expect(read('used/docker/db') + read('used/project/.env')).toBe(read('old/docker/db') + KEYS);
    const saved = readdirSync(at('used/project/storage/backups'));
    expect(read('used/project/storage/backups', saved.find((d) => d.startsWith('before-move'))!, '.env')).toBe('OTHER=1\n');
    expect(execFileSync('gunzip', ['-c', at('used/project/storage/backups', saved.find((d) => /^\d/.test(d))!, 'mongo.archive.gz')]).toString()).toBe('other record\n');
  });

  it.each(['early', 'late'])('starts CareerOS again when packing fails %s, and leaves no half file', (when) => {
    mkdirSync(at(when));
    const r = run('old', ['pack', at(when)], { env: { BREAK: when } });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/the disk is full/);
    expect(r.out).toMatch(/runs here again/);
    expect(read('old/docker/calls').trim().split('\n').at(-1)).toBe('compose start api worker web');
    expect([...readdirSync(at(when)), ...leftovers('old')]).toEqual([]);
  });
});
