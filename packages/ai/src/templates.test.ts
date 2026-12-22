import { describe, expect, it } from 'vitest';
import { CHANNEL_LIMITS, checkMessage, type MessageFacts } from './messages';
import { asksIn, suggestReplies, type ReplyFacts } from './replies';
import { BUILT_IN_TEMPLATES, PLACEHOLDERS, bracketsIn, fillTemplate, noticeText, replyRate, templateValues } from './templates';

const facts: MessageFacts = {
  me: { name: 'Asha Rao', headline: 'Full-stack developer', years: 4.8, email: 'asha@example.com', phone: '+91 90000 00000' },
  skills: ['React', 'Node.js', 'MongoDB', 'Docker'],
  projects: [{ name: 'Stockroom' }],
  links: [{ label: 'Portfolio', url: 'https://asha.example' }],
  recipient: { name: 'Priya Shah', role: 'Recruiter', company: 'Nimbus', email: 'priya@nimbus.example', profileUrl: null },
  job: { title: 'Web developer', company: 'Nimbus', url: 'https://nimbus.example/1' },
  thread: [],
  evidence: 'React Node.js MongoDB',
  timeZone: 'Asia/Kolkata',
};

describe('message templates', () => {
  it('fills brackets from records and leaves the rest for the user', () => {
    const t = BUILT_IN_TEMPLATES.find((x) => x.key === 'cold_apply')!;
    const r = fillTemplate(t, templateValues(facts, { city: 'Pune', noticePeriodDays: 30 }));
    expect(r.subject).toBe('Application: Web developer, Asha Rao');
    expect(r.body).toContain('Hi Priya,');
    expect(r.body).toContain('work with React, Node.js and MongoDB');
    expect(r.body).toContain('Notice period: 30 days · Based in Pune');
    // No GitHub link and no source on record: nothing is made up.
    expect(r.open).toEqual(['[Source]', '[One line on what it does and the result]', '[GitHub link]']);
    expect(r.filled).toContain('Project');
  });
  it('knows other names and any case, and leaves numbers in brackets alone', () => {
    expect(fillTemplate({ subject: null, body: 'Dear [CLIENT NAME], see [1] and [role].' }, templateValues(facts)).body).toBe('Dear Priya, see [1] and Web developer.');
    expect(bracketsIn('a [1] [x y] [x y] []', null)).toEqual(['[x y]']);
  });
  it('a message with an open bracket cannot be sent, whatever the first letter', () => {
    const issue = checkMessage({ subject: 'Hello', body: 'Hi Priya, my notice period is [notice period].' }, facts, 'email').find((i) => i.code === 'placeholder');
    expect(issue).toMatchObject({ level: 'error', message: 'Fill in or remove [notice period].' });
  });
  it('every built-in template uses known names, fits its channel and claims no numbers', () => {
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.key)).size).toBe(BUILT_IN_TEMPLATES.length);
    for (const t of BUILT_IN_TEMPLATES) {
      expect(t.body.length).toBeLessThanOrEqual(CHANNEL_LIMITS[t.channel]);
      expect(t.subject === null).toBe(t.channel !== 'email');
      expect(t.body).not.toMatch(/\d+\s?%|\d+\+/);
    }
    expect(PLACEHOLDERS.map((p) => p.label)).toContain('Notice period');
  });
  it('gives a reply rate only from ten messages', () => {
    expect(replyRate(9, 9)).toBeNull();
    expect(replyRate(12, 3)).toBe(25);
    expect([noticeText(null), noticeText(0), noticeText(1), noticeText(30)]).toEqual([null, 'available now', '1 day', '30 days']);
  });
});

describe('suggested replies', () => {
  const base: ReplyFacts = { name: 'Priya Shah', myName: 'Asha Rao', text: '', freelance: false, city: 'Pune', years: 4.8, noticePeriodDays: 30, expectedPay: null, rate: null, links: [], resumeAvailable: true, knows: { pay: false, workMode: true } };
  const reply = (f: Partial<ReplyFacts>, key = 'details') => suggestReplies({ ...base, ...f }).find((r) => r.key === key)!.body;
  it('reads what was asked', () => {
    expect(asksIn('Could you share your current CTC, expected CTC and notice period?')).toEqual(['current_pay', 'expected_pay', 'notice']);
    expect(asksIn('Sounds good. Can we talk on Wednesday?')).toEqual(['call']);
    expect(asksIn('Thanks, received.')).toEqual([]);
  });
  it('answers from records and keeps unknown values in brackets', () => {
    const b = reply({ text: 'Could you share your current CTC, expected CTC and notice period?' });
    expect(b).toContain('Thanks, Priya!');
    expect(b).toContain('- Current CTC: [current CTC]');
    expect(b).toContain('- Expected CTC: [expected CTC]');
    expect(b).toContain('- Notice period: 30 days');
    expect(b).not.toContain('Resume');
    expect(reply({ text: 'What is your expected salary?', expectedPay: 'INR 1200000-1500000' })).toContain('- Expected pay: INR 1200000-1500000');
  });
  it('does not ask what the post already says, and changes the questions for a project', () => {
    expect(reply({}, 'questions')).not.toContain('remote, hybrid');
    expect(reply({}, 'questions')).toContain('pay range');
    expect(reply({ freelance: true }, 'questions')).toContain('What budget');
  });
});
