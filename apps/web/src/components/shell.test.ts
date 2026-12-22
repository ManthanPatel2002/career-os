import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activeHref, MORE, NAV, navLabel } from './shell';

const items = NAV.flatMap((g) => g.items);

describe('navigation', () => {
  it('has the ten workspaces of the design, in order', () => {
    expect(NAV.map((g) => g.group)).toEqual(['Home', 'Career', 'Opportunities', 'Applications', 'Growth', 'Presence', 'Business', 'AI & integrations', 'Reports', 'Settings']);
  });
  it('lists every page once, in the menu or behind Ctrl K, and links only to pages that exist', () => {
    const hrefs = [...items, ...MORE].map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const root = join(__dirname, '../app/(app)');
    for (const h of hrefs) expect([h, existsSync(join(root, h.split('?')[0], 'page.tsx')) || (h.startsWith('/jobs/') && existsSync(join(root, 'jobs/[segment]/page.tsx')))]).toEqual([h, true]);
  });
  it('keeps every earlier page reachable', () => {
    const hrefs = [...items, ...MORE].map((i) => i.href);
    for (const h of ['/matches', '/hiring-posts', '/jobs/area-1', '/jobs/area-2', '/jobs/area-3', '/jobs/remote-home', '/jobs/other-home', '/jobs/international', '/jobs/contract', '/jobs/startup', '/jobs/freelance', '/apply', '/messages', '/email', '/recruiters', '/portfolio?settings=github', '/integrations', '/freelance', '/reports']) expect(hrefs).toContain(h);
  });
  it('names location pages from the user’s settings, with no built-in places', () => {
    const named = MORE.map((i) => navLabel(i, { 1: 'London', 4: 'Remote United Kingdom' }));
    expect(named).toEqual(expect.arrayContaining(['London jobs', 'Remote United Kingdom jobs', 'GitHub settings']));
    expect([...items, ...MORE].map((i) => i.label).join()).not.toMatch(/Ahmedabad|Gandhinagar|Gujarat|India/);
  });
  it('marks one menu item per page', () => {
    expect(activeHref('/jobs')).toBe('/jobs');
    expect(activeHref('/jobs/freelance')).toBe('/jobs/freelance');
    expect(activeHref('/jobs/area-1')).toBe('/jobs');
    expect(activeHref('/job/abc')).toBe('/jobs');
    expect(activeHref('/apply/abc')).toBe('/applications');
    expect(activeHref('/recruiters/abc')).toBe('/contacts');
    expect(activeHref('/messages')).toBe('/inbox');
    expect(activeHref('/email')).toBe('/inbox');
    expect(activeHref('/login')).toBeNull();
  });
});
