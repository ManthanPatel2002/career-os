import { describe, expect, it } from 'vitest';
import { buildReview, checkReviewText, dateIn, journalEntrySchema, meetingSchema, parseMeetingNotes, promotionAreas, reviewText, suggestFor, weekSummary, withoutMarks, type WorkRecord } from './index';

const rec = (id: string, type: WorkRecord['type'], date: string | null, text: string, more: Partial<WorkRecord> = {}): WorkRecord => ({ kind: 'journal', id, type, date, text, ...more });

describe('meeting notes', () => {
  it('sorts notes by their own headings and keeps every other line', () => {
    const m = parseMeetingNotes(
      `# Ward planning, 3 December 2026
Attendees: Asha Rao, Ben Ode and Chitra
We looked at the night shift.
- Two nurses are away in January.

## Decisions
- Start the new rota on Monday
- Keep one float nurse

**Action items**
- [ ] Asha: draft the rota by 2026-12-08
- [x] Me: tell the night team (due 5 Dec 2026)
- Order new forms
- Tell Ben to call the agency
- Budget: ask finance
- Ben to check the alarm

## Parking lot
Coffee machine again.`,
    );
    expect(m).toMatchObject({ title: 'Ward planning', date: '2026-12-03', participants: ['Asha Rao', 'Ben Ode', 'Chitra'], decisions: ['Start the new rota on Monday', 'Keep one float nurse'] });
    expect(m.actions).toEqual([
      { text: 'Draft the rota', owner: 'Asha', dueAt: '2026-12-08' },
      { text: 'Tell the night team', owner: null, dueAt: '2026-12-05' },
      { text: 'Order new forms', owner: null, dueAt: null },
      { text: 'Tell Ben to call the agency', owner: null, dueAt: null },
      { text: 'Budget: ask finance', owner: null, dueAt: null },
      { text: 'Check the alarm', owner: 'Ben', dueAt: null },
    ]);
    expect(m.notes).toBe('We looked at the night shift.\n- Two nurses are away in January.\n\nParking lot\nCoffee machine again.');
  });
  it('reads one-line decisions and actions without opening a section, and the user’s own name', () => {
    const m = parseMeetingNotes('Budget call\nDate: 2026-11-02\nDecision: buy the smaller licence\nThe vendor was late.\nAction: Manthan to send the order', ['Manthan']);
    expect(m).toMatchObject({ title: 'Budget call', date: '2026-11-02', notes: 'The vendor was late.', decisions: ['buy the smaller licence'], actions: [{ text: 'Send the order', owner: null, dueAt: null }] });
  });
  it('does not guess a date that can mean two days, or one that does not exist', () => {
    expect(dateIn('due 03/04/2026')).toBeNull();
    expect(dateIn('2026-02-30')).toBeNull();
    expect(dateIn('on Dec 5th, 2026')?.iso).toBe('2026-12-05');
  });
  it('plain text becomes notes with a title and invents nothing', () => {
    expect(parseMeetingNotes('Talked with the client\nThey want a demo.')).toEqual({ title: 'Talked with the client', date: null, participants: [], notes: 'They want a demo.', decisions: [], actions: [] });
  });
});

describe('week summary', () => {
  it('counts kinds, work without a result, and figures without proof', () => {
    const w = weekSummary([
      { id: 'a', kind: 'accomplishment', text: 'Shipped the export', skills: ['SQL'] },
      { id: 'b', kind: 'accomplishment', text: 'Cut the wait', result: 'From 40 minutes to 25 minutes', skills: ['SQL', 'Excel'] },
      { id: 'c', kind: 'outcome', text: 'Closed 12 tickets', result: 'Queue is empty', proof: true },
      { id: 'd', kind: 'challenge', text: 'Two people were ill' },
    ]);
    expect(w).toMatchObject({ entries: 4, byKind: { accomplishment: 2, outcome: 1, challenge: 1 }, withoutResult: ['a'], skills: ['SQL', 'Excel'] });
    expect(w.unproven.join()).toContain('40');
    expect(w.unproven.join()).not.toContain('12');
  });
});

