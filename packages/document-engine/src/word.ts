/** The same resume as a Word file: real headings, lists and links, so that Word, a screen reader or a portal can find its way. */
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TabStopType, TextRun, VerticalAlign, WidthType, type IParagraphOptions, type IRunOptions, type ISectionOptions } from 'docx';
import { resumeHeadings, sectionOrder, type ResumeContact, type ResumeDocument, type ResumeEntry } from '@careeros/shared';
import { FONTS, type FontKey } from './fonts';
import type { LetterDocument, RenderImages } from './pdf';
import { resolveLook, type Look } from './templates';

/** Signs that XML forbids. One of them makes Word refuse the file. */
// eslint-disable-next-line no-control-regex
export const xmlSafe = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const color = (hex: string) => hex.replace('#', '');
const tint = (hex: string, k: number) => [1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k).toString(16).padStart(2, '0')).join('');
const PAGE = { A4: { width: 11906, height: 16838 }, LETTER: { width: 12240, height: 15840 } } as const;
const text = (t: string, o: Partial<IRunOptions> = {}) => new TextRun({ ...o, text: xmlSafe(t) } as IRunOptions);
const link = (t: string, url: string, o: Partial<IRunOptions> = {}) => new ExternalHyperlink({ link: url, children: [text(t, o)] });
const picture = (b: Buffer, w: number, h: number, alt: string) => new ImageRun({ type: b[0] === 0x89 ? 'png' : 'jpg', data: b, transformation: { width: w, height: h }, altText: { name: alt, title: alt, description: alt } });
const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' } as const;
const NO_LINES = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

