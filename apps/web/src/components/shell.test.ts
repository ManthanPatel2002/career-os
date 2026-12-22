import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV, navLabel } from './shell';

describe('navigation', () => {
  const items = NAV.flatMap((g) => g.items);
  it('has at least the 27 planned items, each with a unique internal link', () => {
    expect(items.length).toBeGreaterThanOrEqual(27);
    const hrefs = items.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const h of hrefs) expect(h).toMatch(/^\/[a-z0-9/-]*$/);
  });
  it('keeps GitHub separate from Portfolio and lists the v2 pages', () => {
    const labels = items.map((i) => i.label);
    for (const l of ['GitHub', 'Portfolio', 'Application Assistant', 'Message Generator', 'Freelance Pipeline', 'MCP Manager', 'Accounts & Integrations', 'Approvals', 'Startup Opportunities', 'Target Companies', 'Contacts', 'Recruiter CRM', 'Evidence Vault', 'Skill Gap Analysis', 'Goals', 'Learning', 'Work Journal']) expect(labels).toContain(l);
  });
  it('groups pages into the ten workspaces and links only to pages that exist', () => {
    expect(NAV.map((g) => g.group)).toEqual(['Home', 'Career', 'Opportunities', 'Applications', 'Professional Presence', 'Growth', 'Business', 'AI and Integrations', 'Reports', 'Settings']);
    const root = join(__dirname, '../app/(app)');
    for (const { href } of items) expect([href, existsSync(join(root, href, 'page.tsx')) || (href.startsWith('/jobs/') && existsSync(join(root, 'jobs/[segment]/page.tsx')))]).toEqual([href, true]);
  });
  it('names location sections from the user’s settings, with no built-in places', () => {
    const labels = { 1: 'London', 4: 'Remote United Kingdom' };
    const named = items.map((i) => navLabel(i, labels));
    expect(named).toEqual(expect.arrayContaining(['London Jobs', 'Remote United Kingdom Jobs', 'GitHub']));
    expect(items.map((i) => i.label).join()).not.toMatch(/Ahmedabad|Gandhinagar|Gujarat|India/);
  });
});
