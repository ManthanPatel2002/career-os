import { AlignmentType, HeadingLevel, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { resumeHeadings, sectionOrder, type ResumeDocument } from '@careeros/shared';
import { renderLetter, renderResume, Writer, type LetterDocument, type RenderImages } from './pdf';
import type { Look } from './templates';
import { pack, wordLetter, wordResume, xmlSafe } from './word';

export type { ResumeDocument } from '@careeros/shared';
export { formatRange } from '@careeros/shared';
export type { LetterDocument, PdfResult, RenderImages } from './pdf';
export { renderLetter, renderResume } from './pdf';

export const renderResumePdf = async (r: ResumeDocument, look?: Look, images?: RenderImages): Promise<Buffer> => (await renderResume(r, look, images)).buf;
export const renderResumeDocx = (r: ResumeDocument, look?: Look, images?: RenderImages): Promise<Buffer> => wordResume(r, look, images);
export const renderLetterPdf = async (l: LetterDocument, o?: Parameters<typeof renderLetter>[1]): Promise<Buffer> => (await renderLetter(l, o)).buf;
export const renderLetterDocx = (l: LetterDocument, o?: Parameters<typeof wordLetter>[1]): Promise<Buffer> => wordLetter(l, o);

/** The same resume as plain text, for forms with one big text box. Headings in capitals, one bullet per line. */
export function renderResumeText(r: ResumeDocument, order?: readonly string[]): string {
  const H = resumeHeadings(r.meta?.language);
  const out: string[] = [r.name, ...(r.headline ? [r.headline] : []), ...(r.contact.length ? [r.contact.join(' | ')] : [])];
  const line = (...xs: Array<string | null | undefined>) => out.push(xs.filter(Boolean).join(', '));
  for (const key of sectionOrder(r, order)) {
    out.push('', (key === 'summary' && r.meta?.objective ? H.objective : H[key]).toLocaleUpperCase(r.meta?.language ?? 'en'));
    if (key === 'summary') out.push(r.summary!);
    else if (key === 'skills') r.skills.forEach((g) => out.push(`${g.category}: ${g.items.join(', ')}`));
    else {
      const items: Array<any> = key === 'experience' || key === 'projects' || key === 'education' || key === 'certifications' ? r[key] : r.extras!.find((x) => x.kind === key)!.items;
      items.forEach((e, i) => {
        if (i && (e.bullets?.length || e.intro)) out.push('');
        line(e.title, e.organization ?? e.subtitle, e.location, e.dates);
        for (const t of [e.intro, e.detail]) if (t) out.push(t);
        (e.bullets ?? []).forEach((b: string) => out.push(`- ${b}`));
        (e.details ?? []).forEach((d: any) => out.push(`${d.label}: ${d.text}`));
        (e.links ?? []).forEach((l: any) => out.push(`${l.label}: ${l.url}`));
      });
    }
  }
  return `${out.join('\n').trim()}\n`;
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

export async function renderDocPdf(d: PlainDocument): Promise<Buffer> {
  const w = new Writer({ title: d.title, language: 'en-GB', font: 'carlito', pageSize: 'A4', margin: 58, spacing: 1.08, size: 11 });
  w.para([{ text: d.title, bold: true }], { size: 19, tag: 'H1', after: 2 });
  if (d.subtitle) w.para([{ text: d.subtitle, color: '#555555' }], { size: 10.5 });
  w.flow.y += 10;
  for (const b of d.blocks) {
    if (b.kind === 'heading') w.para([{ text: b.text, bold: true, color: '#0B5F4F' }], { size: b.level === 1 ? 14.5 : 12.5, tag: b.level === 1 ? 'H2' : 'H3', before: 6, after: 4, keep: 20 });
    else if (b.kind === 'paragraph') w.para([{ text: b.text }], { after: 7 });
    else if (b.kind === 'bullets') {
      w.startList();
      b.items.forEach((x) => w.para([{ text: x }], { mark: '•', indent: 16, after: 3 }));
      w.endList();
      w.flow.y += 4;
    } else if (b.kind === 'code') {
      for (const l of b.text.split('\n')) w.para([{ text: l || ' ', mono: true }], { size: 9, indent: 8, tag: 'Code' });
      w.flow.y += 7;
    } else {
      const wide = b.head.length > 1 ? w.flow.width * (b.head.length > 3 ? 0.46 : 0.55) : w.flow.width;
      const widths = b.head.map((_, i) => (i ? (w.flow.width - wide) / (b.head.length - 1) : wide));
      w.startTable();
      w.row(b.head, widths, { bold: true, right: b.right, size: 10, line: '#0e7c66' });
      for (const r of b.rows) w.row(r, widths, { right: b.right, size: 10, line: '#dddddd' });
      w.endTable();
      w.flow.y += 10;
    }
  }
  if (d.footer) w.para([{ text: d.footer, italic: true, color: '#666666' }], { size: 9, before: 10 });
  return (await w.finish()).buf;
}

export async function renderDocDocx(d: PlainDocument): Promise<Buffer> {
  const run = (text: string, o: Record<string, unknown> = {}) => new TextRun({ size: 21, ...o, text: xmlSafe(text) });
  const children: Array<Paragraph | Table> = [new Paragraph({ heading: HeadingLevel.TITLE, children: [run(d.title, { bold: true, size: 34 })] })];
  if (d.subtitle) children.push(new Paragraph({ spacing: { after: 200 }, children: [run(d.subtitle, { size: 19, color: '555555' })] }));
  for (const b of d.blocks) {
    if (b.kind === 'heading') children.push(new Paragraph({ heading: b.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, spacing: { before: 240, after: 100 }, children: [run(b.text, { bold: true, size: b.level === 1 ? 28 : 24, color: '0B5F4F' })] }));
    else if (b.kind === 'paragraph') children.push(new Paragraph({ spacing: { after: 140 }, children: [run(b.text)] }));
    else if (b.kind === 'bullets') for (const x of b.items) children.push(new Paragraph({ numbering: { reference: 'lines', level: 0 }, spacing: { after: 40 }, children: [run(x)] }));
    else if (b.kind === 'code') for (const l of b.text.split('\n')) children.push(new Paragraph({ children: [run(l, { font: 'Courier New', size: 18 })] }));
    else {
      const row = (cells: string[], bold: boolean) =>
        new TableRow({ tableHeader: bold, children: cells.map((c, i) => new TableCell({ margins: { top: 60, bottom: 60, left: 80, right: 80 }, children: [new Paragraph({ alignment: b.right?.includes(i) ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(c, { bold, size: 19 })] })] })) });
      children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(b.head, true), ...b.rows.map((r) => row(r, false))] }), new Paragraph({ children: [] }));
    }
  }
  if (d.footer) children.push(new Paragraph({ spacing: { before: 240 }, children: [run(d.footer, { italics: true, size: 17, color: '666666' })] }));
  return pack({ title: d.title, language: 'en-GB', font: 'carlito', size: 10.5 }, [{ children }]);
}
