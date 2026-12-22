import { describe, expect, it } from 'vitest';
import { markdownBlocks, parseMonth, renderDocDocx, renderDocPdf, parseResumeText, renderLetterDocx, renderLetterPdf, renderResumeDocx, renderResumePdf, sniffDocument, extractText, formatRange } from './index';

// Synthetic resume text (not a real person) laid out like a typical single-column PDF export,
// including headings extracted out of order and wrapped lines.
const SAMPLE = `JANE DOE
Backend Engineer
jane.doe@example.com | 9999999999 | Pune , India
CAREER SUMMARY:
Backend engineer with 5 years of experience building APIs.
Senior Developer, Example Corp, Pune March 2021 - Present
Built REST APIs with Node.js and PostgreSQL. Led migration to Docker.
Payments Platform Jan 2022 - Dec 2023
Ledger: Implemented the double-entry ledger service using Kafka and
Redis for idempotency.
Webhooks: Built webhook delivery with retries.
Programming Languages : JavaScript, TypeScript, Go.
Database: PostgreSQL, Redis.
Documentation: Confluence.
WORK EXPERIENCE:
SKILLS:
EDUCATION
Bachelor of Technology (Computer Science) Example University, Pune
CGPA: 9.1 / 10 July 2015– May 2019
AWS Certified Developer Associate`;

describe('resume parser', () => {
  const r = parseResumeText(SAMPLE);
  it('reads header and summary', () => {
    expect(r.fullName).toBe('Jane Doe');
    expect(r.headline).toBe('Backend Engineer');
    expect(r.email).toBe('jane.doe@example.com');
    expect(r.location).toBe('Pune, India');
    expect(r.summary).toContain('5 years');
  });
  it('separates experience from projects by the comma pattern', () => {
    expect(r.experiences).toHaveLength(1);
    expect(r.experiences[0]).toMatchObject({ title: 'Senior Developer', organization: 'Example Corp', location: 'Pune', startDate: '2021-03', current: true });
    expect(r.experiences[0].bullets).toHaveLength(2);
    expect(r.projects[0].title).toBe('Payments Platform');
    expect(r.projects[0].endDate).toBe('2023-12');
    expect(r.projects[0].bullets[0]).toContain('Kafka and Redis');
    expect(r.projects[0].skills).toEqual(expect.arrayContaining(['Kafka', 'Redis']));
  });
  it('extracts skills lines and education', () => {
    const names = r.skills.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['JavaScript', 'TypeScript', 'PostgreSQL', 'Redis', 'Confluence']));
    expect(names).not.toContain('Implemented the double-entry ledger service using Kafka and');
    expect(r.education[0]).toMatchObject({ title: 'Bachelor of Technology (Computer Science)', organization: 'Example University, Pune', startDate: '2015-07', endDate: '2019-05' });
    expect(r.certifications[0].title).toContain('AWS Certified');
  });
  it('tolerates month typos', () => {
    expect(parseMonth('Augest 2023')).toBe('2023-08');
    expect(parseMonth('Octomber 2025')).toBe('2025-10');
    expect(parseMonth('Present')).toBeNull();
    expect(formatRange('2023-01', null, true)).toBe('Jan 2023 – Present');
  });
});

describe('rendering', () => {
  const doc = {
    name: 'Jane Doe',
    headline: 'Backend Engineer',
    contact: ['jane.doe@example.com', 'Pune'],
    summary: 'Backend engineer.',
    skills: [{ category: 'Languages', items: ['TypeScript'] }],
    experience: [{ title: 'Senior Developer', organization: 'Example Corp', dates: 'Mar 2021 – Present', bullets: ['Built APIs'] }],
    projects: [{ title: 'Payments', bullets: ['Ledger'] }],
    education: [{ title: 'B.Tech', organization: 'Example University', dates: '2015 – 2019' }],
    certifications: [],
  };
  it('produces a valid PDF that can be parsed back', async () => {
    const pdf = await renderResumePdf(doc);
    expect(sniffDocument(pdf)).toBe('pdf');
    const { text } = await extractText(pdf, 'pdf');
    expect(text).toContain('Senior Developer');
  });
  it('produces a valid DOCX that can be parsed back', async () => {
    const docx = await renderResumeDocx(doc);
    expect(sniffDocument(docx)).toBe('docx');
    const { text } = await extractText(docx, 'docx');
    expect(text).toContain('Built APIs');
  });
  it('renders letters', async () => {
    const l = { name: 'Jane', contact: ['x'], date: '1 Jan 2026', body: 'Hello\n\nWorld' };
    expect(sniffDocument(await renderLetterPdf(l))).toBe('pdf');
    expect(sniffDocument(await renderLetterDocx(l))).toBe('docx');
  });
  it('reads Markdown into blocks and keeps code as it is', () => {
    expect(markdownBlocks('# T\n\n*For X*\n\nOne\ntwo\n- a\n- b\n\n## H\n```bash\n# not a heading\n- nor a list\n```')).toEqual([
      { kind: 'heading', level: 1, text: 'T' },
      { kind: 'paragraph', text: 'For X' },
      { kind: 'paragraph', text: 'One two' },
      { kind: 'bullets', items: ['a', 'b'] },
      { kind: 'heading', level: 2, text: 'H' },
      { kind: 'code', text: '# not a heading\n- nor a list' },
    ]);
  });
  it('renders plain documents with a table, over several pages, and writes currencies the fonts can show', async () => {
    const d = {
      title: 'Invoice 7',
      subtitle: 'FIXTURE',
      blocks: [...markdownBlocks('## Work\n\nPay ₹500 → soon'), { kind: 'table' as const, head: ['Item', 'Qty', 'Amount'], rows: Array.from({ length: 80 }, (_, i) => [`Line ${i + 1}`, '1', 'USD 10.00']), right: [1, 2] }, { kind: 'bullets' as const, items: ['a', 'b'] }, { kind: 'code' as const, text: 'npm test' }],
      footer: 'Not advice.',
    };
    const pdf = await renderDocPdf(d);
    expect(sniffDocument(pdf)).toBe('pdf');
    const text = (await extractText(pdf, 'pdf')).text.replace(/\s+/g, ' ');
    expect(text).toContain('INR 500 -> soon');
    expect(text).toContain('Line 80');
    expect(text).toContain('Not advice.');
    const docx = await renderDocDocx(d);
    expect(sniffDocument(docx)).toBe('docx');
    expect((await extractText(docx, 'docx')).text).toContain('Line 80');
  });
  it('rejects non-documents', () => {
    expect(sniffDocument(Buffer.from('MZ\x90\x00 not a doc'))).toBeNull();
  });
});
