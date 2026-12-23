/**
 * Writes resumes and letters as PDF: real text in embedded fonts, links that can be clicked, and a structure (headings, lists,
 * language) for screen readers. Lines are laid out here, not by pdfkit, because a line may need several fonts and columns.
 */
import PDFDocument from 'pdfkit';
import { resumeHeadings, sectionOrder, type ResumeContact, type ResumeDocument, type ResumeEntry } from '@careeros/shared';
import { FontBook, featuresOf, type FontKey, type FontStyle } from './fonts';
import { resolveLook, type Look } from './templates';

export interface RenderImages { photo?: Buffer | null; pictures?: Record<string, Buffer> }
export interface Run { text: string; bold?: boolean; italic?: boolean; /** Code: equal widths, spaces kept. */ mono?: boolean; color?: string; link?: string | null }
export interface PdfResult { buf: Buffer; pages: number; /** Signs that no font could write. */ missing: string[] }
interface Piece { text: string; font: string; width: number; color?: string; link?: string | null; size: number }
interface Line { pieces: Piece[]; width: number }
interface ParaOptions { size?: number; color?: string; tag?: string; align?: 'left' | 'center' | 'right'; indent?: number; before?: number; after?: number; right?: string; mark?: string; /** Room that has to follow on the same page. */ keep?: number; gap?: number; bold?: boolean }

const INK = '#1a1a1a';
const SOFT = '#4b5563';
const PAGES = { A4: [595.28, 841.89], LETTER: [612, 792] } as const;
const MAX_PAGES = 30;

/** A column of the page that text runs down in. */
interface Flow { x: number; width: number; y: number; page: number; top: number; bottom: number }

