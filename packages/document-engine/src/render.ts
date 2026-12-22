import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TabStopPosition,
  TabStopType,
  TextRun,
  WidthType,
} from 'docx';
import PDFDocument from 'pdfkit';

/** A resume ready to render. Built by the API only from verified profile data + approved edits. */
export interface ResumeDocument {
  name: string;
  headline?: string | null;
  contact: string[];
  summary?: string | null;
  skills: Array<{ category: string; items: string[] }>;
  experience: Array<{ title: string; organization?: string | null; location?: string | null; dates: string; bullets: string[] }>;
  projects: Array<{ title: string; dates?: string | null; subtitle?: string | null; bullets: string[] }>;
  education: Array<{ title: string; organization?: string | null; dates?: string | null; detail?: string | null }>;
  certifications: Array<{ title: string; organization?: string | null }>;
}

export interface LetterDocument {
  name: string;
  contact: string[];
  date: string;
  recipient?: string | null;
  body: string;
}

export function formatRange(start?: string | null, end?: string | null, current?: boolean): string {
  const f = (d?: string | null) => {
    if (!d) return '';
    const [y, m] = d.split('-');
    if (!m) return y;
    const name = new Date(Number(y), Number(m) - 1, 1).toLocaleString('en-US', { month: 'short' });
    return `${name} ${y}`;
  };
  const s = f(start);
  const e = current ? 'Present' : f(end);
  return [s, e].filter(Boolean).join(' – ');
}

// ---------------- DOCX ----------------
const heading = (text: string) =>
  new Paragraph({
    spacing: { before: 200, after: 80 },
    border: { bottom: { color: '7C3AED', space: 2, style: BorderStyle.SINGLE, size: 6 } },
    children: [new TextRun({ text: text.toUpperCase(), bold: true, size: 22, color: '0B5F4F' })],
  });

const rightTab = (left: TextRun[], right: string) =>
  new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
    spacing: { before: 100 },
    children: [...left, new TextRun({ text: `\t${right}`, bold: true, size: 20 })],
  });

const bullet = (text: string) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 30 }, children: [new TextRun({ text, size: 20 })] });

export async function renderResumeDocx(r: ResumeDocument): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ children: [new TextRun({ text: r.name.toUpperCase(), bold: true, size: 36, color: '1F1B2E' })] }),
  ];
  if (r.headline) children.push(new Paragraph({ children: [new TextRun({ text: r.headline, bold: true, size: 24, color: '7C3AED' })] }));
  if (r.contact.length) children.push(new Paragraph({ children: [new TextRun({ text: r.contact.join('  |  '), size: 19 })] }));
  if (r.summary) {
    children.push(heading('Summary'));
    children.push(new Paragraph({ children: [new TextRun({ text: r.summary, size: 20 })] }));
  }
  if (r.skills.length) {
    children.push(heading('Skills'));
    for (const s of r.skills)
      children.push(new Paragraph({ spacing: { after: 30 }, children: [new TextRun({ text: `${s.category}: `, bold: true, size: 20 }), new TextRun({ text: s.items.join(', '), size: 20 })] }));
  }
  if (r.experience.length) {
    children.push(heading('Work Experience'));
    for (const e of r.experience) {
      children.push(rightTab([new TextRun({ text: e.title, bold: true, size: 21 }), new TextRun({ text: [e.organization, e.location].filter(Boolean).length ? `, ${[e.organization, e.location].filter(Boolean).join(', ')}` : '', size: 21 })], e.dates));
      e.bullets.forEach((b) => children.push(bullet(b)));
    }
  }
  if (r.projects.length) {
    children.push(heading('Projects'));
    for (const p of r.projects) {
      children.push(rightTab([new TextRun({ text: p.title, bold: true, size: 21 }), ...(p.subtitle ? [new TextRun({ text: ` — ${p.subtitle}`, italics: true, size: 19 })] : [])], p.dates ?? ''));
      p.bullets.forEach((b) => children.push(bullet(b)));
    }
  }
  if (r.education.length) {
    children.push(heading('Education'));
    for (const e of r.education) {
      children.push(rightTab([new TextRun({ text: e.title, bold: true, size: 21 }), new TextRun({ text: e.organization ? `, ${e.organization}` : '', size: 21 })], e.dates ?? ''));
      if (e.detail) children.push(new Paragraph({ children: [new TextRun({ text: e.detail, size: 20 })] }));
    }
  }
  if (r.certifications.length) {
    children.push(heading('Certifications'));
    r.certifications.forEach((c) => children.push(bullet([c.title, c.organization].filter(Boolean).join(' — '))));
  }
  const doc = new Document({
    creator: 'CareerOS',
    title: `${r.name} Resume`,
    styles: { default: { document: { run: { font: 'Calibri' } } } },
    sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 800, right: 800 } } }, children }],
  });
  return Packer.toBuffer(doc);
}

