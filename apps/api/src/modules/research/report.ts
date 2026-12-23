import { planLines, type ResearchPlan } from '@careeros/shared';

/** Every number of a research, counted here from the stored records. */
export function countsOf(run: any, jobs: any[]) {
  const by = new Map(jobs.map((j) => [String(j._id), j]));
  const rows = run.results.map((r: any) => ({ r, j: by.get(String(r.jobId)) })).filter((x: any) => x.j);
  const main = rows.filter((x: any) => x.r.group !== 'other');
  const n = (f: (x: any) => boolean) => main.filter(f).length;
  const src = (s: string) => run.sources.filter((x: any) => x.state === s).length;
  const sum = (k: string) => run.sources.reduce((t: number, s: any) => t + (s[k] ?? 0), 0);
  return {
    sources: { all: run.sources.length, done: src('done'), failed: src('failed'), skipped: src('skipped') + src('open') },
    read: sum('found'), created: sum('created'), changed: sum('updated'), duplicates: sum('duplicates'), older: sum('older'), filtered: sum('filtered'),
    results: rows.length, fits: n((x) => x.r.group === 'fits'), check: n((x) => x.r.group === 'check'), other: rows.length - main.length,
    isNew: n((x) => x.r.isNew), updated: n((x) => x.r.updated), remote: n((x) => x.j.workMode === 'remote'), freelance: n((x) => ['freelance', 'contract'].includes(x.j.kind)), posts: n((x) => x.j.origin === 'post'),
    recruiters: n((x) => x.j.origin === 'post' && ['recruiter', 'hr', 'agency'].includes(x.j.authorType)),
    listings: n((x) => x.j.origin !== 'post'), withContact: n((x) => !!(x.j.contactEmail || x.j.contactPhone)), warn: n((x) => ['suspicious', 'high'].includes(x.j.riskLevel)), unscored: n((x) => x.r.score == null), mine: n((x) => x.r.source === 'list'), undated: n((x) => !x.j.postedAt),
  };
}
export type ResearchCounts = ReturnType<typeof countsOf>;

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The report by rules. It names what was not covered, so nobody takes it for the whole market. */
export function reportOf(run: any, jobs: any[], c: ResearchCounts) {
  const by = new Map(jobs.map((j) => [String(j._id), j]));
  const top = (f: (x: any) => boolean, max = 5) => run.results.filter((r: any) => r.group !== 'other' && by.has(String(r.jobId)) && f({ r, j: by.get(String(r.jobId)) })).slice(0, max).map((r: any) => String(r.jobId));
  const failed = run.sources.filter((x: any) => x.state === 'failed');
  const skipped = run.sources.filter((x: any) => x.state === 'skipped' || x.state === 'open');
  const lines = [
    `${s(c.sources.done, 'source')} of ${c.sources.all} answered. ${s(c.read, 'listing')} were read.`,
    c.fits || c.check ? `${s(c.fits, 'opening fits', 'openings fit')} your question. ${c.check ? `${s(c.check, 'more does', 'more do')} not say enough and ${c.check === 1 ? 'needs' : 'need'} your look.` : ''}`.trim() : 'Nothing fits your question. The openings that came near are listed under "Others", with the reason.',
    ...(c.mine ? [`${s(c.mine, 'of them was', 'of them were')} in your list before, from another search.`] : []),
    `${s(c.isNew, 'is', 'are')} new for this question${c.updated ? `, ${c.updated} changed` : ''}.`,
  ];
  const limits = [
    ...(run.full ? [`A research keeps ${run.results.length.toLocaleString('en-US')} openings. More were found: they are in Job research. A narrower question shows them here.`] : []),
    ...failed.map((x: any) => `${x.label} did not answer: ${x.error ?? 'no reason given'}`),
    ...skipped.map((x: any) => `${x.label} was not asked: ${x.note ?? 'the research stopped before'}.`.replace(/\.\.$/, '.')),
    'LinkedIn, Naukri, Indeed and similar sites do not allow automatic reading. Use the links, the browser button or email alerts for them.',
    'Other sites were not searched. This is not every opening on the internet.',
    ...(c.undated ? [`${s(c.undated, 'opening gives', 'openings give')} no date.`] : []),
  ];
  const next: string[] = [];
  if (c.check) next.push('Look at the ones to check. One missing detail often decides.');
  if (failed.length) next.push('Ask the failed sources again.');
  if (!c.fits) next.push(tooNarrow(run.plan));
  return { made: 'rules', at: new Date(), lines, limits, next: next.filter(Boolean), best: top(({ r }) => r.group === 'fits' && r.score != null, 10), remote: top(({ j }) => j.workMode === 'remote'), freelance: top(({ j }) => ['freelance', 'contract'].includes(j.kind)), posts: top(({ j }) => j.origin === 'post'), toCheck: top(({ r }) => r.group === 'check') };
}
const tooNarrow = (p: ResearchPlan) => `Ask for less at once. This question had ${planLines(p).length} conditions.`;
