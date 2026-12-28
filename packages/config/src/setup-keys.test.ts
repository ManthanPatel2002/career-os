/** The script that puts a keys file into .env. All keys here are invented. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../../infrastructure/scripts/setup-keys.sh');

describe('setup-keys.sh', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'careeros-keys-'));
    writeFileSync(join(dir, 'docker-compose.yml'), '');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const run = (keys: string, env?: string) => {
    writeFileSync(join(dir, 'Keys.txt'), keys);
    if (env !== undefined) writeFileSync(join(dir, '.env'), env);
    const r = spawnSync('bash', [SCRIPT, join(dir, 'Keys.txt'), '--no-start'], { env: { PATH: process.env.PATH!, CAREEROS_DIR: dir }, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr, env: (() => { try { return readFileSync(join(dir, '.env'), 'utf8'); } catch { return null; } })() };
  };

  it('takes away commas, quotes, spaces and Windows line ends, knows the long name of the GitHub token, and never shows a value', () => {
    const r = run('\ufeffDEEPSEEK_API_KEY=fixture-deep-1,\r\nOPENROUTER_API_KEY=fixture-or-2,\r\n JOOBLE_API_KEY = "fixture-jooble-3" ,\r\nexport GITHUB_PERSONAL_ACCESS_TOKEN=\'fixture_gh_4\';\r\n\r\nBRAVE_SEARCH_API_KEY=,\r\na note of mine');
    expect(r.code).toBe(0);
    expect(r.env).toBe('OPENROUTER_API_KEY=fixture-or-2\nJOOBLE_API_KEY=fixture-jooble-3\nGITHUB_TOKEN=fixture_gh_4\n');
    expect(r.out).not.toMatch(/fixture-|fixture_/);
    expect(r.out).toMatch(/left out +DEEPSEEK_API_KEY/);
    expect(r.out).toMatch(/empty +BRAVE_SEARCH_API_KEY/);
    expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600);
  });

  it('keeps what is in the file, replaces a key by its new value, and gives the same file when it runs twice', () => {
    const keys = 'GOOGLE_CLIENT_ID=12-fixture.apps.example\nJOOBLE_API_KEY=new-fixture';
    const r = run(keys, '# mine\nMONGO_PORT=27018\nJOOBLE_API_KEY=old-fixture\nGOOGLE_CLIENT_ID=\nWEB_PORT=3000');
    expect(r.env).toBe('# mine\nMONGO_PORT=27018\nWEB_PORT=3000\nGOOGLE_CLIENT_ID=12-fixture.apps.example\nJOOBLE_API_KEY=new-fixture\n');
    expect(r.out).toMatch(/replaced +JOOBLE_API_KEY/);
    expect(run(keys).env).toBe(r.env);
    expect(readdirSync(dir).sort()).toEqual(['.env', 'Keys.txt', 'docker-compose.yml']);
  });

  it('changes nothing when no key is found, and says which line has a sign that no key has', () => {
    expect(run('hello', 'A=1\n')).toMatchObject({ code: 1, env: 'A=1\n' });
    const r = run('JOOBLE_API_KEY=two words\nOPENROUTER_API_KEY=fixture-or-2');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/not taken +JOOBLE_API_KEY/);
    expect(r.env).toBe('A=1\nOPENROUTER_API_KEY=fixture-or-2\n');
  });

  it('knows every key that docker-compose.yml hands over from .env.example', () => {
    const root = resolve(__dirname, '../../..');
    const known = readFileSync(SCRIPT, 'utf8').match(/^KNOWN="(.+)"$/m)![1]!.trim().split(' ');
    const example = readFileSync(join(root, '.env.example'), 'utf8');
    const compose = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
    for (const k of known) { expect(example, k).toMatch(new RegExp(`^${k}=`, 'm')); expect(compose, k).toContain(`${k}: \${${k}:-`); }
    expect(execFileSync('bash', ['-n', SCRIPT]).toString()).toBe('');
  });
});
