import { describe, expect, it } from 'vitest';
import { fromJsonResume, toJsonResume, markdownBlocks, parseMonth, renderDocDocx, renderDocPdf, parseResumeText, renderLetterDocx, renderLetterPdf, renderResumeDocx, renderResumePdf, sniffDocument, extractText, formatRange } from './index';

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

// Synthetic resumes (no real people) in the layouts other people use.
describe('resume parser: other layouts and other professions', () => {
  it('title and employer on one line, the dates under it', () => {
    const r = parseResumeText(`Asha O'Brien\nBackend Developer\nasha@resume.example | +44 20 7946 0958\nSummary\nBackend developer who builds APIs.\nExperience\nBackend Developer, Example Works\nJan 2022 - Present\nBuilt REST APIs with Node.js.\nLed the move to Docker\nJunior Developer, Example Start\n06/2020 – 12/2021\nFixed bugs.\nSkills\nNode.js, MongoDB, Docker and Redis\nEducation\nBSc Computer Science, Example College, 2021`);
    expect(r).toMatchObject({ fullName: "Asha O'Brien", summary: 'Backend developer who builds APIs.', phone: '+44 20 7946 0958', projects: [], warnings: [] });
    expect(r.experiences).toMatchObject([
      { title: 'Backend Developer', organization: 'Example Works', startDate: '2022-01', current: true, bullets: ['Built REST APIs with Node.js.', 'Led the move to Docker'] },
      { title: 'Junior Developer', organization: 'Example Start', startDate: '2020-06', endDate: '2021-12' },
    ]);
    expect(r.skills.map((s) => s.name).sort()).toEqual(['Docker', 'MongoDB', 'Node.js', 'REST APIs', 'Redis']);
    expect(r.education).toMatchObject([{ title: 'BSc Computer Science', organization: 'Example College', endDate: '2021' }]);
  });
  it('a nurse: employer first with the dates, the title on the next line, a school above the degree', () => {
    const r = parseResumeText(`Curriculum Vitae\nMAYA LUND\nRegistered Nurse\nmaya@resume.example\nwww.linkedin.example/in/maya\nPROFESSIONAL SUMMARY\nNurse with ward experience. Glad to be part of a team.\nCLINICAL EXPERIENCE\nExample City Hospital March 2020 – Present\nStaff Nurse\n• Cared for 14 patients per shift.\n• Trained 3 new nurses to be ready for nights\nExample Clinic 2017 – 2020\nNursing Assistant\n• Took blood samples.\nKEY SKILLS\nPatient Care, Triage, Medication Administration\nEDUCATION\nExample University\nBachelor of Nursing 2014 – 2017\nLICENSES & CERTIFICATIONS\nAdvanced Life Support\nLANGUAGES\nEnglish, Danish`);
    expect(r.fullName).toBe('Maya Lund');
    expect(r.summary).toBe('Nurse with ward experience. Glad to be part of a team.');
    expect(r.experiences).toMatchObject([
      { title: 'Staff Nurse', organization: 'Example City Hospital', startDate: '2020-03', current: true, bullets: ['Cared for 14 patients per shift.', 'Trained 3 new nurses to be ready for nights'] },
      { title: 'Nursing Assistant', organization: 'Example Clinic', startDate: '2017', endDate: '2020' },
    ]);
    expect(r.projects).toEqual([]);
    expect(r.education).toMatchObject([{ title: 'Bachelor of Nursing', organization: 'Example University', startDate: '2014', endDate: '2017' }]);
    expect(r.certifications.map((c) => c.title)).toEqual(['Advanced Life Support']);
    expect(r.skills.map((s) => s.name)).toEqual(expect.arrayContaining(['Triage']));
    expect(r.skills.map((s) => s.name)).not.toContain('Danish');
  });
  it('other separators, and projects without dates', () => {
    const r = parseResumeText(`Lee Park\nProduct Designer\nlee@resume.example\nWork History\nProduct Designer at Example Labs\nFeb 2021 – Present | Oslo\nDesigned the booking flow.\nJunior Designer | Example Studio | Bergen Jan 2019 - Jan 2021\nDrew icons.\nPersonal Projects\nTravel Diary\nAn app to keep notes on trips.\nRecipe Box | React, Node.js\nKeeps recipes.`);
    expect(r.experiences).toMatchObject([{ title: 'Product Designer', organization: 'Example Labs' }, { title: 'Junior Designer', organization: 'Example Studio', location: 'Bergen' }]);
    expect(r.projects).toMatchObject([{ title: 'Travel Diary', bullets: ['An app to keep notes on trips.'] }, { title: 'Recipe Box' }]);
  });
  it('never makes an entry without a title', () => {
    const r = parseResumeText('Kim Ro\nCook\nkim@resume.example\nExperience\n2019 - 2021\nCooked for 80 guests a day.');
    expect([...r.experiences, ...r.projects].filter((x) => !x.title)).toEqual([]);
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

describe('JSON Resume', () => {
  const items = [
    { type: 'experience', title: 'Ward manager', organization: 'City Hospital', startDate: '2022-01', current: true, bullets: ['Runs a ward with 20 beds'] },
    { type: 'project', title: 'Rota planner', skills: ['Excel'], url: 'https://example.com/rota' },
    { type: 'education', title: 'Nursing degree', organization: 'City College', endDate: '2016-06' },
    { type: 'certification', title: 'First aid', organization: 'Red Cross', startDate: '2024-03' },
    { type: 'skill', title: 'Planning', category: 'Management' },
  ];
  it('goes out and comes back with the same facts', () => {
    const out = toJsonResume({ name: 'Test Person', headline: 'Ward manager', summary: null, email: 'test@example.com', phone: null, location: 'Leeds', links: [], items });
    expect(out.work[0]).toEqual({ name: 'City Hospital', position: 'Ward manager', startDate: '2022-01', highlights: ['Runs a ward with 20 beds'] });
    const back = fromJsonResume(JSON.stringify(out))!;
    expect(back).toMatchObject({ fullName: 'Test Person', location: 'Leeds', experiences: [{ title: 'Ward manager', organization: 'City Hospital', current: true, bullets: ['Runs a ward with 20 beds'] }], certifications: [{ title: 'First aid', organization: 'Red Cross' }], skills: [{ name: 'Planning', category: 'Management' }], warnings: [] });
  });
  it('refuses other files and leaves out entries without a title', () => {
    expect(fromJsonResume('hello')).toBeNull();
    expect(fromJsonResume('[1]')).toBeNull();
    expect(fromJsonResume('{"a":1}')).toBeNull();
    const r = fromJsonResume('{"work":[{"name":"Shop"},{"position":"Clerk","startDate":"2020","highlights":[5,"Sold bread"]},null],"skills":[{"name":"Baking"}]}')!;
    expect(r.experiences).toEqual([{ title: 'Clerk', organization: null, location: null, startDate: '2020', endDate: null, current: true, bullets: ['Sold bread'] }]);
    expect(r.skills).toEqual([{ name: 'Baking', category: null }]);
    expect(r.warnings[0]).toContain('1 entry has no title');
  });
});
