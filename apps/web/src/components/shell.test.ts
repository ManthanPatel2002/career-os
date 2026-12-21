import { describe, expect, it } from 'vitest';
import { NAV } from './shell';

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
    for (const l of ['GitHub', 'Portfolio', 'Application Assistant', 'Message Generator', 'Freelance Pipeline', 'MCP Manager', 'Accounts & Integrations', 'Approvals', 'Remote India Jobs', 'Other India Jobs', 'Startup Opportunities']) expect(labels).toContain(l);
  });
});