/** The same resume as plain text, for forms with one big text box. Headings in capitals, one bullet per line. */
export function renderResumeText(r: ResumeDocument): string {
  const out: string[] = [r.name, ...(r.headline ? [r.headline] : []), ...(r.contact.length ? [r.contact.join(' | ')] : [])];
  const head = (t: string) => out.push('', t.toUpperCase());
  const line = (...xs: Array<string | null | undefined>) => out.push(xs.filter(Boolean).join(', '));
  const bullets = (xs: string[]) => xs.forEach((b) => out.push(`- ${b}`));
  if (r.summary) (head('Summary'), out.push(r.summary));
  if (r.skills.length) (head('Skills'), r.skills.forEach((g) => out.push(`${g.category}: ${g.items.join(', ')}`)));
  if (r.experience.length) head('Experience');
  r.experience.forEach((e, i) => (i && out.push(''), line(e.title, e.organization, e.location, e.dates), bullets(e.bullets)));
  if (r.projects.length) head('Projects');
  r.projects.forEach((p, i) => (i && out.push(''), line(p.title, p.subtitle, p.dates), bullets(p.bullets)));
  if (r.education.length) (head('Education'), r.education.forEach((e) => line(e.title, e.organization, e.dates, e.detail)));
  if (r.certifications.length) (head('Certifications'), r.certifications.forEach((c) => line(c.title, c.organization)));
  return `${out.join('\n').trim()}\n`;
}

export async function renderLetterDocx(l: LetterDocument): Promise<Buffer> {
  const paras = [
    new Paragraph({ children: [new TextRun({ text: l.name, bold: true, size: 28 })] }),
    new Paragraph({ children: [new TextRun({ text: l.contact.join('  |  '), size: 19 })] }),
    new Paragraph({ spacing: { before: 240 }, children: [new TextRun({ text: l.date, size: 21 })] }),
    ...(l.recipient ? [new Paragraph({ spacing: { before: 120 }, children: [new TextRun({ text: l.recipient, size: 21 })] })] : []),
    ...l.body.split(/\n\s*\n/).map((p) => new Paragraph({ spacing: { before: 200 }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun({ text: p.trim(), size: 21 })] })),
  ];
  return Packer.toBuffer(new Document({ creator: 'CareerOS', sections: [{ children: paras }] }));
}

// ---------------- PDF ----------------
function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

export async function renderResumePdf(r: ResumeDocument): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 42, bottom: 42, left: 48, right: 48 }, info: { Title: `${r.name} Resume`, Creator: 'CareerOS' } });
  const done = collect(doc);
  const width = doc.page.width - 96;
  const accent = '#6D28D9';
  const section = (t: string) => {
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(accent).text(t.toUpperCase());
    const y = doc.y + 1;
    doc.moveTo(48, y).lineTo(48 + width, y).lineWidth(0.8).strokeColor('#C4B5FD').stroke();
    doc.moveDown(0.3);
    doc.fillColor('#111111');
  };
  const row = (left: string, right: string, bold = true) => {
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).text(left, 48, y, { width: width - 130 });
    const after = doc.y;
    doc.font('Helvetica-Bold').fontSize(9.5).text(right, 48 + width - 130, y, { width: 130, align: 'right' });
    doc.y = Math.max(after, doc.y);
  };
  const bullets = (items: string[]) => {
    doc.font('Helvetica').fontSize(9.5);
    for (const b of items) {
      doc.text(`•  ${b}`, 56, doc.y, { width: width - 8, indent: 0, paragraphGap: 1.5 });
    }
    doc.x = 48;
  };

  doc.font('Helvetica-Bold').fontSize(20).fillColor('#1F1B2E').text(r.name.toUpperCase());
  if (r.headline) doc.font('Helvetica-Bold').fontSize(12).fillColor(accent).text(r.headline);
  if (r.contact.length) doc.font('Helvetica').fontSize(9.5).fillColor('#333333').text(r.contact.join('  |  '));
  doc.fillColor('#111111');
  if (r.summary) {
    section('Summary');
    doc.font('Helvetica').fontSize(9.8).text(r.summary, { width, align: 'justify' });
  }
  if (r.skills.length) {
    section('Skills');
    for (const s of r.skills) doc.font('Helvetica-Bold').fontSize(9.5).text(`${s.category}: `, { continued: true }).font('Helvetica').text(s.items.join(', '));
  }
  if (r.experience.length) {
    section('Work Experience');
    for (const e of r.experience) {
      row([e.title, e.organization, e.location].filter(Boolean).join(', '), e.dates);
      bullets(e.bullets);
      doc.moveDown(0.2);
    }
  }
  if (r.projects.length) {
    section('Projects');
    for (const p of r.projects) {
      row(p.subtitle ? `${p.title} — ${p.subtitle}` : p.title, p.dates ?? '');
      bullets(p.bullets);
      doc.moveDown(0.2);
    }
  }
  if (r.education.length) {
    section('Education');
    for (const e of r.education) {
      row([e.title, e.organization].filter(Boolean).join(', '), e.dates ?? '');
      if (e.detail) doc.font('Helvetica').fontSize(9.5).text(e.detail);
    }
  }
  if (r.certifications.length) {
    section('Certifications');
    bullets(r.certifications.map((c) => [c.title, c.organization].filter(Boolean).join(' — ')));
  }
  doc.end();
  return done;
}

