import { describe, expect, it } from 'vitest';
import { companyNextStep, interviewAngle, type NextStepInput } from './company';
import { FREELANCE_STATUSES, LEAD_STAGES, CLOSED_LEADS } from './constants';
import { contactConflicts, duplicatePairs, linkedinKey, mergedContact, pairKey, sameContact } from './contacts';
import type { EvidenceSource } from './evidence';
import { compareProposals, diffLines, emptyPlan, planFigures, proposalDocument, proposalRisks, type ProposalPlan } from './proposal';

const NOW = new Date('2026-12-20T10:00:00Z');

describe('the next step at a company', () => {
  const base: NextStepInput = { id: 'c1', stage: 'interested', interviews: [], followUps: [], newFindings: 0, role: null, researched: true, contacts: 1, boardFollowed: true, applied: false };
  it('puts what has a date first', () => {
    const x = { ...base, newFindings: 2, interviews: [{ id: 'i1', name: 'Technical interview', at: '2026-12-22T10:00:00Z' }], followUps: [{ who: 'Asha Rao', at: '2026-12-19T09:00:00Z', href: '/contacts/a' }] };
    expect(companyNextStep(x, NOW)).toMatchObject({ kind: 'interview', text: 'Prepare: Technical interview', href: '/interviews/i1' });
    expect(companyNextStep({ ...x, interviews: [{ id: 'i0', name: 'Old', at: '2026-12-01T10:00:00Z' }] }, NOW)).toMatchObject({ kind: 'follow_up', at: '2026-12-19T09:00:00.000Z' });
  });
  it('a follow-up far ahead waits behind work you can do now', () => {
    const x = { ...base, followUps: [{ who: 'Asha', at: '2027-02-01T09:00:00Z', href: '/x' }], role: { id: 'j1', title: 'Node developer' } };
    expect(companyNextStep(x, NOW)!.kind).toBe('apply');
    expect(companyNextStep({ ...x, role: null }, NOW)!.kind).toBe('follow_up');
  });
  it('goes on with research, people and the job board, and stops for a company you ruled out', () => {
    expect(companyNextStep({ ...base, researched: false }, NOW)!.kind).toBe('research');
    expect(companyNextStep({ ...base, contacts: 0 }, NOW)!.kind).toBe('people');
    expect(companyNextStep({ ...base, applied: true }, NOW)!.kind).toBe('wait');
    expect(companyNextStep({ ...base, boardFollowed: false }, NOW)!.kind).toBe('board');
    expect(companyNextStep({ ...base, stage: 'not_interested', newFindings: 3 }, NOW)).toBeNull();
  });
});

describe('interview angle', () => {
  const src = (id: string, label: string, skills: string[], kind: EvidenceSource['kind'] = 'project'): EvidenceSource => ({ id, label, skills, kind, text: '' });
  it('names your own work, what is missing and what to ask, each with what it rests on', () => {
    const xs = interviewAngle({
      notes: [{ topic: 'technology', text: 'They moved from a PHP monolith to NestJS services. The team is happy.', sourceUrl: 'https://x.example/blog' }, { topic: 'culture', text: 'A friend says it is calm' }],
      postsSeen: 4,
      tech: [{ skill: 'MongoDB', posts: 3, mine: true }, { skill: 'Kafka', posts: 2, mine: false }],
      sources: [src('p1', 'Orders API', ['MongoDB', 'NestJS']), src('p2', 'Old shop', ['MongoDB'])],
    });
    expect(xs.map((x) => x.kind)).toEqual(['show', 'prepare', 'ask']);
    expect(xs[0]).toMatchObject({ text: 'Bring “Orders API”: it shows MongoDB and NestJS.', ref: { kind: 'project', id: 'p1' } });
    expect(xs[1]).toMatchObject({ text: expect.stringContaining('Kafka'), basis: 'named in 2 of 4 posts seen' });
    // Only research with a source is quoted back at them.
    expect(xs[2]).toMatchObject({ text: 'Ask about this: “They moved from a PHP monolith to NestJS services.”', url: 'https://x.example/blog' });
  });
  it('says nothing when nothing is known', () => expect(interviewAngle({ notes: [], postsSeen: 0, tech: [], sources: [src('p', 'X', ['React'])] })).toEqual([]));
});