export async function wordResume(r: ResumeDocument, look: Look = resolveLook(), images: RenderImages = {}): Promise<Buffer> {
  const language = r.meta?.language ?? 'en-GB';
  const H = resumeHeadings(language);
  const half = (pt: number) => Math.round(pt * 2);
  const s = look.size;
  const accent = color(look.accent);
  const soft = '4B5563';
  const page = PAGE[look.pageSize];
  const margin = Math.round(look.margin * 20);
  const inner = page.width - 2 * margin;
  const two = look.side.length > 0;
  const band = look.header === 'band';
  const sideWidth = two ? Math.round(inner * 0.32) : 0;
  const line = Math.round(240 * look.spacing);
  const contacts: ResumeContact[] = r.contacts ?? r.contact.map((t) => ({ kind: 'other', text: t }));
  const photo = look.photo ? images.photo : null;
  let out: Array<Paragraph | Table> = [];
  let narrow = false;
  const p = (o: IParagraphOptions) => out.push(new Paragraph(o));
  const width = () => (two ? (narrow ? sideWidth : inner - sideWidth) - 200 : inner);
  const contactRuns = (c?: string) => contacts.flatMap((x, i) => [...(i ? [text('  |  ', { color: c ?? soft })] : []), x.url ? link(x.text, x.url, { color: c ?? soft }) : text(x.text, { color: c ?? soft })]);

  const heading = (t: string, breakBefore = false) =>
    p({
      heading: HeadingLevel.HEADING_1,
      pageBreakBefore: breakBefore,
      ...(look.heading === 'rule' ? { border: { bottom: { color: tint(look.accent, 0.45), space: 1, style: BorderStyle.SINGLE, size: 6 } } } : {}),
      ...(look.heading === 'bar' ? { border: { left: { color: accent, space: 6, style: BorderStyle.SINGLE, size: 24 } } } : {}),
      ...(look.heading === 'box' ? { shading: { type: ShadingType.CLEAR, fill: tint(look.accent, 0.12), color: 'auto' } } : {}),
      children: [text(look.heading === 'caps' || look.heading === 'rule' ? t.toLocaleUpperCase(language) : t)],
    });
  const bullets = (xs: string[]) => xs.forEach((b) => p({ numbering: { reference: 'lines', level: 0 }, spacing: { after: 30, line }, children: [text(b)] }));
  const entry = (e: ResumeEntry & { subtitle?: string | null; bullets?: string[]; detail?: string | null }) => {
    const org = [e.organization ?? e.subtitle, e.location].filter(Boolean).join(', ');
    const stacked = look.entry === 'stacked' || narrow;
    const more = !!(e.intro || e.detail || e.bullets?.length);
    p({
      heading: HeadingLevel.HEADING_2,
      keepNext: more || (stacked && !!org),
      tabStops: [{ type: TabStopType.RIGHT, position: width() }],
      children: [text(e.title, { bold: true }), ...(!stacked && org ? [text(`, ${org}`)] : []), ...(e.dates && !narrow ? [new TextRun({ children: ['\t'] }), text(e.dates)] : [])],
    });
    if (stacked && org) p({ keepNext: more, spacing: { after: 30, line }, children: [text(org, { color: soft })] });
    if (narrow && e.dates) p({ spacing: { after: 30, line }, children: [text(e.dates, { color: soft })] });
    for (const t of [e.intro, e.detail]) if (t) p({ spacing: { after: 30, line }, children: [text(t)] });
    const img = look.pictures && !narrow && e.picture ? images.pictures?.[e.picture] : null;
    if (img) p({ spacing: { before: 60, after: 60 }, children: [picture(img, 230, 144, `Picture of ${e.title}`)] });
    bullets(e.bullets ?? []);
    for (const d of e.details ?? []) p({ spacing: { after: 20, line }, children: [text(`${d.label}: `, { bold: true }), text(d.text)] });
    if (e.links?.length) p({ spacing: { after: 20, line }, children: e.links.flatMap((l, i) => [text(`${i ? '  |  ' : ''}${l.label}: `, { color: soft }), link(l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), l.url, { color: accent })]) });
  };
  const section = (key: string) => {
    const brk = look.breakBefore.includes(key) && !two;
    if (key === 'contact') {
      if (!contacts.length) return;
      heading(language.startsWith('de') ? 'Kontakt' : language.startsWith('es') ? 'Contacto' : 'Contact');
      contacts.forEach((c) => p({ spacing: { after: 40, line }, children: [c.url ? link(c.text, c.url) : text(c.text)] }));
    } else if (key === 'summary' && r.summary) {
      heading(r.meta?.objective ? H.objective : H.summary, brk);
      r.summary.split(/\n+/).filter((x) => x.trim()).forEach((t) => p({ spacing: { after: 40, line }, children: [text(t)] }));
    } else if (key === 'skills' && r.skills.length) {
      heading(H.skills, brk);
      for (const g of r.skills)
        if (narrow) {
          p({ keepNext: true, spacing: { before: 60, line }, children: [text(g.category, { bold: true })] });
          p({ spacing: { after: 30, line }, children: [text(g.items.join(', '))] });
        } else p({ spacing: { after: 30, line }, children: [text(`${g.category}: `, { bold: true }), text(g.items.join(', '))] });
    } else if ((key === 'experience' || key === 'projects' || key === 'education' || key === 'certifications') && r[key].length) {
      heading(H[key], brk);
      r[key].forEach(entry);
    } else {
      const x = r.extras?.find((g) => g.kind === key);
      if (!x?.items.length) return;
      heading(H[x.kind], brk);
      if (['language', 'interest'].includes(key)) {
        const each = x.items.map((i) => (i.detail ? `${i.title} (${i.detail})` : i.title));
        (narrow ? each : [each.join(', ')]).forEach((t) => p({ spacing: { after: 30, line }, children: [text(t)] }));
      } else x.items.forEach(entry);
    }
  };

  // ---------- top ----------
  const align = look.header === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT;
  const paint = band ? { shading: { type: ShadingType.CLEAR, fill: accent, color: 'auto' } } : {};
  const white = band ? 'FFFFFF' : undefined;
  const top = () => {
    if (photo && !look.side.includes('contact')) p({ ...paint, alignment: align, children: [picture(photo, 96, 96, `Photo of ${r.name}`)] });
    p({ ...paint, heading: HeadingLevel.TITLE, alignment: align, children: [text(r.name, white ? { color: white } : {})] });
    if (r.headline) p({ ...paint, alignment: align, spacing: { after: 40 }, children: [text(r.headline, { bold: !band, size: half(s * 1.16), color: white ?? accent })] });
    if (contacts.length && !look.side.includes('contact')) p({ ...paint, alignment: align, spacing: { after: 60 }, children: contactRuns(white) });
  };
  const order: string[] = sectionOrder(r, look.order);
  let children: Array<Paragraph | Table>;
  if (!two) {
    top();
    order.forEach(section);
    children = out;
  } else {
    let head: typeof out = [];
    if (band) {
      top();
      head = out;
      out = [];
    } else top();
    order.filter((k) => !look.side.includes(k)).forEach(section);
    const main = out;
    out = [];
    narrow = true;
    if (photo && look.side.includes('contact')) p({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [picture(photo, 110, 110, `Photo of ${r.name}`)] });
    if (look.side.includes('contact')) section('contact');
    order.filter((k) => look.side.includes(k)).forEach(section);
    const cell = (c: typeof out, w: number, side: boolean) => new TableCell({ width: { size: w, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, borders: NO_LINES, margins: { top: 60, bottom: 60, left: 100, right: 100 }, ...(side ? { shading: { type: ShadingType.CLEAR, fill: tint(look.accent, 0.07), color: 'auto' } } : {}), children: c.length ? c : [new Paragraph({})] });
    const cells = [cell(main, inner - sideWidth, false), cell(out, sideWidth, true)];
    const widths = [inner - sideWidth, sideWidth];
    if (look.sideOn === 'left') (cells.reverse(), widths.reverse());
    children = [...head, new Table({ layout: TableLayoutType.FIXED, width: { size: inner, type: WidthType.DXA }, columnWidths: widths, borders: NO_LINES, rows: [new TableRow({ children: cells })] }), new Paragraph({ spacing: { line: 20 }, children: [] })];
  }
  return pack({ title: `${r.name} Resume`, author: r.name, language, font: look.font, size: s, spacing: line, nameSize: look.nameSize, accent, headingSize: s * (look.heading === 'plain' ? 1.18 : 1.12) }, [
    {
      properties: { page: { size: page, margin: { top: margin, bottom: margin, left: margin, right: margin } } },
      ...(look.pageNumbers ? { footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], size: 16, color: soft })] })] }) } } : {}),
      children,
    },
  ]);
}

