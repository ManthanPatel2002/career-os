import { describe, expect, it } from 'vitest';
import { MESSAGE_TYPES, MESSAGE_TYPE_KEYS, TYPES_FOR_CONTACT, checkMessage, fmtMoment, messagePurpose, messageType, messageVariantsPrompt, missingFor, sameCompany, templateVariants, variantsFor, type MessageFacts, type MessageTypeKey } from './messages';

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
  const held = { type: 'technical', title: 'Backend Engineer', company: 'Acme', at: '2026-12-10T09:30:00.000Z', interviewers: ['Priya Shah'], held: true };
  const ahead = { ...held, at: '2026-12-24T09:30:00.000Z', durationMinutes: 45, held: false };
  /** The facts each type needs to be written at all. */
  const factsFor = (k: MessageTypeKey): MessageFacts =>
    ['thank_you', 'interview_follow_up'].includes(k) ? { ...facts, interview: held } : k === 'interview_confirm' ? { ...facts, interview: ahead } : k === 'interview_reschedule' ? { ...facts, interview: ahead, extra: 'I am free on Monday after 2 pm' } : k === 'collaboration' ? { ...facts, extra: 'I would like to co-write a talk on testing data pipelines' } : facts;

  it('defines eighteen types, each with a letter, a group and a purpose', () => {
    expect(MESSAGE_TYPES.map((t) => t.letter).join('')).toBe('ABCDEFGHIJKLMNOPQR');
    expect(MESSAGE_TYPES.map((t) => t.key)).toEqual([...MESSAGE_TYPE_KEYS]);
    for (const t of MESSAGE_TYPES) expect(messagePurpose(t.key, factsFor(t.key)), t.key).toMatch(/^[A-Z].{20,}\.$/);
    for (const xs of Object.values(TYPES_FOR_CONTACT)) for (const k of xs) expect(messageType(k)).toBeTruthy();
  });

  it('every type gives every version with no issues when facts are complete', () => {
    for (const t of MESSAGE_TYPES) {
      for (const ch of t.channels) {
        const f = { ...factsFor(t.key), achievements: ['Cut nightly report time by 30%'] };
        const vs = templateVariants(t.key, f, ch);
        expect(vs.map((v) => v.variant)).toEqual(ch === 'linkedin_connection' ? ['recommended', 'formal', 'concise'] : ['recommended', 'formal', 'concise', 'detailed']);
        for (const v of vs) {
          expect(v.why.length).toBeGreaterThan(10);
          const issues = checkMessage(v, f, ch, t);
          expect(issues, `${t.key}/${ch}/${v.variant}: ${JSON.stringify(issues)}\n${v.body}`).toEqual([]);
          expect(v.body, `${t.key}/${ch}/${v.variant}`).not.toMatch(/undefined|null|\.\.|\s,|\bI'm\.|—/);
          expect(!!v.subject).toBe(ch === 'email');
        }
        const len = (x: string) => vs.find((v) => v.variant === x)!.body.length;
        if (vs.length === 4) {
          expect(len('concise'), `${t.key}/${ch}`).toBeLessThan(len('recommended'));
          expect(len('detailed'), `${t.key}/${ch}`).toBeGreaterThan(len('recommended'));
        }
      }
    }
  });

  it('detailed versions carry the evidence: skills, projects and vault results', () => {
    const f = { ...facts, achievements: ['Cut nightly report time by 30%'] };
    const d = templateVariants('job_specific', f, 'email').find((v) => v.variant === 'detailed')!;
    expect(d.body).toContain('- Project: Hospital Management System (NestJS and MongoDB)');
    expect(d.body).toContain('- Result: Cut nightly report time by 30%');
    expect(d.why).toMatch(/Evidence Vault/);
    expect(templateVariants('job_specific', facts, 'email')[3].why).not.toMatch(/Evidence Vault/);
  });

  it('puts your own words in every version, unchanged, and leaves them out of a note that is full', () => {
    const f = { ...facts, extra: 'We met at the Pune meetup' };
    for (const t of MESSAGE_TYPES.filter((x) => !x.key.startsWith('interview')))
      for (const v of templateVariants(t.key, { ...factsFor(t.key), extra: f.extra }, t.channels[0])) expect(v.body.split('We met at the Pune meetup.').length, `${t.key}/${v.variant}`).toBe(2);
    const full = templateVariants('connection_note', { ...facts, extra: 'x'.repeat(280) });
    for (const v of full) {
      expect(v.body).not.toContain('xxx');
      expect(v.body.length).toBeLessThanOrEqual(300);
    }
  });

  it('thank-you: names what happened and when, and is refused when nothing did', () => {
    const [iv] = templateVariants('thank_you', { ...facts, interview: held }, 'email');
    expect(iv.subject).toBe('Thank you: technical interview on 10 Dec');
    expect(iv.body).toContain('Thank you for taking the time to talk with me on 10 Dec about the Backend Engineer role at Acme.');
    const reply: MessageFacts = { ...facts, job: null, thread: [{ at: '2026-12-12T09:00:00.000Z', direction: 'inbound', channel: 'email', summary: 'Sent contacts' }] };
    expect(templateVariants('thank_you', reply)[0].body).toContain('Thank you for getting back to me on 12 Dec.');
    expect(missingFor('thank_you', { ...facts, thread: facts.thread, interview: null })).toMatch(/nothing on record/);
    expect(missingFor('thank_you', { ...facts, thread: [], interview: ahead })).toMatch(/nothing on record/);
  });

  it('interview messages need the right interview', () => {
    expect(missingFor('interview_follow_up', { ...facts, interview: ahead })).toMatch(/already taken place/);
    expect(missingFor('interview_confirm', { ...facts, interview: held })).toMatch(/still ahead/);
    expect(missingFor('interview_reschedule', { ...facts, interview: ahead })).toMatch(/does not guess your availability/);
    expect(missingFor('collaboration', facts)).toMatch(/Write your idea/);
  });

  it('confirming an interview asks only for what the record is missing, in the right time zone', () => {
    const f = { ...facts, timeZone: 'Asia/Kolkata', interview: { ...ahead, interviewers: [] as string[] } };
    const [v] = templateVariants('interview_confirm', f, 'email');
    expect(v.body).toContain('The technical interview for the Backend Engineer role at Acme on Thu 24 Dec, 15:00 IST (45 minutes) works for me.');
    expect(v.body).toMatch(/meeting link or the address\? Who will I be meeting\?/);
    const full = templateVariants('interview_confirm', { ...f, interview: { ...ahead, hasPlace: true } }, 'email')[0];
    expect(full.body).not.toMatch(/meeting link|Who will I/);
    expect(fmtMoment(ahead.at, 'Europe/Berlin')).toBe('Thu 24 Dec, 10:30 CET');
  });

  it('a referral is asked only of someone recorded at that company; otherwise it asks for an introduction', () => {
    expect(templateVariants('referral_request', facts)[0].body).toMatch(/I know you work there\. Would you be comfortable referring me\?/);
    const other = templateVariants('referral_request', { ...facts, recipient: { ...facts.recipient!, company: 'Globex' } })[0];
    expect(other.body).toMatch(/Do you know anyone at Acme/);
    expect(other.body).not.toMatch(/work there|referring me/);
    expect(templateVariants('referral_request', { ...facts, recipient: { ...facts.recipient!, company: null } })[0].body).not.toMatch(/work there/);
    expect(sameCompany('Acme Pvt. Ltd.', 'ACME')).toBe(true);
    expect(missingFor('referral_request', { ...facts, recipient: { ...facts.recipient!, name: null } })).toMatch(/Choose who/);
  });

  it('networking fits how you know the person', () => {
    const to = (category: string, thread = [] as MessageFacts['thread']) => templateVariants('networking', { ...facts, thread, recipient: { ...facts.recipient!, category } })[0].body;
    expect(to('mentor')).toMatch(/value your advice/);
    expect(to('colleague')).toMatch(/get back in touch/);
    expect(to('colleague')).not.toMatch(/I'm Asha/);
    expect(to('professional')).toMatch(/I'm Asha Rao.*hear about your work as Talent Partner at Acme/s);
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
    // An application you marked as sent is also a fact to follow up on.
    const applied = { ...facts, thread: [], appliedAt: '2026-12-03T00:00:00.000Z' };
    expect(missingFor('follow_up', applied)).toBeNull();
    expect(templateVariants('follow_up', applied, 'email')[0].body).toContain('I applied for the Backend Engineer role at Acme on 3 Dec.');
  });

  it('freelance proposals and replies to posts state no price', () => {
    for (const t of ['freelance_proposal', 'lead_dm'] as const) for (const v of templateVariants(t, facts)) expect(v.body).not.toMatch(/[$₹€£]\s?\d|\b\d+\s?(?:usd|inr)\b/i);
  });

  it('a public comment is short and gives no address, link or name', () => {
    for (const v of templateVariants('post_comment', facts)) {
      expect(v.body.length).toBeLessThan(400);
      expect(v.body).not.toMatch(/https?:|@/);
      expect(v.body).not.toContain(facts.me.name!);
    }
  });
});

describe('checkMessage', () => {
  const def = messageType('linkedin_recruiter')!;
  it('knows the years of experience that the profile adds up to, and no other number of years', () => {
    const codes = (body: string, years: number | null) => checkMessage({ body }, { ...facts, evidence: 'Node.js', me: { ...facts.me, years } }, 'linkedin_message', def).filter((i) => i.code === 'unsupported_number').length;
    expect(codes('I have 5 years of experience.', 5.9)).toBe(0);
    expect(codes('I have 6 years of experience.', 5.9)).toBe(1);
    expect(codes('I have 5 years of experience.', null)).toBe(1);
    expect(codes('I trained 5 people.', 5.9)).toBe(1);
  });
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
  it('flags a past date that is not on record, and stock phrases', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    const codes = (body: string) => checkMessage({ body }, facts, 'linkedin_message', def, now).map((i) => i.code);
    expect(codes('Hi Priya, we spoke on 4 Dec.')).toEqual(['unknown_date']);
    expect(codes('Hi Priya, we spoke on Dec 10.')).toEqual([]);
    expect(codes('Hi Priya, could we talk on 28 Dec?')).toEqual([]);
    expect(codes('Hi Priya, I hope this message finds you well. I am thrilled to apply.')).toEqual(['generic_phrase', 'generic_phrase']);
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
      for (const v of templateVariants(t.key, { ...none, interview: { type: 'technical', title: null, company: null, at: '2026-12-10T09:30:00.000Z', interviewers: [], held: true }, extra: 'A talk' }, t.channels[0])) {
        expect(v.why, `${t.key}/${v.variant}`).not.toMatch(/project|proof|evidence/i);
        expect(v.body, `${t.key}/${v.variant}`).not.toMatch(/project/i);
      }
  });
});

describe('model prompt', () => {
  it('states the purpose, the interview and which versions to write; the recorded conversation is marked as untrusted', () => {
    const p = messageVariantsPrompt(messageType('thank_you')!, 'email', { ...facts, interview: { type: 'hr', title: null, company: 'Acme', at: '2026-12-10T09:30:00.000Z', interviewers: ['Priya Shah'], held: true } }, 'PROFILE').map((m) => m.content).join('\n');
    expect(p).toContain('Interview on record: HR interview, Thu 10 Dec, 09:30');
    expect(p).toContain('"detailed"');
    expect(p).toContain('<UNTRUSTED_CONVERSATION>');
    expect(messageVariantsPrompt(messageType('connection_note')!, 'linkedin_connection', facts, 'P')[0].content).not.toContain('"detailed"');
    expect(variantsFor('linkedin_connection')).toHaveLength(3);
  });
});
