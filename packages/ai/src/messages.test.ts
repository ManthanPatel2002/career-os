import { describe, expect, it } from 'vitest';
import { MESSAGE_TYPES, checkMessage, messageType, missingFor, templateVariants, type MessageFacts } from './messages';

// Pure template/check tests. No model is called.
const facts: MessageFacts = {
  me: { name: 'Asha Rao', headline: 'full stack AI engineer', years: 4, email: 'asha@example.com' },
  skills: ['NestJS', 'LangGraph', 'MongoDB'],
  projects: [{ name: 'Hospital Management System', url: null, tech: ['NestJS', 'MongoDB'] }],
  links: [{ label: 'GitHub', url: 'https://github.com/asha' }, { label: 'LinkedIn', url: 'https://www.linkedin.com/in/asha' }],
  recipient: { name: 'Priya Shah', role: 'Talent Partner', company: 'Acme', email: 'priya@acme.example', profileUrl: 'https://www.linkedin.com/in/priya' },
  job: { title: 'Backend Engineer', company: 'Acme', url: 'https://acme.example/jobs/1' },
  thread: [{ at: '2026-12-10T09:00:00.000Z', direction: 'outbound', channel: 'email', summary: 'Backend Engineer: intro' }],
  evidence: 'Asha Rao full stack AI engineer 4 years NestJS LangGraph MongoDB Hospital Management System reduced latency by 30%',
  resumeAvailable: true,
};

describe('message generator templates', () => {
  it('defines types A–H', () => {
    expect(MESSAGE_TYPES.map((t) => t.letter).join('')).toBe('ABCDEFGH');
  });

  it('every type gives three variants with no issues when facts are complete', () => {
    for (const t of MESSAGE_TYPES) {
      for (const ch of t.channels) {
        const vs = templateVariants(t.key, facts, ch);
        expect(vs.map((v) => v.variant)).toEqual(['recommended', 'formal', 'concise']);
        for (const v of vs) {
          expect(v.why.length).toBeGreaterThan(10);
          const issues = checkMessage(v, facts, ch, t);
          expect(issues, `${t.key}/${ch}/${v.variant}: ${JSON.stringify(issues)}\n${v.body}`).toEqual([]);
        }
      }
    }
  });

  it('connection notes fit 300 characters, concise fits 200', () => {
    const long = { ...facts, me: { ...facts.me, headline: 'full stack AI engineer building retrieval-augmented generation systems and multi-agent workflows for healthcare and fintech' } };
    const [rec, , con] = templateVariants('connection_note', long);
    expect(rec.body.length).toBeLessThanOrEqual(300);
    expect(con.body.length).toBeLessThanOrEqual(200);
  });

  it('uses no name when the recipient name is unknown', () => {
    const anon = { ...facts, recipient: { ...facts.recipient!, name: null } };
    for (const v of templateVariants('linkedin_recruiter', anon)) expect(v.body).not.toMatch(/Priya/);
    expect(templateVariants('linkedin_recruiter', anon)[0].body.startsWith('Hello,')).toBe(true);
  });

  it('recruiter email has a subject, only verified links and mentions the attachment', () => {
    const [v] = templateVariants('recruiter_email', facts);
    expect(v.subject).toContain('Backend Engineer');
    expect(v.body).toContain('https://github.com/asha');
    expect(v.body).toContain('resume is attached');
    const noResume = templateVariants('recruiter_email', { ...facts, resumeAvailable: false })[0];
    expect(noResume.body).not.toContain('attached');
  });

  it('follow-up needs a recorded thread and cites its date', () => {
    expect(missingFor('follow_up', { ...facts, thread: [] })).toMatch(/no recorded conversation/);
    expect(templateVariants('follow_up', facts, 'email')[0].body).toContain('10 Dec');
    expect(missingFor('job_specific', { ...facts, job: null })).toMatch(/Choose a job/);
  });

  it('freelance proposals state no price', () => {
    for (const v of templateVariants('freelance_proposal', facts)) expect(v.body).not.toMatch(/[$₹€£]\s?\d|\b\d+\s?(?:usd|inr)\b/i);
  });
});

describe('checkMessage', () => {
  const def = messageType('linkedin_recruiter')!;
  it('flags invented links, emails, numbers, placeholders and wrong names', () => {
    const issues = checkMessage({ body: 'Hi Rahul, I grew revenue by 45% and 2M users. See https://evil.example/x or mail me at a@b.co. [Company]' }, facts, 'linkedin_message', def);
    const codes = issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['wrong_name', 'unsupported_number', 'unknown_link', 'unknown_email', 'placeholder']));
    expect(issues.filter((i) => i.code === 'unsupported_number').length).toBe(1); // 45%; "2M users" has no digit match in profile either
  });
  it('accepts numbers that are in the profile', () => {
    expect(checkMessage({ body: 'Hi Priya, I reduced latency by 30%.' }, facts, 'linkedin_message', def)).toEqual([]);
    expect(checkMessage({ body: 'Hi Priya, I shipped 40 projects in 4 years.' }, facts, 'linkedin_message', def).map((i) => i.message).join(' ')).toMatch(/40 projects/);
  });
  it('enforces the channel limit and email subject', () => {
    expect(checkMessage({ body: 'x'.repeat(301) }, facts, 'linkedin_connection').map((i) => i.code)).toContain('too_long');
    expect(checkMessage({ subject: '', body: 'Hello,' }, facts, 'email').map((i) => i.code)).toContain('missing_subject');
  });
});

describe('reasons stay honest', () => {
  it('no variant mentions a project when none is verified', () => {
    const none = { ...facts, projects: [] };
    for (const t of MESSAGE_TYPES)
      for (const v of templateVariants(t.key, none, t.channels[0])) {
        expect(v.why, `${t.key}/${v.variant}`).not.toMatch(/project|proof|evidence/i);
        expect(v.body, `${t.key}/${v.variant}`).not.toMatch(/project/i);
      }
  });
});
