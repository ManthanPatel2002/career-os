import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../..');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.ts$/.test(e.name) && !/\.(spec|test)\.ts$/.test(e.name) ? [join(dir, e.name)] : []));

/** Pages of the web app: folders in brackets stand for an id. */
const pages = join(root, 'apps/web/src/app');
const exists = (path: string) => {
  const walk = (dirs: string[], parts: string[]): boolean => {
    if (!parts.length) return dirs.some((d) => existsSync(join(d, 'page.tsx')));
    const [part, ...rest] = parts;
    // A record has a page of its own: a folder that lists sections, such as jobs/[segment], is not one.
    const next = dirs.flatMap((d) => (part === ':id' ? readdirSync(d).filter((n) => n === '[id]') : [part!].filter((n) => existsSync(join(d, n)))).map((n) => join(d, n)));
    return next.length > 0 && walk(next, rest);
  };
  return walk([pages, join(pages, '(app)')], path.split('/').filter(Boolean));
};

describe('links from the server into the app', () => {
  it('every link in an alert, a list or an email opens a page that exists', () => {
    const found = new Map<string, string>();
    for (const f of [join(root, 'apps/api/src'), join(root, 'packages/shared/src')].flatMap(files)) {
      const text = readFileSync(f, 'utf8');
      // link: '…' or href: `…`, also as one side of a condition; and ${d.origin}/… in the daily email.
      for (const m of text.matchAll(/\b(?:link|href):[^,\n]*?(?=[,\n])|\$\{d\.origin\}(\/[^\s`'"]*)/g))
        for (const l of m[1] ? [m[1]] : [...m[0].matchAll(/['`](\/[a-z][^'`]*)['`]/g)].map((x) => x[1]!)) {
          const path = l.replace(/\$\{[^}]*\}/g, ':id').replace(/[?#].*$/, '');
          if (!path.startsWith('/api/')) found.set(path, f.slice(root.length + 1));
        }
    }
    expect(found.size).toBeGreaterThan(25);
    expect([...found].filter(([p]) => !exists(p))).toEqual([]);
  });
});