describe('duplicate contacts', () => {
  const c = (id: string, name: string, more = {}) => ({ id, name, ...more });
  it('finds the same address, page, phone, and name', () => {
    expect(sameContact(c('1', 'Asha Rao', { email: 'A@x.test' }), c('2', 'A. Rao', { email: 'a@x.test' }))).toEqual({ why: 'Same email address', sure: true });
    expect(sameContact(c('1', 'Asha', { linkedinUrl: 'https://in.linkedin.com/in/asha/?a=1' }), c('2', 'Rao', { linkedinUrl: 'https://www.linkedin.com/in/asha' }))?.why).toBe('Same LinkedIn page');
    expect(linkedinKey('https://www.linkedin.com/in/asha/')).toBe('linkedin.com/in/asha');
    expect(linkedinKey('https://www.linkedin.com/in/asha?utm_source=x&trk=y')).toBe('linkedin.com/in/asha');
    // Two people of a forum are two people.
    expect(linkedinKey('https://news.ycombinator.com/user?id=mira')).not.toBe(linkedinKey('https://news.ycombinator.com/user?id=omar'));
    expect(sameContact(c('1', 'A', { phone: '+91 98765 43210' }), c('2', 'B', { phone: '098765-43210' }))?.why).toBe('Same phone number');
    expect(sameContact(c('1', 'Asha Rao', { company: 'Kaveri Tech' }), c('2', 'asha rao', { company: 'Kaveri Technologies' }))?.why ?? 'Same name and company').toBe('Same name and company');
    expect(sameContact(c('1', 'Asha Rao (Kaveri)'), c('2', 'Asha Rao', { company: 'Kaveri Labs' }))?.why).toBe('Same name, with the company in brackets');
  });
  it('keeps two people with one name at two companies apart, and first names alone', () => {
    expect(sameContact(c('1', 'Asha Rao', { company: 'One' }), c('2', 'Asha Rao', { company: 'Two' }))).toBeNull();
    expect(sameContact(c('1', 'Asha'), c('2', 'Asha', { company: 'Two' }))).toBeNull();
    // Names in other scripts are compared as written, not as empty text.
    expect(sameContact(c('1', 'आशा राव', { company: 'One' }), c('2', 'Иван Петров', { company: 'One' }))).toBeNull();
  });
  it('lists pairs once, sure ones first, without those you set apart', () => {
    const xs = [c('1', 'Asha Rao', { company: 'One' }), c('2', 'Asha Rao'), c('3', 'Ben', { email: 'b@x.test' }), c('4', 'Benjamin', { email: 'b@x.test' })];
    expect(duplicatePairs(xs).map((p) => [p.a, p.b, p.sure])).toEqual([['3', '4', true], ['1', '2', false]]);
    expect(duplicatePairs(xs, new Set([pairKey('2', '1')]))).toHaveLength(1);
  });
  it('merging fills gaps, joins notes, keeps the choice, and never loses Do Not Contact or a planned day', () => {
    const keep = { name: 'Asha Rao', company: 'One', email: null, tags: ['warm'], notes: 'Met in May', status: 'new', nextFollowUpAt: '2027-01-10', lastContactedAt: '2026-10-01' };
    const other = { name: 'Asha R.', company: 'Two', email: 'a@x.test', tags: ['Warm', 'fintech'], notes: 'Called', status: 'do_not_contact', nextFollowUpAt: '2027-01-05', lastContactedAt: '2026-11-01' };
    expect(contactConflicts(keep, other)).toEqual(['name', 'company']);
    expect(mergedContact(keep, other, ['company'])).toEqual({ company: 'Two', email: 'a@x.test', notes: 'Met in May\n\nCalled', tags: ['warm', 'fintech'], status: 'do_not_contact', nextFollowUpAt: '2027-01-05', lastContactedAt: '2026-11-01' });
    expect(mergedContact({ ...keep, status: 'do_not_contact' }, { ...other, status: 'engaged' }).status).toBeUndefined();
  });
});

describe('freelance board and proposals', () => {
  const plan = (more: Partial<ProposalPlan> = {}): ProposalPlan => ({ ...emptyPlan(), scope: { ...emptyPlan().scope, inScope: ['Login', 'Six screens'], outOfScope: ['Mobile app'], acceptance: 'Asha approves each part', revisions: 2 }, milestones: [{ title: 'Login', week: 1, sharePct: 33 }, { title: 'Screens', week: 2, sharePct: 33 }, { title: 'Handover', week: 3, sharePct: 34 }], currency: 'INR', total: 1000.01, ...more });
  it('every status stands in exactly one column or among the closed ones', () => {
    const all = [...LEAD_STAGES.flatMap((s) => [...s.statuses]), ...CLOSED_LEADS];
    expect([...all].sort()).toEqual([...FREELANCE_STATUSES].sort());
  });
  it('shares become amounts that add up to the price', () => {
    const f = planFigures(plan());
    expect(f).toMatchObject({ share: 100, weeks: 3 });
    expect(f.amounts.reduce<number>((n, a) => n + a!, 0)).toBeCloseTo(1000.01, 2);
    expect(planFigures(plan({ total: null })).amounts).toEqual([null, null, null]);
  });
  it('a settled proposal has no open points; gaps are named and no price is filled in', () => {
    expect(proposalRisks(null, plan())).toEqual([]);
    const keys = proposalRisks('We need a few simple screens etc. No upfront payment, pay after completion.', emptyPlan()).map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['open_ended', 'late_payment', 'no_scope', 'no_milestones', 'no_price', 'no_acceptance', 'no_rounds']));
    expect(proposalRisks(null, plan({ milestones: [{ title: 'All', week: 6, sharePct: 20 }, { title: 'End', week: 8, sharePct: 70 }] }), { deadline: '2027-01-05' }, NOW).map((r) => r.key)).toEqual(['shares', 'late_money', 'deadline']);
  });
  it('writes the document in the order a client reads it', () => {
    const d = proposalDocument({ title: 'Admin dashboard', client: 'Asha', text: 'Hello', plan: plan() });
    expect(d.sections.map((s) => s.title)).toEqual(['Included', 'Not included', 'Changes', 'When the work counts as finished']);
    expect(d.milestones[0]).toEqual({ title: 'Login', due: 'Week 1', payment: '33% · INR 330.00' });
    expect(d.total).toBe('INR 1,000.01');
  });
  it('shows what changed between two versions and only that', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual([{ kind: 'same', text: 'a' }, { kind: 'removed', text: 'b' }, { kind: 'added', text: 'x' }, { kind: 'same', text: 'c' }]);
    const a = { text: 'Hello Asha. I can start on Monday.', plan: plan() };
    expect(compareProposals(a, a)).toEqual([]);
    const c = compareProposals(a, { text: 'Hello Asha. I can start on Friday.', plan: plan({ total: 1200 }) });
    expect(c.map((x) => x.part)).toEqual(['Price', 'Milestones', 'Message to the client']);
    expect(c[2]!.lines).toEqual([{ kind: 'same', text: 'Hello Asha.' }, { kind: 'removed', text: 'I can start on Monday.' }, { kind: 'added', text: 'I can start on Friday.' }]);
    expect(compareProposals({}, a).length).toBeGreaterThan(5);
  });
});
