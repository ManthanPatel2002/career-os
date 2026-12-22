import { describe, expect, it } from 'vitest';
import { calendarFile, exerciseFor, levelQuotes, roundsOf, scoreAnswer, skillQuestions, taskQuestions } from './index';

describe('prep pack', () => {
  it('asks about the skills of the job, in the same order every time', () => {
    const p = { jobSkills: ['React', 'Node.js', 'MongoDB'], mySkills: ['Python'], count: 6 };
    const qs = skillQuestions(p);
    expect(qs).toHaveLength(6);
    expect(qs).toEqual(skillQuestions(p));
    expect(new Set(qs.slice(0, 3).map((q) => q.topic)).size).toBe(3);
    expect(qs.some((q) => ['HR', 'Behavioral'].includes(q.topic) || q.category === 'system_design')).toBe(false);
  });
  it('works for a job that is not software', () => {
    const qs = skillQuestions({ jobSkills: ['Wound care', 'Patient communication'], mySkills: [], count: 6 });
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.every((q) => ['Wound care', 'Patient communication'].includes(q.topic))).toBe(true);
    const e = exerciseFor({ skills: ['Wound care'], text: '', responsibilities: ['Teamwork', 'Plan the care of eight patients on a night shift.'] });
    expect(e).toMatchObject({ from: 'post' });
    expect(e!.question.question).toContain('“Plan the care of eight patients on a night shift”');
  });
  it('asks about the tasks of a post that names no known skill', () => {
    const tasks = ['Plan the care of eight patients on a night shift', 'Teamwork', 'Teach new colleagues how the triage desk works.'];
    expect(taskQuestions(tasks, 6).map((q) => q.question)).toEqual(['The post says: “Teach new colleagues how the triage desk works”. Tell me about a time you did this or something close to it.']);
    expect(taskQuestions(['Teamwork'], 6)).toEqual([]);
  });
  it('says so when the post names no task, and picks the closest design task for software work', () => {
    expect(exerciseFor({ skills: ['Wound care'], text: '', responsibilities: ['Teamwork'] })).toBeNull();
    const e = exerciseFor({ skills: ['React.js'], text: 'You will build a multi-tenant SaaS platform with tenant isolation.', responsibilities: [] });
    expect(e).toMatchObject({ from: 'bank', question: { category: 'system_design' } });
    expect(`${e!.question.question} ${e!.question.keyPoints.join(' ')}`.toLowerCase()).toContain('tenant');
  });
  it('a work example is scored for its points and its reasoning, not as a story', () => {
    expect(scoreAnswer({ category: 'case', keyPoints: ['your first step'], answer: 'My first step is to ask because the numbers may be old.' }).rubric.map((r) => r.key)).toEqual(['points', 'reasoning', 'concrete', 'length']);
  });
  it('quotes how much ownership a post wants, and nothing that only sounds like it', () => {
    const t = 'We are a team of 12.\n• You will own the matching service end to end.\n• 5+ years of experience with Node.js.\nBring your own laptop. Our own office is in Pune.';
    expect(levelQuotes(t)).toEqual(['You will own the matching service end to end.']);
    expect(levelQuotes('Bring your own laptop. Free fruit.')).toEqual([]);
  });
});

describe('rounds', () => {
  const at = (d: number) => new Date(Date.UTC(2026, 5, d));
  it('counts interviews of one application and finds the last written feedback', () => {
    const r = roundsOf([
      { id: 'c', applicationId: 'a1', scheduledAt: at(20) },
      { id: 'a', applicationId: 'a1', scheduledAt: at(1), feedback: 'Go deeper on tests', rounds: 3 },
      { id: 'b', applicationId: 'a1', scheduledAt: at(10), feedback: ' ' },
      { id: 'x', applicationId: 'a1', scheduledAt: at(5), outcome: 'cancelled' },
      { id: 'z', company: 'Acme', title: 'Nurse' },
    ]);
    expect(r.get('a')).toEqual({ n: 1, of: 3, feedbackFrom: null });
    expect(r.get('c')).toEqual({ n: 3, of: 3, feedbackFrom: { id: 'a', n: 1 } });
    expect(r.get('z')).toEqual({ n: 1, of: null, feedbackFrom: null });
    expect(r.has('x')).toBe(false);
  });
  it('groups by company and role without an application, and says nothing when more rounds happened than were announced', () => {
    const r = roundsOf([{ id: '1', company: 'Acme ', title: 'Nurse', scheduledAt: at(1), rounds: 1 }, { id: '2', company: 'acme', title: 'nurse', scheduledAt: at(2) }, { id: '3', company: 'Acme', title: 'Doctor', scheduledAt: at(3) }]);
    expect(r.get('2')).toMatchObject({ n: 2, of: null });
    expect(r.get('3')).toMatchObject({ n: 1 });
  });
});

describe('calendar file', () => {
  it('writes one event that a calendar can read', () => {
    const f = calendarFile({ id: 'abc', title: 'Technical interview: Nurse, ward 5; Acme', start: new Date('2026-06-15T09:30:00Z'), minutes: 45, place: 'Main St 1\nPune', url: 'https://meet.example.com/x', updatedAt: new Date('2026-06-01T00:00:00Z') }, new Date('2026-06-02T08:00:00Z'));
    expect(f).toContain('UID:interview-abc@careeros.local\r\n');
    expect(f).toContain('DTSTART:20260615T093000Z\r\nDTEND:20260615T101500Z\r\n');
    expect(f).toContain('SUMMARY:Technical interview: Nurse\\, ward 5\\; Acme\r\n');
    expect(f).toContain('LOCATION:Main St 1\\nPune');
    expect(f.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('folds long lines at 75 bytes without breaking a letter, and a title cannot add lines of its own', () => {
    const title = `${'Ä'.repeat(80)}\r\nATTENDEE:mailto:x@example.com`;
    const f = calendarFile({ id: '1', title, start: new Date('2026-06-15T09:30:00Z'), minutes: 60 });
    expect(f.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(f.replace(/\r\n /g, '')).toContain(`SUMMARY:${'Ä'.repeat(80)}\\nATTENDEE:mailto:x@example.com\r\n`);
    expect(f).not.toMatch(/^ATTENDEE/m);
  });
});
