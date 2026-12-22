import { describe, expect, it } from 'vitest';
import { buildTimeline, checkAchievement, claimsIn, coveredMonths, draftAchievement, isExpired, skillEvidence, unsupportedClaims, type EvidenceSource } from './evidence';

const now = new Date('2026-12-15T00:00:00Z');

describe('time', () => {
  it('counts overlapping roles once and unknown ends as zero', () => {
    expect(coveredMonths([{ startDate: '2020-01', endDate: '2022-01' }, { startDate: '2021-01', endDate: '2023-01' }], now)).toBe(36);
    expect(coveredMonths([{ startDate: '2020-01' }], now)).toBe(0); // ended, date unknown
    expect(coveredMonths([{ startDate: '2026-01', current: true }], now)).toBe(11);
    expect(coveredMonths([{ startDate: '2023-05', endDate: '2022-01' }], now)).toBe(0);
  });
  it('timeline: newest first, undated apart, gaps only where nothing covers them', () => {
    const t = buildTimeline(
      [
        { id: 'a', type: 'experience', title: 'A', startDate: '2018-01', endDate: '2019-06' },
        { id: 'b', type: 'experience', title: 'B', startDate: '2020-06', current: true },
        { id: 'c', type: 'certification', title: 'C', startDate: '2019-09' },
        { id: 'd', type: 'project', title: 'D' },
      ],
      now,
    );
    expect(t.entries.map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(t.undated.map((e) => e.id)).toEqual(['d']);
    expect(t.gaps).toEqual([{ from: '2019-07', to: '2020-05', months: 11 }]);
    const study = buildTimeline([{ id: 'a', type: 'experience', title: 'A', startDate: '2018-01', endDate: '2019-06' }, { id: 'e', type: 'education', title: 'E', startDate: '2019-07', endDate: '2020-05' }, { id: 'b', type: 'experience', title: 'B', startDate: '2020-06', current: true }], now);
    expect(study.gaps).toEqual([]);
  });
  it('expiry is by month', () => {
    expect(isExpired('2026-11', now)).toBe(true);
    expect(isExpired('2026-12', now)).toBe(false);
    expect(isExpired(null, now)).toBe(false);
  });
});

describe('skill evidence', () => {
  const src = (o: Partial<EvidenceSource>): EvidenceSource => ({ kind: 'experience', id: '1', label: 'Role', text: '', skills: [], ...o });
  it('separates demonstrated, supported and self-reported skills', () => {
    const s = [src({ text: 'Built React.js dashboards', startDate: '2024-01', endDate: '2025-01' }), src({ kind: 'certification', id: '2', text: 'Negotiation certificate' })];
    expect(skillEvidence('React', s, now)).toMatchObject({ strength: 'demonstrated', spanMonths: 12, lastUsed: '2025-01' });
    expect(skillEvidence('Negotiation', s, now).strength).toBe('supported');
    expect(skillEvidence('Kubernetes', s, now)).toMatchObject({ strength: 'self_reported', refs: [], lastUsed: null });
  });
  it('matches whole words only', () => {
    expect(skillEvidence('Java', [src({ text: 'JavaScript apps' })], now).strength).toBe('self_reported');
    expect(skillEvidence('Go', [src({ text: 'We go live on Friday' })], now).strength).toBe('self_reported');
    expect(skillEvidence('Glassblowing', [src({ text: 'Taught glassblowing.' })], now).strength).toBe('demonstrated');
  });
});

describe('achievements', () => {
  const base = { title: 'Rebuilt the intake form', situation: 'Intake was on paper.', task: 'I owned the change.', action: 'I built a web form.', result: 'Waiting time fell by 40%.' };
  it('finds claims, not versions or years', () => {
    expect(claimsIn('Cut load time from 4 s to 1 s for 1,200 users, 35% less cost, sales doubled')).toEqual(expect.arrayContaining(['1,200 users', '35%', 'doubled']));
    expect(claimsIn('Moved to Node 22 and HL7 in 2024')).toEqual([]);
    expect(claimsIn('Load time fell from 4 s to 1 s.')).toEqual(['from 4 s to 1 s']);
    expect(claimsIn('Rating rose from 3.1 to 4.5. Budget $1.2 million.')).toEqual(['from 3.1 to 4.5', '$1.2 million']);
    expect(claimsIn('Ward lead from 2020 to 2023')).toEqual([]);
    expect(unsupportedClaims('Fell from 4 s to 1 s', 'from 4 s to 2 s')).toEqual(['from 4 s to 1 s']);
    expect(unsupportedClaims('Saved 50 hours', 'saved 5 hours')).toEqual(['50 hours']); // 5 does not support 50
    expect(unsupportedClaims('Served 1200 users', '1,200 users')).toEqual([]);
  });
  it('a number needs proof or a stated basis; a deleted proof blocks it again', () => {
    expect(checkAchievement(base, []).issues.map((i) => i.code)).toContain('number_without_evidence');
    const bare = checkAchievement({ ...base, metrics: [{ claim: '40%' }] }, []);
    expect(bare.issues.filter((i) => i.level === 'error').map((i) => i.code)).toEqual(['metric_needs_evidence']);
    const basis = checkAchievement({ ...base, metrics: [{ claim: '40%', basis: 'Clinic report' }] }, []);
    expect(basis.issues.some((i) => i.level === 'error')).toBe(false);
    expect(basis.strength).toBe('self_reported');
    const doc = { kind: 'document' as const, id: 'x', found: true };
    const proven = checkAchievement({ ...base, metrics: [{ claim: '40%', evidenceIndex: 0 }] }, [doc]);
    expect(proven).toMatchObject({ issues: [], strength: 'proven' });
    expect(checkAchievement({ ...base, metrics: [{ claim: '40%', evidenceIndex: 0 }] }, [{ ...doc, found: false }]).issues.map((i) => i.code)).toContain('evidence_missing');
  });
  it('drafts from the note only and asks for what is missing', () => {
    const note = 'Checkout was slow. I was asked to fix it. I rewrote the queries and added Redis caching. Page load fell from 4 s to 1 s.';
    const { draft, questions } = draftAchievement(note);
    expect(draft).toMatchObject({ situation: 'Checkout was slow.', task: 'I was asked to fix it.', action: 'I rewrote the queries and added Redis caching.', result: 'Page load fell from 4 s to 1 s.', skills: ['Redis'] });
    for (const part of [draft.situation, draft.task, draft.action, draft.result]) expect(note).toContain(part);
    expect(questions.some((q) => q.startsWith('Where does'))).toBe(true);
    expect(draftAchievement('I trained the new nurses.').questions).toEqual(expect.arrayContaining(['What was the situation before you started?', 'What changed because of your work? If you do not know, say who would.']));
  });

  it('matches a skill under another spelling, but not a longer word', () => {
    const project = (skills: string[], text = 'FIXTURE'): EvidenceSource => ({ kind: 'project', id: '1', label: 'FIXTURE', text, skills });
    expect(skillEvidence('React.js', [project(['React'])]).strength).toBe('demonstrated');
    expect(skillEvidence('React', [project([], 'Comments and reactions')]).strength).toBe('self_reported');
  });
});
