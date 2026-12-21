import { describe, expect, it } from 'vitest';
import { answerFromProfile, applyEmailFrom, assistedFillAllowed, atsRefFor, buildFillBookmarklet, checkJobOpen, classifyQuestion, parseGreenhouseQuestions } from './apply';
import { chooseApplyMethod } from './capabilities';

// FIXTURE data, shaped like Greenhouse's documented Job Board API response (?questions=true).
const GH = {
  id: 1,
  title: 'FIXTURE Engineer',
  questions: [
    { required: true, label: 'First Name', fields: [{ name: 'first_name', type: 'input_text', values: [] }] },
    { required: true, label: 'Last Name', fields: [{ name: 'last_name', type: 'input_text', values: [] }] },
    { required: true, label: 'Email', fields: [{ name: 'email', type: 'input_text', values: [] }] },
    { required: true, label: 'Resume/CV', fields: [{ name: 'resume', type: 'input_file', values: [] }] },
    { required: false, label: 'LinkedIn Profile', fields: [{ name: 'question_111', type: 'input_text', values: [] }] },
    { required: true, label: 'Are you legally authorized to work in the country?', fields: [{ name: 'question_222', type: 'multi_value_single_select', values: [{ label: 'Yes', value: 1 }, { label: 'No', value: 0 }] }] },
    { required: true, label: 'Why do you want to work here?', fields: [{ name: 'question_333', type: 'textarea', values: [] }] },
  ],
  compliance: [{ type: 'eeoc', questions: [{ required: false, label: 'Gender', fields: [{ name: 'gender', type: 'multi_value_single_select', values: [{ label: 'Decline', value: 3 }] }] }] }],
};

describe('application assistant helpers', () => {
  it('finds ATS refs from source ids and URLs', () => {
    expect(atsRefFor({ source: 'greenhouse', externalId: 'gitlab:123' })).toEqual({ ats: 'greenhouse', board: 'gitlab', id: '123' });
    expect(atsRefFor({ source: 'remotive', url: 'https://job-boards.greenhouse.io/acme/jobs/987' })).toEqual({ ats: 'greenhouse', board: 'acme', id: '987' });
    expect(atsRefFor({ source: 'x', url: 'https://jobs.lever.co/palantir/abc-def' })).toEqual({ ats: 'lever', board: 'palantir', id: 'abc-def' });
    expect(atsRefFor({ source: 'x', url: 'https://www.linkedin.com/jobs/view/1' })).toBeNull();
  });

  it('parses Greenhouse questions; demographic and work-authorization questions are sensitive', () => {
    const qs = parseGreenhouseQuestions(GH);
    const by = Object.fromEntries(qs.map((q) => [q.name, q]));
    expect(by.first_name.kind).toBe('first_name');
    expect(by.resume.type).toBe('file');
    expect(by.question_111.kind).toBe('linkedin');
    expect(by.question_222.kind).toBe('sensitive');
    expect(by.question_222.options).toHaveLength(2);
    expect(by.gender.kind).toBe('sensitive');
    expect(by.question_333.kind).toBe('other');
  });

  it('answers only from profile facts and never answers sensitive questions', () => {
    const qs = parseGreenhouseQuestions(GH);
    const p = { fullName: 'Asha FIXTURE Rao', email: 'asha@example.com', links: { linkedin: 'https://linkedin.com/in/fixture' } };
    const a = Object.fromEntries(qs.map((q) => [q.name, answerFromProfile(q, p)]));
    expect(a.first_name.value).toBe('Asha');
    expect(a.last_name.value).toBe('FIXTURE Rao');
    expect(a.question_111.value).toBe('https://linkedin.com/in/fixture');
    expect(a.question_222).toMatchObject({ value: '', needsUser: expect.stringMatching(/never answers/) });
    expect(a.gender.value).toBe('');
    expect(a.question_333.needsUser).toBeTruthy();
    expect(a.resume.needsUser).toMatch(/Attach the file yourself/);
    expect(classifyQuestion('question_9', 'Do you require visa sponsorship?')).toBe('sensitive');
    expect(classifyQuestion('question_10', 'It is important to us to create an accessible and inclusive interview process. Do you need any accommodations?')).toBe('sensitive');
  });

  it('chooses methods honestly: company form → C, email + Gmail → A, LinkedIn → D', () => {
    expect(chooseApplyMethod('https://boards.greenhouse.io/acme/jobs/1', { email: 'jobs@acme.test', gmailConnected: true }).letter).toBe('C');
    expect(chooseApplyMethod('https://acme.test/careers/1', { email: 'jobs@acme.test', gmailConnected: true })).toMatchObject({ letter: 'A', method: 'official_api' });
    expect(chooseApplyMethod('https://acme.test/careers/1', { email: 'jobs@acme.test', gmailConnected: false }).letter).toBe('D');
    expect(chooseApplyMethod('https://www.linkedin.com/jobs/view/1', { email: 'x@y.test', gmailConnected: true }).letter).toBe('D');
    expect(assistedFillAllowed('https://www.naukri.com/job/1')).toBe(false);
    expect(assistedFillAllowed('https://jobs.lever.co/a/b')).toBe(true);
  });

  it('only uses an apply email the posting shows', () => {
    expect(applyEmailFrom({ contact: 'Write to HR@Acme.test' })).toEqual({ email: 'hr@acme.test', from: 'contact' });
    expect(applyEmailFrom({ description: 'Send your CV to careers@acme.test today' })).toEqual({ email: 'careers@acme.test', from: 'description' });
    expect(applyEmailFrom({ description: 'Contact privacy@acme.test about data.' })).toBeNull();
  });

  it('job open check: ATS 404 is closed, a loading page is only "reachable"', async () => {
    const f = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await checkJobOpen(f(404), { source: 'greenhouse', externalId: 'a:1' })).state).toBe('closed');
    expect((await checkJobOpen(f(200), { source: 'greenhouse', externalId: 'a:1' })).state).toBe('open');
    expect((await checkJobOpen(f(200), { source: 'remotive', url: 'https://acme.test/j/1' })).state).toBe('reachable');
    expect((await checkJobOpen(f(403), { source: 'remotive', url: 'https://acme.test/j/1' })).state).toBe('unknown');
    expect((await checkJobOpen(f(200), { source: 'x', url: 'https://acme.test', deadline: '2020-01-01' })).state).toBe('closed');
  });

  it('bookmarklet carries only filled values and the host allowlist', () => {
    const b = buildFillBookmarklet([{ name: 'first_name', label: 'First name', value: 'Asha' }, { name: 'q', label: 'Visa?', value: '' }]);
    expect(b.startsWith('javascript:')).toBe(true);
    const code = decodeURIComponent(b.slice(11));
    expect(code).toContain('"v":"Asha"');
    expect(code).not.toContain('Visa?');
    expect(code).toContain('greenhouse.io');
    expect(code).not.toMatch(/\.click\(\)|submit\(\)/);
  });
});