interface Style { title: string; author?: string; language: string; font: FontKey; size: number; spacing?: number; nameSize?: number; accent?: string; headingSize?: number; entryBold?: boolean }
export function pack(o: Style, sections: ISectionOptions[]): Promise<Buffer> {
  const font = FONTS[o.font].word;
  const size = Math.round(o.size * 2);
  const accent = o.accent ?? '0B5F4F';
  return Packer.toBuffer(
    new Document({
      creator: xmlSafe(o.author ?? 'CareerOS'),
      title: xmlSafe(o.title),
      styles: {
        default: {
          document: { run: { font, size, color: '1A1A1A', language: { value: o.language } } },
          title: { run: { font, size: Math.round((o.nameSize ?? 18) * 2), bold: true, color: '1A1A1A' }, paragraph: { spacing: { after: 20 } } },
          heading1: { run: { font, size: Math.round((o.headingSize ?? o.size * 1.25) * 2), bold: true, color: accent }, paragraph: { spacing: { before: 220, after: 70 }, keepNext: true } },
          heading2: { run: { font, size, color: '1A1A1A', bold: false }, paragraph: { spacing: { before: 90, after: 20, line: o.spacing }, keepLines: true } },
          hyperlink: { run: { color: accent } },
        },
      },
      numbering: { config: [{ reference: 'lines', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 284, hanging: 227 } }, run: { font } } }] }] },
      sections,
    }),
  );
}

export async function wordLetter(l: LetterDocument, o: { font?: FontKey; accent?: string; pageSize?: 'A4' | 'LETTER' } = {}): Promise<Buffer> {
  const contacts: ResumeContact[] = l.contacts ?? l.contact.map((t) => ({ kind: 'other', text: t }));
  const para = (t: string, before = 0, run: Partial<IRunOptions> = {}) => new Paragraph({ spacing: { before, line: 264 }, children: t.split('\n').map((x, i) => text(x, { ...run, ...(i ? { break: 1 } : {}) })) });
  const m = 1280;
  return pack({ title: `${l.name} Cover Letter`, author: l.name, language: l.language ?? 'en-GB', font: o.font ?? 'carlito', size: 11, nameSize: 17 }, [
    {
      properties: { page: { size: PAGE[o.pageSize ?? 'A4'], margin: { top: m, bottom: m, left: m, right: m } } },
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [text(l.name, o.accent ? { color: color(o.accent) } : {})] }),
        new Paragraph({ spacing: { after: 320 }, children: contacts.flatMap((c, i) => [...(i ? [text('  |  ', { size: 20 })] : []), c.url ? link(c.text, c.url, { size: 20, color: '4B5563' }) : text(c.text, { size: 20, color: '4B5563' })]) }),
        para(l.date),
        ...(l.recipient ? [para(l.recipient, 200)] : []),
        ...(l.subject ? [para(l.subject, 200, { bold: true })] : []),
        ...l.body.split(/\n\s*\n/).map((x) => para(x.trim(), 200)),
      ],
    },
  ]);
}
