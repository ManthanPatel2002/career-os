import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alertJobs, jobAddress, parseEml, readJobMail } from './mail';

// All emails are FIXTURES written for these tests.
const fixture = (f: string) => readFileSync(new URL(`../../../apps/api/test/fixtures/posts/${f}`, import.meta.url));
const mail = (x: object) => ({ id: null, from: null, fromName: null, subject: '', date: null, text: '', html: '', ...x });

describe('an email file', () => {
  it('reads names, subject and text in their own letters, and prefers the plain text', () => {
    const m = parseEml(fixture('hiring.eml'))!;
    expect(m).toMatchObject({ fromName: 'Renée Fixture', from: 'renee@quillmere.example.com', subject: 'We are hiring a Data Analyst', id: '<fixture-hiring-1@quillmere.example.com>' });
    expect(m.text).toContain('done in the office.');
    expect(m.date?.toISOString()).toBe('2026-12-21T03:30:00.000Z');
  });
  it('is not fooled by a text that is no email, does not open attachments and stops at endless nesting', () => {
    expect(parseEml(Buffer.from('We are hiring!\n\nReact Developer'))).toBeNull();
    const a = parseEml(Buffer.from('From: a@example.com\r\nSubject: x\r\nContent-Type: multipart/mixed; boundary=q\r\n\r\n--q\r\nContent-Type: text/plain\r\nContent-Disposition: attachment; filename=a.txt\r\n\r\nsecret\r\n--q\r\nContent-Type: text/plain\r\n\r\nhello\r\n--q--'))!;
    expect(a.text.trim()).toBe('hello');
    const deep = 'Content-Type: multipart/mixed; boundary=q\r\n\r\n--q\r\n'.repeat(500);
    expect(parseEml(Buffer.from(`From: a@example.com\r\nSubject: x\r\n${deep}`))).toMatchObject({ text: '' });
  });
});

describe('job alerts', () => {
  it('lists each job once with what the email says, and nothing it does not say', () => {
    const jobs = alertJobs(parseEml(fixture('alert.eml'))!);
    expect(jobs.map((j) => [j.title, j.company, j.location, j.salaryText])).toEqual([['React Developer', 'Fixture Works', 'Ahmedabad, India (Hybrid)', null], ['Frontend Engineer', 'Pellwick Studio', 'Remote', '₹12L - ₹18L / year'], ['Office Manager', 'Harrowfen', 'Surat', null]]);
  });
  it('reads the plain text form', () => {
    const jobs = alertJobs(mail({ text: 'Your job alert\n\nReact Developer\nFixture Works\nPune\nView job: https://www.linkedin.com/comm/jobs/view/4000000009/?trk=x\n\n-----\n\nNurse\nHarrowfen Clinic\nSurat\nhttps://www.linkedin.com/comm/jobs/view/4000000010/\n' }));
    expect(jobs.map((j) => [j.title, j.company, j.location])).toEqual([['React Developer', 'Fixture Works', 'Pune'], ['Nurse', 'Harrowfen Clinic', 'Surat']]);
  });
  it('keeps only the address of the job, without the parts that identify you', () => {
    expect(jobAddress('https://www.linkedin.com/comm/jobs/view/4000000001/?trackingId=a&amp;otpToken=b')?.url).toBe('https://www.linkedin.com/jobs/view/4000000001');
    expect(jobAddress('https://www.naukri.com/job-listings-react-developer-fixture-pune-3-to-5-years-221226001234?src=alert&sid=1')).toMatchObject({ platform: 'naukri', url: 'https://www.naukri.com/job-listings-react-developer-fixture-pune-3-to-5-years-221226001234' });
    expect(jobAddress('https://in.indeed.com/rc/clk?jk=abcdef0123456789&tk=1&from=ja')?.url).toBe('https://in.indeed.com/viewjob?jk=abcdef0123456789');
    for (const u of ['https://www.linkedin.com/jobs/search?x=1', 'https://example.com/jobs/view/4000000001', 'javascript:alert(1)', 'https://linkedin.com.example.com/jobs/view/4000000001']) expect(jobAddress(u)).toBeNull();
  });
  it('an answer to your own application is not a source of openings', () => {
    expect(readJobMail(mail({ subject: 'Your application was viewed by Fixture Works', text: 'React Developer\nhttps://www.linkedin.com/jobs/view/4000000001' })).kind).toBe('other');
    expect(readJobMail(mail({ subject: 'Hiring: Nurse', text: 'We are hiring a Nurse at Harrowfen, Surat.' })).kind).toBe('text');
  });
});