export async function renderLetterPdf(l: LetterDocument): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 64, right: 64 }, info: { Title: `${l.name} Cover Letter`, Creator: 'CareerOS' } });
  const done = collect(doc);
  doc.font('Helvetica-Bold').fontSize(16).text(l.name);
  doc.font('Helvetica').fontSize(9.5).fillColor('#444444').text(l.contact.join('  |  '));
  doc.fillColor('#111111').moveDown(1.2).fontSize(10.5).text(l.date);
  if (l.recipient) doc.moveDown(0.6).text(l.recipient);
  doc.moveDown(0.8);
  for (const p of l.body.split(/\n\s*\n/)) doc.font('Helvetica').fontSize(10.5).text(p.trim(), { align: 'justify', paragraphGap: 8 });
  doc.end();
  return done;
}

// ---------------- Plain documents: profile texts, scopes, invoices ----------------
export type DocBlock =
  | { kind: 'heading'; text: string; level: 1 | 2 }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'table'; head: string[]; rows: string[][]; /** Columns with figures, aligned right. */ right?: number[] };
export interface PlainDocument {
  title: string;
  subtitle?: string | null;
  blocks: DocBlock[];
  footer?: string | null;
}

/** Headings, paragraphs, list items and code blocks. Other Markdown is kept as written. */
export function markdownBlocks(md: string): DocBlock[] {
  const out: DocBlock[] = [];
  let code: string[] | null = null;
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'paragraph', text: para.join(' ') });
    para = [];
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    if (/^```/.test(line)) {
      flush();
      if (code) out.push({ kind: 'code', text: code.join('\n') });
      code = code ? null : [];
    } else if (code) code.push(line);
    else if (!line.trim()) flush();
    else if (/^#{1,6}\s/.test(line)) {
      flush();
      out.push({ kind: 'heading', level: /^#\s/.test(line) ? 1 : 2, text: line.replace(/^#+\s+/, '') });
    } else if (/^\s*[-*•]\s+/.test(line)) {
      flush();
      const item = line.replace(/^\s*[-*•]\s+/, '');
      const last = out[out.length - 1];
      if (last?.kind === 'bullets') last.items.push(item);
      else out.push({ kind: 'bullets', items: [item] });
    } else para.push(line.trim());
  }
  flush();
  if (code?.length) out.push({ kind: 'code', text: code.join('\n') });
  return out.map((b) => (b.kind === 'paragraph' && /^\*[^*]+\*$/.test(b.text) ? { ...b, text: b.text.slice(1, -1) } : b));
}

/** The built-in PDF fonts have no sign for some currencies and symbols: write the code instead of a wrong character. */
const pdfSafe = (s: string) =>
  s
    .replace(/₹\s?/g, 'INR ')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[→➜]/g, '->')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '');

export async function renderDocPdf(d: PlainDocument): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 60, right: 60 }, info: { Title: d.title, Creator: 'CareerOS' } });
  const done = collect(doc);
  const left = 60;
  const width = doc.page.width - 120;
  const room = (h: number) => {
    if (doc.y + h > doc.page.height - 56) doc.addPage();
  };
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#1F1B2E').text(pdfSafe(d.title), left, doc.y, { width });
  if (d.subtitle) doc.moveDown(0.2).font('Helvetica').fontSize(10).fillColor('#555555').text(pdfSafe(d.subtitle), { width });
  doc.moveDown(0.8).fillColor('#111111');
  for (const b of d.blocks) {
    if (b.kind === 'heading') {
      room(48);
      doc.moveDown(0.4).font('Helvetica-Bold').fontSize(b.level === 1 ? 14 : 12).fillColor('#0B5F4F').text(pdfSafe(b.text), left, doc.y, { width });
      doc.moveDown(0.3).fillColor('#111111');
    } else if (b.kind === 'paragraph') {
      doc.font('Helvetica').fontSize(10.5).text(pdfSafe(b.text), left, doc.y, { width, lineGap: 2 });
      doc.moveDown(0.6);
    } else if (b.kind === 'bullets') {
      doc.font('Helvetica').fontSize(10.5);
      for (const x of b.items) {
        room(16);
        const y = doc.y;
        doc.text('•', left + 4, y, { width: 10 });
        doc.text(pdfSafe(x), left + 18, y, { width: width - 18, lineGap: 1.5 });
        doc.moveDown(0.2);
      }
      doc.moveDown(0.4);
    } else if (b.kind === 'code') {
      doc.font('Courier').fontSize(9).text(b.text, left + 8, doc.y, { width: width - 16 });
      doc.moveDown(0.6);
    } else {
      const wide = b.head.length > 1 ? width * (b.head.length > 3 ? 0.46 : 0.55) : width;
      const rest = b.head.length > 1 ? (width - wide) / (b.head.length - 1) : 0;
      const row = (cells: string[], bold: boolean) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
        const h = Math.max(...cells.map((c, i) => doc.heightOfString(pdfSafe(c) || ' ', { width: (i ? rest : wide) - 8 }))) + 8;
        room(h);
        const y = doc.y;
        cells.forEach((c, i) => doc.text(pdfSafe(c), left + (i ? wide + (i - 1) * rest : 0) + 2, y + 4, { width: (i ? rest : wide) - 8, align: b.right?.includes(i) ? 'right' : 'left' }));
        doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(bold ? 0.8 : 0.4).strokeColor(bold ? '#0e7c66' : '#dddddd').stroke();
        doc.y = y + h;
      };
      row(b.head, true);
      for (const r of b.rows) row(r, false);
      doc.x = left;
      doc.moveDown(0.8);
    }
  }
  if (d.footer) {
    room(40);
    doc.moveDown(0.8).font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text(pdfSafe(d.footer), left, doc.y, { width });
  }
  doc.end();
  return done;
}

export async function renderDocDocx(d: PlainDocument): Promise<Buffer> {
  const run = (text: string, o: Record<string, unknown> = {}) => new TextRun({ text, size: 21, ...o });
  const children: Array<Paragraph | Table> = [new Paragraph({ spacing: { after: 60 }, children: [run(d.title, { bold: true, size: 34 })] })];
  if (d.subtitle) children.push(new Paragraph({ spacing: { after: 200 }, children: [run(d.subtitle, { size: 19, color: '555555' })] }));
  for (const b of d.blocks) {
    if (b.kind === 'heading') children.push(new Paragraph({ heading: b.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, spacing: { before: 240, after: 100 }, children: [run(b.text, { bold: true, size: b.level === 1 ? 28 : 24, color: '0B5F4F' })] }));
    else if (b.kind === 'paragraph') children.push(new Paragraph({ spacing: { after: 140 }, children: [run(b.text)] }));
    else if (b.kind === 'bullets') for (const x of b.items) children.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [run(x)] }));
    else if (b.kind === 'code') for (const l of b.text.split('\n')) children.push(new Paragraph({ children: [run(l, { font: 'Courier New', size: 18 })] }));
    else {
      const row = (cells: string[], bold: boolean) =>
        new TableRow({ tableHeader: bold, children: cells.map((c, i) => new TableCell({ margins: { top: 60, bottom: 60, left: 80, right: 80 }, children: [new Paragraph({ alignment: b.right?.includes(i) ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(c, { bold, size: 19 })] })] })) });
      children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(b.head, true), ...b.rows.map((r) => row(r, false))] }), new Paragraph({ children: [] }));
    }
  }
  if (d.footer) children.push(new Paragraph({ spacing: { before: 240 }, children: [run(d.footer, { italics: true, size: 17, color: '666666' })] }));
  return Packer.toBuffer(new Document({ creator: 'CareerOS', title: d.title, styles: { default: { document: { run: { font: 'Calibri' } } } }, sections: [{ children }] }));
}