describe('review drafts', () => {
  const records = [
    rec('a', 'accomplishment', '2026-10-05', 'Rebuilt the stock report', { result: 'It takes 2 minutes instead of 30 minutes' }),
    rec('b', 'accomplishment', '2026-10-20', 'Answered audit questions'),
    rec('c', 'decision', '2026-12-01', 'Chose the smaller supplier because delivery was faster'),
    rec('d', 'accomplishment', '2025-01-01', 'Too old'),
    rec('e', 'achievement', '2026-11-02', 'Opened the second site', { kind: 'achievement', result: 'Open on time', proof: true }),
  ];
  it('uses only records of the period, in the user’s words, each with its source', () => {
    const d = buildReview({ type: 'quarterly', from: '2026-10-01', to: '2026-12-31', records, goals: [{ id: 'g', text: 'Objective: faster reports. 1 of 2 key results reached', open: [] }], next: ['Train two colleagues'] });
    const text = reviewText(d);
    expect(text).not.toContain('Too old');
    expect(text).toContain('- Opened the second site. Open on time. [1]\n- Rebuilt the stock report. It takes 2 minutes instead of 30 minutes. [2]\n- Answered audit questions. [3]');
    expect(text).toContain('## What comes next\n\n- Train two colleagues.');
    expect(d.sources.every((s) => text.includes(`[${s.n}]`))).toBe(true);
    expect(d.missing).toEqual(['No challenges are recorded. Reviews often ask for one.', '1 entry says what you did but not what changed.', 'Be ready to show where these figures come from: 2 minutes, 30 minutes.', 'The journal has nothing for November 2026.']);
    expect(withoutMarks(text)).not.toMatch(/\[\d\]/);
  });
  it('an empty period says so and makes up nothing', () => {
    const d = buildReview({ type: 'annual', from: '2026-01-01', to: '2026-12-31', records: [] });
    expect(reviewText(d)).toBe('');
    expect(d.sources).toEqual([]);
    expect(d.missing).toContain('No accomplishments or outcomes are recorded.');
  });
  it('an edited draft is checked for figures and marks without a source', () => {
    const d = buildReview({ type: 'achievements', from: '2026-10-01', to: '2026-12-31', records });
    expect(checkReviewText(reviewText(d), d.sources)).toEqual([]);
    expect(checkReviewText('Raised sales by 45% [9]', d.sources)).toEqual(['Not in your records: 45%.', '[9] points at no source.']);
  });
  it('a promotion packet answers the expectations with chosen records only', () => {
    const d = buildReview({ type: 'promotion', from: '2026-01-01', to: '2026-12-31', records: [...records, rec('f', 'collaboration', '2026-09-01', 'Planned the move with finance and legal')], expectations: [{ text: 'Makes sound supplier decisions', refs: [{ kind: 'journal', id: 'c' }] }, { text: 'Coaches others', refs: [] }] });
    expect(d.sections.find((s) => s.key === 'next_level')!.points[0].text).toBe('Makes sound supplier decisions: Chose the smaller supplier because delivery was faster.');
    expect(d.missing).toEqual(expect.arrayContaining(['Nothing is linked to “Coaches others”.', 'Leadership: no example yet. Whom did you guide, train or lead?']));
  });
});

describe('promotion areas', () => {
  it('sorts records into areas without judging them', () => {
    const areas = promotionAreas([rec('a', 'accomplishment', '2026-01-01', 'Mentored two nurses', { result: 'Both passed' }), rec('b', 'problem', '2026-02-01', 'Fixed the alarm'), rec('m', 'decision', '2026-02-02', 'Ship on Thursday', { kind: 'meeting' })]);
    const of = (k: string) => areas.find((a) => a.key === k)!.records.map((r) => r.id);
    expect([of('impact'), of('leadership'), of('depth'), of('next_level')]).toEqual([['a'], ['a'], ['b'], []]);
  });
  it('suggests records that share a skill or two telling words, never loose matches', () => {
    const rs = [rec('a', 'accomplishment', '2026-01-01', 'Trained new colleagues on incident reports'), rec('b', 'project', '2026-01-02', 'Moved the database', { skills: ['PostgreSQL'] }), rec('c', 'project', '2026-01-03', 'Ordered chairs')];
    expect(suggestFor('Trains colleagues and handles incidents', rs).map((r) => r.id)).toEqual(['a']);
    expect(suggestFor('Deep PostgreSQL knowledge', rs).map((r) => r.id)).toEqual(['b']);
    expect(suggestFor('Speaks at conferences', rs)).toEqual([]);
  });
});

describe('input', () => {
  it('fills only safe defaults', () => {
    expect(journalEntrySchema.parse({ text: 'Did it' })).toEqual({ kind: 'accomplishment', text: 'Did it', skills: [], people: [], evidenceRefs: [], sensitive: false });
    expect(journalEntrySchema.safeParse({ text: 'x', date: '2026-1-1' }).success).toBe(false);
    expect(meetingSchema.parse({ title: 'Sync' }).actions).toEqual([]);
  });
});
