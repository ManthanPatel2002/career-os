import { describe, expect, it } from 'vitest';
import { MD_END, MD_START, checkPortfolioEntry, entryFromRepo, humanizeRepoName, portfolioPrBody, readmeSentence, renderPortfolioFile, repoEvidenceText, stringifyLike } from './portfolio';

const repo = {
  name: 'fixture-hospital_app',
  fullName: 'someone/fixture-hospital_app',
  description: 'A hospital management system for appointments and billing.',
  htmlUrl: 'https://github.com/someone/fixture-hospital_app',
  homepage: 'https://fixture-hospital.example.com',
  private: false,
  languages: { TypeScript: 70, CSS: 10, JavaScript: 20 },
  topics: ['nestjs', 'healthcare'],
  readmeExcerpt: 'Fixture README. Handles 3 roles: admin, doctor and patient.',
  detectedSkills: ['NestJS', 'MongoDB', 'React.js'],
};

describe('portfolio entries', () => {
  it('builds a draft only from repository facts, with no invented outcome', () => {
    const e = entryFromRepo(repo);
    expect(e.title).toBe('Fixture Hospital App');
    expect(e.slug).toBe('fixture-hospital-app');
    expect(e.summary).toBe(repo.description);
    expect(e.highlights).toEqual(['Written mainly in TypeScript, JavaScript, CSS.', 'Uses NestJS, MongoDB, React.js.', 'Topics: nestjs, healthcare.']);
    expect(e.links.map((l) => l.url)).toEqual([repo.htmlUrl, repo.homepage]);
    expect(e.evidence).toContain('github:someone/fixture-hospital_app');
    expect(checkPortfolioEntry(e, { allowedLinks: [repo.htmlUrl, repo.homepage], evidenceText: repoEvidenceText(repo) }).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('never links a private repository and warns about it', () => {
    const e = entryFromRepo({ ...repo, private: true, homepage: null });
    expect(e.links).toEqual([]);
    expect(e.repo).toBeNull();
    const issues = checkPortfolioEntry(e, { allowedLinks: [], evidenceText: repoEvidenceText(repo), privateRepo: true });
    expect(issues.map((i) => i.code)).toContain('private_repo');
  });

  it('uses a README sentence only when there is no description, skipping commands and badges', () => {
    expect(readmeSentence('Run `npm install` then npm run dev to start it all up locally please. A dashboard that tracks invoices for small shops and freelancers.')).toBe('A dashboard that tracks invoices for small shops and freelancers.');
    expect(entryFromRepo({ ...repo, description: null, readmeExcerpt: 'A dashboard that tracks invoices for small shops and freelancers.' }).evidence).toContain('README');
    expect(humanizeRepoName('career-os')).toBe('Career Os');
  });

  it('blocks metrics, links and placeholders that the evidence does not support', () => {
    const e = { ...entryFromRepo(repo), highlights: ['Served 10,000 users.', 'Supports 3 roles.', 'See [Demo link].'], links: [{ label: 'Demo', url: 'https://other.example.com' }, { label: 'Old', url: 'http://fixture-hospital.example.com' }] };
    const codes = checkPortfolioEntry(e, { allowedLinks: [repo.htmlUrl, repo.homepage], evidenceText: repoEvidenceText(repo) }).map((i) => `${i.level}:${i.code}`);
    expect(codes).toContain('error:unsupported_number'); // 10,000 users
    expect(codes.filter((c) => c === 'error:unsupported_number')).toHaveLength(1); // "3 roles" is in the README
    expect(codes).toContain('error:unknown_link');
    expect(codes).toContain('error:insecure_link');
    expect(codes).toContain('error:placeholder');
  });

  it('blocks any unsupported number of three or more characters, whatever word follows it', () => {
    const base = entryFromRepo(repo);
    const msg = (h: string) => checkPortfolioEntry({ ...base, highlights: [h] }, { allowedLinks: [repo.htmlUrl, repo.homepage], evidenceText: repoEvidenceText(repo) }).filter((i) => i.code === 'unsupported_number').map((i) => i.message);
    expect(msg('Used by 5,000 shops.')).toEqual(['“5,000 shops” is not in the repository or your profile. Remove it or add the evidence first.']);
    expect(msg('Launched in 2021.')).toHaveLength(1);
    expect(msg('Runs on Python 3 and Next.js 14.')).toEqual([]);
    expect(msg('Supports 3 roles.')).toEqual([]);
  });
});

describe('portfolio file rendering', () => {
  const a = { slug: 'a', title: 'A project', summary: 'Summary of project A, long enough.', highlights: ['Uses X.'], techStack: ['X'], links: [{ label: 'Source code', url: 'https://github.com/someone/a' }], repo: 'someone/a' };
  const b = { ...a, slug: 'b', title: 'B project', summary: 'Summary of project B, long enough.' };

  it('json: creates a list, then updates by slug without touching other entries or fields', () => {
    const first = renderPortfolioFile('json', null, [a]);
    expect(first.added).toEqual(['a']);
    const existing = JSON.stringify([{ slug: 'manual', title: 'Hand-written' }, { slug: 'a', title: 'Old', image: '/a.png' }]);
    const r = renderPortfolioFile('json', existing, [{ ...a, title: 'A project v2' }, b]);
    const out = JSON.parse(r.content);
    expect(out.map((x: any) => x.slug)).toEqual(['manual', 'a', 'b']);
    expect(out[0]).toEqual({ slug: 'manual', title: 'Hand-written' });
    expect(out[1].title).toBe('A project v2');
    expect(out[1].image).toBe('/a.png'); // fields CareerOS does not manage are kept
    expect(r.updated).toEqual(['a']);
    expect(r.added).toEqual(['b']);
    const wrapped = JSON.parse(renderPortfolioFile('json', JSON.stringify({ title: 'My site', projects: [] }), [a]).content);
    expect(wrapped.title).toBe('My site');
    expect(wrapped.projects).toHaveLength(1);
  });

  it('json: keeps the shape of a strictly validated site file (stack list, highlights as title and description)', () => {
    const site = {
      profile: { name: 'Fixture Person' },
      projects: [{ slug: 'a', title: 'Old', category: 'Tools', startDate: '2024-01', endDate: null, summary: 'Old summary.', introduction: 'Intro.', stack: ['Go'], highlights: [{ title: 'Old', description: 'Old text.' }] }],
    };
    const upd = { ...a, title: 'A project v2', highlights: ['Search: Finds records quickly.', 'Exports: Writes CSV files.'], techStack: ['TypeScript'] };
    const r = renderPortfolioFile('json', JSON.stringify(site), [upd]);
    const out = JSON.parse(r.content);
    expect(out.profile).toEqual(site.profile);
    expect(Object.keys(out.projects[0]).sort()).toEqual(Object.keys(site.projects[0]).sort()); // no new keys such as techStack or links
    expect(out.projects[0]).toMatchObject({ title: 'A project v2', category: 'Tools', introduction: 'Intro.', stack: ['TypeScript'], highlights: [{ title: 'Search', description: 'Finds records quickly.' }, { title: 'Exports', description: 'Writes CSV files.' }] });
    expect(() => renderPortfolioFile('json', JSON.stringify(site), [{ ...upd, highlights: ['No title here'] }])).toThrow(/Title: description/);
    // Same project under the site's own slug: matched by title, the site's slug is kept.
    const byTitle = renderPortfolioFile('json', JSON.stringify(site), [{ ...upd, slug: 'old-2-0', title: 'OLD' }]);
    expect(byTitle.updated).toEqual(['a']);
    expect(JSON.parse(byTitle.content).projects).toHaveLength(1);
    expect(JSON.parse(byTitle.content).projects[0].slug).toBe('a');
    expect(() => renderPortfolioFile('json', JSON.stringify(site), [{ ...b, highlights: ['Search: Finds records.'] }])).toThrow(/category, startDate, endDate, introduction/);
  });

  it('json: keeps one-line lists of plain values when the file writes them that way, so unchanged lines stay unchanged', () => {
    const file = '{\n  "projects": [\n    {\n      "slug": "a",\n      "stack": ["Go", "SQL"],\n      "highlights": [\n        { "title": "T", "description": "D" }\n      ]\n    }\n  ]\n}\n';
    const parsed = JSON.parse(file);
    expect(stringifyLike(file, parsed)).toBe(file.trimEnd());
    expect(stringifyLike('[\n  1\n]', [1, 2])).toBe(JSON.stringify([1, 2], null, 2)); // no one-line lists in the file: plain 2-space JSON
  });

  it('json: refuses files it cannot edit safely', () => {
    expect(() => renderPortfolioFile('json', '{not json', [a])).toThrow(/not valid JSON/);
    expect(() => renderPortfolioFile('json', '{"name":"x"}', [a])).toThrow(/projects/);
  });

  it('markdown: changes only the CareerOS block and keeps the rest of the file', () => {
    const first = renderPortfolioFile('markdown', '# About me\n\nHand-written intro.\n', [a]);
    expect(first.content.startsWith('# About me\n\nHand-written intro.\n')).toBe(true);
    expect(first.content).toContain(MD_START);
    const withFooter = `${first.content}\n## Contact\nHand-written footer.\n`;
    const second = renderPortfolioFile('markdown', withFooter, [{ ...a, summary: 'Updated summary for project A here.' }, b]);
    expect(second.updated).toEqual(['a']);
    expect(second.added).toEqual(['b']);
    expect(second.content).toContain('Hand-written intro.');
    expect(second.content).toContain('## Contact\nHand-written footer.');
    expect(second.content).toContain('Updated summary for project A here.');
    expect(second.content).not.toContain('Summary of project A, long enough.');
    expect(second.content.split(MD_START)).toHaveLength(2);
    expect(second.content.indexOf('### B project')).toBeGreaterThan(second.content.indexOf('### A project'));
    expect(() => renderPortfolioFile('markdown', `x ${MD_START} y`, [a])).toThrow(/marker/);
    expect(renderPortfolioFile('markdown', null, [a]).content.startsWith('# Projects')).toBe(true);
    expect(MD_END).toBe('<!-- careeros:projects:end -->');
  });

  it('the pull request body says it was approved and that CareerOS never merges', () => {
    const r = renderPortfolioFile('json', null, [a]);
    const body = portfolioPrBody([a], r, 'data/projects.json');
    expect(body).toContain('Add **A project**');
    expect(body).toContain('never merges');
  });
});