class Writer {
  readonly doc: PDFKit.PDFDocument;
  readonly fonts: FontBook;
  readonly done: Promise<Buffer>;
  private readonly root: any;
  private count = 0;
  flow: Flow;
  constructor(o: { title: string; author?: string; language: string; font: FontKey; pageSize: 'A4' | 'LETTER'; margin: number; readonly spacing: number; readonly size: number }) {
    this.doc = new PDFDocument({ size: [...PAGES[o.pageSize]] as [number, number], margin: 0, autoFirstPage: false, bufferPages: true, tagged: true, displayTitle: true, lang: o.language, pdfVersion: '1.7', info: { Title: o.title, Author: o.author ?? '', Creator: 'CareerOS', Producer: 'CareerOS' } } as any);
    this.done = new Promise((resolve, reject) => {
      const parts: Buffer[] = [];
      this.doc.on('data', (c: Buffer) => parts.push(c)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    });
    this.fonts = new FontBook(this.doc, o.font);
    this.root = (this.doc as any).struct('Document');
    (this.doc as any).addStructure(this.root);
    [this.pageWidth, this.pageHeight] = PAGES[o.pageSize];
    this.spacing = o.spacing;
    this.size = o.size;
    this.newPage();
    this.flow = { x: o.margin, width: this.pageWidth - 2 * o.margin, y: o.margin, page: 0, top: o.margin, bottom: this.pageHeight - o.margin };
  }
  readonly pageWidth: number;
  readonly pageHeight: number;
  private readonly spacing: number;
  private readonly size: number;
  /** Drawn on every new page: the tinted column. */
  onPage: (() => void) | null = null;

  private newPage() {
    if (this.count >= MAX_PAGES) throw new Error(`The resume is longer than ${MAX_PAGES} pages.`);
    this.doc.addPage();
    this.count++;
    if (this.count > 1) this.onPage?.();
  }
  private to(page: number) {
    while (this.count <= page) {
      this.doc.switchToPage(this.count - 1);
      this.newPage();
    }
    this.doc.switchToPage(page);
  }
  nextPage(f = this.flow) {
    f.page++;
    f.y = f.top;
    this.to(f.page);
  }
  room(h: number, f = this.flow) {
    if (f.y + h > f.bottom && f.y > f.top) this.nextPage(f);
  }
  /** Lines, boxes and pictures without meaning. */
  decor(draw: () => void) {
    this.doc.switchToPage(this.flow?.page ?? 0);
    (this.doc as any).markContent('Artifact', { type: 'Layout' });
    draw();
    (this.doc as any).endMarkedContent();
  }
  picture(buf: Buffer, x: number, y: number, w: number, h: number, alt: string, round = false) {
    this.doc.switchToPage(this.flow.page);
    const el = (this.doc as any).struct('Figure', { alt });
    this.root.add(el);
    el.add(() => {
      this.doc.save();
      if (round) this.doc.circle(x + w / 2, y + h / 2, w / 2).clip();
      else this.doc.rect(x, y, w, h).clip();
      this.doc.image(buf, x, y, { cover: [w, h], align: 'center', valign: 'center' });
      this.doc.restore();
    });
    el.end();
  }

  private pieces(r: Run, size: number, color?: string): Piece[] {
    const style: FontStyle = r.mono ? 'mono' : r.bold ? 'bold' : r.italic ? 'italic' : 'regular';
    return this.fonts.pieces(r.text, style).map((p) => ({ ...p, width: this.widthOf(p.text, p.font, size), color: r.color ?? color, link: r.link, size }));
  }
  private widthOf(text: string, font: string, size: number) {
    this.doc.font(font).fontSize(size);
    return this.doc.widthOfString(text, { features: featuresOf(font) } as any);
  }
  widthOfText(text: string, size: number, bold = false) {
    return this.pieces({ text, bold }, size).reduce((n, p) => n + p.width, 0);
  }

  /** Breaks runs into lines. `first` is what the first line has less of. */
  private lines(runs: Run[], width: number, size: number, first = 0, color?: string): Line[] {
    const out: Line[] = [];
    let line: Line = { pieces: [], width: 0 };
    const limit = () => width - (out.length ? 0 : first);
    const add = (p: Piece) => {
      const last = line.pieces[line.pieces.length - 1];
      if (last && last.font === p.font && last.color === p.color && last.link === p.link && last.size === p.size) {
        last.text += p.text;
        last.width += p.width;
      } else line.pieces.push({ ...p });
      line.width += p.width;
    };
    const close = () => {
      // The space at the end of a line takes no room.
      const last = line.pieces[line.pieces.length - 1];
      if (last && / $/.test(last.text)) {
        const t = last.text.trimEnd();
        const w = this.widthOf(t, last.font, last.size);
        line.width += w - last.width;
        last.width = w;
        last.text = t;
      }
      out.push(line);
      line = { pieces: [], width: 0 };
    };
    // Words with the space behind them; a word can be made of pieces in several fonts or styles.
    const parts = runs.flatMap((r) => (r.mono ? r.text : r.text.replace(/\s+/g, ' ')).split(/(?<= )/).filter(Boolean).map((text) => ({ ...r, text })));
    const words: Run[][] = [];
    for (const w of parts) {
      const prev = words[words.length - 1];
      if (prev && !/ $/.test(prev[prev.length - 1]!.text)) prev.push(w);
      else words.push([w]);
    }
    for (const word of words) {
      const ps = word.flatMap((r) => this.pieces(r, size, color));
      const bare = ps.reduce((n, p) => n + this.widthOf(p.text.trimEnd(), p.font, p.size), 0);
      if (line.pieces.length && line.width + bare > limit()) close();
      if (bare <= limit()) ps.forEach(add);
      else
        // An address longer than the line is cut where it has to be.
        for (const p of ps)
          for (const g of new Intl.Segmenter().segment(p.text)) {
            const w = this.widthOf(g.segment, p.font, p.size);
            if (line.width + w > limit() && line.pieces.length) close();
            add({ ...p, text: g.segment, width: w });
          }
    }
    if (line.pieces.length || !out.length) close();
    return out;
  }

  private height = (size: number, gap = 1) => size * 1.24 * this.spacing * gap;
  /** How high a paragraph gets; `max` counts only its first lines. */
  measure(runs: Run[], o: ParaOptions = {}, max = Infinity): number {
    const size = o.size ?? this.size;
    const first = o.right ? this.widthOfText(o.right, size) + 12 : 0;
    return (o.before ?? 0) + Math.min(max, this.lines(runs, this.flow.width - (o.indent ?? 0), size, first).length) * this.height(size, o.gap) + (o.after ?? 0);
  }

  /** The element of the structure that new paragraphs go under. */
  private parent: any = null;
  private list: any = null;
  /** One row of a table. Cells are laid out beside each other and never cut by the end of a page. */
  private table: any = null;
  startTable() {
    this.table = (this.doc as any).struct('Table');
    this.root.add(this.table);
  }
  endTable() {
    this.table?.end();
    this.table = null;
  }
  row(cells: string[], widths: number[], o: { bold?: boolean; right?: number[]; size: number; line: string }) {
    const f = this.flow;
    const { x, width } = f;
    const measure = cells.map((c, i) => ((f.width = widths[i]! - 8), this.measure([{ text: c, bold: o.bold }], { size: o.size })));
    f.width = width;
    const h = Math.max(...measure) + 8;
    this.room(h);
    const y = f.y;
    const tr = (this.doc as any).struct('TR');
    this.table.add(tr);
    let at = x;
    cells.forEach((c, i) => {
      this.parent = (this.doc as any).struct(o.bold ? 'TH' : 'TD');
      tr.add(this.parent);
      Object.assign(f, { x: at + 2, width: widths[i]! - 8, y: y + 4 });
      this.para([{ text: c || ' ', bold: o.bold }], { size: o.size, align: o.right?.includes(i) ? 'right' : 'left' });
      this.parent.end();
      this.parent = null;
      at += widths[i]!;
    });
    tr.end();
    Object.assign(f, { x, width, y: y + h });
    this.decor(() => this.doc.moveTo(x, y + h).lineTo(x + width, y + h).lineWidth(o.bold ? 0.8 : 0.4).strokeColor(o.line).stroke());
  }
  startList() {
    this.list = (this.doc as any).struct('L');
    this.root.add(this.list);
  }
  endList() {
    this.list?.end();
    this.list = null;
  }

  para(runs: Run[], o: ParaOptions = {}) {
    const f = this.flow;
    const size = o.size ?? this.size;
    const h = this.height(size, o.gap);
    const indent = o.indent ?? 0;
    const rightWidth = o.right ? this.widthOfText(o.right, size) : 0;
    const lines = this.lines(o.bold ? runs.map((r) => ({ ...r, bold: true })) : runs, f.width - indent, size, o.right ? rightWidth + 12 : 0, o.color);
    if (f.y > f.top) f.y += o.before ?? 0;
    // Never one line alone at the foot of a page, when there is more.
    this.room(Math.min(lines.length, 2) * h + (o.keep ?? 0));
    let el: any;
    let item: any = null;
    if (o.mark && this.list) {
      item = (this.doc as any).struct('LI');
      this.list.add(item);
      const label = (this.doc as any).struct('Lbl');
      item.add(label);
      label.add(() => this.draw([{ text: o.mark!, font: this.fonts.pieces(o.mark!, 'regular')[0]!.font, width: 0, size, color: o.color }], f.x + indent - size * 0.85, f.y + size * 0.98));
      label.end();
      el = (this.doc as any).struct('LBody');
      item.add(el);
    } else {
      el = (this.doc as any).struct(o.tag ?? 'P');
      (this.parent ?? this.root).add(el);
    }
    lines.forEach((l, i) => {
      // Two lines stay together at the top of a page as well.
      const left = lines.length - i;
      if (i > 0) this.room(left === 2 ? 2 * h : h);
      this.doc.switchToPage(f.page);
      const free = f.width - indent - l.width;
      const x = f.x + indent + (o.align === 'center' ? free / 2 : o.align === 'right' ? free : 0);
      this.segments(el, l.pieces, x, f.y + size * 0.98);
      if (i === 0 && o.right) this.segments(el, this.pieces({ text: o.right }, size, o.color ?? INK), f.x + f.width - rightWidth, f.y + size * 0.98);
      f.y += h;
    });
    el.end();
    item?.end();
    f.y += o.after ?? 0;
  }
  private segments(el: any, ps: Piece[], x: number, y: number) {
    for (const p of ps) {
      const at = x;
      if (p.link) {
        const a = (this.doc as any).struct('Link', { alt: p.link });
        el.add(a);
        a.add(() => {
          this.draw([p], at, y);
          (this.doc as any).link(at, y - p.size * 0.95, p.width, p.size * 1.25, p.link, { structParent: a, Contents: new String(p.link) });
        });
        a.end();
      } else el.add(() => this.draw([p], at, y));
      x += p.width;
    }
  }
  /**
   * Hindi and Gujarati signs are stored in the order they are drawn, "ि" before its consonant. The real text is written beside
   * them, for readers and for copy and paste. It has to stand right around the text block, or readers find it in the wrong place.
   */
  private withRealText(text: string, write: () => void) {
    const doc = this.doc as any;
    const add = doc.addContent;
    const hex = [...Array(text.length).keys()].map((i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('');
    doc.addContent = (c: string) => {
      if (c === 'BT') add.call(doc, `/Span << /ActualText <feff${hex}> >> BDC`);
      add.call(doc, c);
      if (c === 'ET') add.call(doc, 'EMC');
      return doc;
    };
    try {
      write();
    } finally {
      delete doc.addContent;
    }
  }
  private draw(ps: Piece[], x: number, y: number) {
    for (const p of ps) {
      const write = () => this.doc.font(p.font).fontSize(p.size).fillColor(p.color ?? INK).text(p.text, x, y, { lineBreak: false, baseline: 'alphabetic', features: featuresOf(p.font) } as any);
      if (/^(devanagari|gujarati)/.test(p.font)) this.withRealText(p.text, write);
      else write();
      x += p.width;
    }
  }

  async finish(numbers = false): Promise<PdfResult> {
    if (numbers && this.count > 1)
      for (let i = 0; i < this.count; i++) {
        this.doc.switchToPage(i);
        const t = `${i + 1} / ${this.count}`;
        (this.doc as any).markContent('Artifact', { type: 'Pagination' });
        this.draw(this.pieces({ text: t }, 8, SOFT), this.pageWidth / 2 - this.widthOfText(t, 8) / 2, this.pageHeight - 16);
        (this.doc as any).endMarkedContent();
      }
    this.root.end();
    this.doc.end();
    return { buf: await this.done, pages: this.count, missing: [...this.fonts.missing] };
  }
}

const tint = (hex: string, k: number) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k).toString(16).padStart(2, '0')).join('')}`;

/** Contact details with a line between them. None is cut, and no line ends with a loose separator. */
function contactLines(w: Writer, contacts: ResumeContact[], size: number, width: number, color?: string): Run[][] {
  const sep = '  |  ';
  const out: Run[][] = [];
  let used = Infinity;
  for (const c of contacts) {
    const need = w.widthOfText(c.text, size);
    const more = need + w.widthOfText(sep, size);
    if (used + more > width) (out.push([]), (used = need));
    else (out[out.length - 1]!.push({ text: sep, color }), (used += more));
    out[out.length - 1]!.push({ text: c.text, link: c.url, color });
  }
  return out;
}

type Entry = ResumeEntry & { subtitle?: string | null; bullets?: string[]; detail?: string | null };

export async function renderResume(r: ResumeDocument, look: Look = resolveLook(), images: RenderImages = {}): Promise<PdfResult> {
  const language = r.meta?.language ?? 'en-GB';
  const H = resumeHeadings(language);
  const s = look.size;
  const w = new Writer({ title: `${r.name} Resume`, author: r.name, language, font: look.font, pageSize: look.pageSize, margin: look.margin, spacing: look.spacing, size: s });
  const m = look.margin;
  const two = look.side.length > 0;
  const photo = look.photo ? images.photo : null;
  const contacts: ResumeContact[] = r.contacts ?? r.contact.map((text) => ({ kind: 'other', text }));

  // ---------- top ----------
  const band = look.header === 'band';
  const light = '#ffffff';
  const f = w.flow;
  const pic = photo ? (band ? 76 : 84) : 0;
  const align = look.header === 'center' ? 'center' : 'left';
  const sideContact = look.side.includes('contact');
  const headWidth = (two && look.sideOn === 'right' ? f.width - Math.round((w.pageWidth - 2 * m) * 0.31) - 22 : f.width) - (pic && !two ? pic + 16 : 0);
  const topRuns: Array<[Run[], ParaOptions]> = [
    [[{ text: r.name, bold: true, color: band ? light : INK }], { size: look.nameSize, tag: 'H1', align, gap: 0.95 }],
    ...(r.headline ? ([[[{ text: r.headline, bold: !band, color: band ? light : look.accent }], { size: s * 1.16, align, after: 1.5 }]] as Array<[Run[], ParaOptions]>) : []),
    ...(contacts.length && !sideContact ? contactLines(w, contacts, s * 0.95, (band ? f.width - (pic ? pic + 16 : 0) : headWidth), band ? light : SOFT).map((runs): [Run[], ParaOptions] => [runs, { size: s * 0.95, align }]) : []),
  ];

  const sideWidth = two ? Math.round((w.pageWidth - 2 * m) * 0.31) : 0;
  const gutter = 22;
  const leftSide = two && look.sideOn === 'left';
  const paintSide = () => {
    if (!two) return;
    const x = leftSide ? 0 : w.pageWidth - m - sideWidth - gutter / 2;
    w.doc.save();
    (w.doc as any).markContent('Artifact', { type: 'Layout' });
    w.doc.rect(x, 0, m + sideWidth + gutter / 2, w.pageHeight).fill(tint(look.accent, 0.07));
    (w.doc as any).endMarkedContent();
    w.doc.restore();
  };
  w.onPage = paintSide;
  paintSide();
  if (leftSide) Object.assign(f, { x: m + sideWidth + gutter, width: w.pageWidth - 2 * m - sideWidth - gutter });
  else if (two && !band) f.width = w.pageWidth - 2 * m - sideWidth - gutter;

  const full = f.width;
  if (pic && (band || !two)) f.width -= pic + 16;
  if (band) {
    f.y = m * 0.75;
    const h = Math.max(topRuns.reduce((n, [runs, o]) => n + w.measure(runs, o), 0), pic) + m * 1.3;
    w.decor(() => w.doc.rect(0, 0, w.pageWidth, h).fill(look.accent));
    if (photo) w.picture(photo, w.pageWidth - m - pic, (h - pic) / 2, pic, pic, `Photo of ${r.name}`, true);
    for (const [runs, o] of topRuns) w.para(runs, o);
    f.y = h + 6;
  } else {
    if (photo && !two) w.picture(photo, w.pageWidth - m - pic, m, pic, pic, `Photo of ${r.name}`, true);
    for (const [runs, o] of topRuns) w.para(runs, o);
    if (photo && !two) f.y = Math.max(f.y, m + pic);
  }
  f.width = two && band && !leftSide ? full - sideWidth - gutter : full;
  const below = f.y;

  // ---------- sections ----------
  let narrow = false;
  const heading = (text: string, keep: number) => {
    const size = s * (look.heading === 'plain' ? 1.18 : 1.12);
    const caps = look.heading === 'caps' || look.heading === 'rule';
    const label = caps ? text.toLocaleUpperCase(language) : text;
    const F = w.flow;
    if (F.y > F.top) F.y += s * 1.05;
    const own = w.measure([{ text: label, bold: true }], { size, after: look.heading === 'rule' ? 5 : 3 });
    w.room(own + keep + 1);
    if (look.heading === 'box') w.decor(() => w.doc.rect(F.x - 5, F.y - 2, F.width + 10, size * 1.45).fill(tint(look.accent, 0.12)));
    if (look.heading === 'bar') w.decor(() => w.doc.rect(F.x, F.y + 1, 3, size * 1.05).fill(look.accent));
    w.para([{ text: label, bold: true, color: look.accent }], { size, tag: 'H2', indent: look.heading === 'bar' ? 9 : 0, after: look.heading === 'rule' ? 1 : 3 });
    if (look.heading === 'rule') {
      const y = F.y;
      w.decor(() => w.doc.moveTo(F.x, y).lineTo(F.x + F.width, y).lineWidth(0.7).strokeColor(tint(look.accent, 0.45)).stroke());
      F.y += 4;
    }
  };
  const bulletOptions = (last: boolean): ParaOptions => ({ indent: s * 1.15, mark: '•', after: last ? 2 : 1.4 });
  const bullets = (xs: string[], tail = 0) => {
    if (!xs.length) return;
    const last = w.measure([{ text: xs[xs.length - 1]! }], bulletOptions(true));
    w.startList();
    // The last line never goes to the next page alone, and takes along what stands under it.
    xs.forEach((b, i) => w.para([{ text: b }], { ...bulletOptions(i === xs.length - 1), keep: i === xs.length - 1 ? tail : i === xs.length - 2 && last < s * 4 ? last + tail : 0 }));
    w.endList();
  };
  const linkRuns = (e: ResumeEntry): Run[] => (e.links ?? []).flatMap((l, i): Run[] => [...(i ? [{ text: '  |  ', color: SOFT }] : []), { text: `${l.label}: `, color: SOFT }, { text: l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), link: l.url, color: look.accent }]);
  /** How high an entry is, with everything that belongs to it. */
  const heightOf = (e: Entry) => {
    const org = [e.organization ?? e.subtitle, e.location].filter(Boolean).join(', ');
    const details = (e.details ?? []).map((d): Run[] => [{ text: `${d.label}: `, bold: true }, { text: d.text }]);
    const tail = [...details, ...(e.links?.length ? [linkRuns(e)] : [])].reduce((n, x) => n + w.measure(x, { after: 1 }), 0);
    const texts = [e.intro, e.detail].reduce((n, t) => n + (t ? w.measure([{ text: t }], { after: 1.5 }) : 0), 0) + (e.bullets ?? []).reduce((n, b) => n + w.measure([{ text: b }], bulletOptions(false)), 0);
    const stacked = look.entry === 'stacked' || narrow;
    // The title, and under it the company, measured as they are written below.
    const company = stacked && org ? w.measure([{ text: org }], { after: 1.5 }) : 0;
    const head = w.measure([{ text: e.title, bold: true }, ...(org && !stacked ? [{ text: `, ${org}` }] : [])], { size: s * (stacked && !narrow ? 1.04 : 1), right: narrow ? undefined : (e.dates ?? undefined), after: stacked ? 0 : 1.5 }) + company + (narrow && e.dates ? w.measure([{ text: e.dates }], { after: 1.5 }) : 0);
    return { org, details, tail, stacked, company, head, whole: head + texts + tail };
  };
  /** A short entry stays on one page. */
  const SHORT = s * 11;
  /** Title, company, place and dates, in one line or two. */
  const entry = (e: Entry, i: number) => {
    const { org, details, tail, stacked, company, whole } = heightOf(e);
    const before = i ? s * 0.55 : 0;
    const next = e.intro ?? e.detail ?? e.bullets?.[0];
    const keep = next ? w.measure([{ text: next }], { indent: s * 1.15 }, 2) : 0;
    if (whole < SHORT) w.room(before + whole);
    if (stacked) {
      w.para([{ text: e.title, bold: true }], { tag: 'H3', before, right: narrow ? undefined : (e.dates ?? undefined), keep: keep + company, size: s * (narrow ? 1 : 1.04) });
      if (org) w.para([{ text: org, color: SOFT }], { after: 1.5, keep });
      if (narrow && e.dates) w.para([{ text: e.dates, color: SOFT }], { after: 1.5 });
    } else w.para([{ text: e.title, bold: true }, ...(org ? [{ text: `, ${org}` }] : [])], { tag: 'H3', before, right: e.dates ?? undefined, keep, after: 1.5 });
    if (e.intro) w.para([{ text: e.intro }], { after: 1.5 });
    if (e.detail) w.para([{ text: e.detail }], { after: 1.5 });
    const img = look.pictures && e.picture ? images.pictures?.[e.picture] : null;
    if (img && !narrow) {
      const h = Math.min(150, w.flow.width * 0.3);
      w.room(h + 6);
      w.picture(img, w.flow.x, w.flow.y + 2, h * 1.6, h, `Picture of ${e.title}`);
      w.flow.y += h + 8;
    }
    bullets(e.bullets ?? [], tail < s * 6 ? tail : 0);
    for (const d of details) w.para(d, { after: 1 });
    if (e.links?.length) w.para(linkRuns(e), { after: 1 });
  };
  /** Room for the start of the first entry, so that a heading never stands alone at the foot of a page. */
  const startOf = (e: Entry) => {
    const { whole, head } = heightOf(e);
    const next = e.intro ?? e.detail ?? e.bullets?.[0];
    return whole < SHORT ? whole : head + (next ? w.measure([{ text: next }], { indent: s * 1.15 }, 2) : 0);
  };
  const section = (key: string) => {
    if (look.breakBefore.includes(key) && !narrow && w.flow.y > w.flow.top + 1) w.nextPage();
    if (key === 'contact') {
      if (!contacts.length) return;
      heading(language.startsWith('de') ? 'Kontakt' : language.startsWith('es') ? 'Contacto' : 'Contact', s * 2);
      for (const c of contacts) w.para([{ text: c.text, link: c.url }], { after: 2, size: s * 0.95 });
    } else if (key === 'summary' && r.summary) {
      const ps = r.summary.split(/\n+/).filter((x) => x.trim());
      heading(r.meta?.objective ? H.objective : H.summary, w.measure([{ text: ps[0]! }], {}, 2));
      ps.forEach((t) => w.para([{ text: t }], { after: 2 }));
    } else if (key === 'skills' && r.skills.length) {
      heading(H.skills, s * 2.5);
      for (const g of r.skills)
        if (narrow) {
          w.para([{ text: g.category, bold: true }], { before: 3, keep: s });
          w.para([{ text: g.items.join(', ') }], { after: 2 });
        } else w.para([{ text: `${g.category}: `, bold: true }, { text: g.items.join(', ') }], { after: 1.5 });
    } else if (key === 'experience' && r.experience.length) {
      heading(H.experience, startOf(r.experience[0]!));
      r.experience.forEach(entry);
    } else if (key === 'projects' && r.projects.length) {
      heading(H.projects, startOf(r.projects[0]!));
      r.projects.forEach(entry);
    } else if (key === 'education' && r.education.length) {
      heading(H.education, startOf(r.education[0]!));
      r.education.forEach(entry);
    } else if (key === 'certifications' && r.certifications.length) {
      heading(H.certifications, startOf(r.certifications[0]!));
      r.certifications.forEach(entry);
    } else {
      const x = r.extras?.find((g) => g.kind === key);
      if (!x?.items.length) return;
      const inLine = ['language', 'interest'].includes(key);
      heading(H[x.kind], inLine ? s * 2.5 : startOf(x.items[0]!));
      // Short things such as languages stand in one line: "Welsh (native), French (B2)".
      if (inLine) {
        const each = x.items.map((i) => (i.detail ? `${i.title} (${i.detail})` : i.title));
        if (narrow) each.forEach((t) => w.para([{ text: t }], { after: 1.5 }));
        else w.para([{ text: each.join(', ') }], { after: 2 });
      } else x.items.forEach(entry);
    }
  };
  const order: string[] = sectionOrder(r, look.order);
  const main = order.filter((k) => !look.side.includes(k));
  main.forEach(section);

  if (two) {
    const from = band ? below : m;
    w.flow = { x: leftSide ? m : w.pageWidth - m - sideWidth, width: sideWidth, y: from, page: 0, top: m, bottom: w.pageHeight - m };
    narrow = true;
    if (photo && !band) {
      w.picture(photo, w.flow.x + (sideWidth - pic) / 2, w.flow.y, pic, pic, `Photo of ${r.name}`, true);
      w.flow.y += pic + 10;
    }
    if (sideContact) section('contact');
    order.filter((k) => look.side.includes(k)).forEach(section);
  }
  return w.finish(look.pageNumbers);
}

export interface LetterDocument { name: string; contact: string[]; contacts?: ResumeContact[]; date: string; recipient?: string | null; subject?: string | null; body: string; language?: string | null }
export async function renderLetter(l: LetterDocument, o: { font?: FontKey; accent?: string; pageSize?: 'A4' | 'LETTER' } = {}): Promise<PdfResult> {
  const w = new Writer({ title: `${l.name} Cover Letter`, author: l.name, language: l.language ?? 'en-GB', font: o.font ?? 'carlito', pageSize: o.pageSize ?? 'A4', margin: 64, spacing: 1.12, size: 11 });
  const contacts: ResumeContact[] = l.contacts ?? l.contact.map((text) => ({ kind: 'other', text }));
  w.para([{ text: l.name, bold: true, color: o.accent }], { size: 17, tag: 'H1' });
  contactLines(w, contacts, 9.8, w.flow.width, SOFT).forEach((runs) => w.para(runs, { size: 9.8 }));
  w.flow.y += 18;
  w.para([{ text: l.date }], { after: 10 });
  if (l.recipient) for (const x of l.recipient.split('\n')) w.para([{ text: x }]);
  if (l.subject) w.para([{ text: l.subject, bold: true }], { before: 10 });
  w.flow.y += 8;
  for (const p of l.body.split(/\n\s*\n/)) {
    p.trim().split('\n').forEach((x) => w.para([{ text: x }]));
    w.flow.y += 8;
  }
  return w.finish();
}
export { Writer };
