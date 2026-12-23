/**
 * Reads a finished file the way a program at an employer may do it, and compares it with what should stand there. The same
 * reading is used for files made here and for files made elsewhere. What a file says is data; nothing in it is followed.
 */
import { strFromU8, unzipSync } from 'fflate';
import { CORE_SECTIONS, resumeHeadings, sectionOrder, type ResumeDocument } from '@careeros/shared';

export interface ReadLine { text: string; page: number; x: number; y: number; /** Points. */ size: number; heading?: number; bullet?: boolean }
export interface ReadFile {
  kind: 'pdf' | 'docx';
  /** Null when the format does not say it: Word breaks pages when it opens the file. */
  pages: number | null;
  text: string;
  lines: ReadLine[];
  links: string[];
  images: number;
  tables: number;
  textBoxes: number;
  columns: number;
  /** Text in the header or footer of the page. */
  margins: string[];
  fonts: string[];
  /** Fonts the reader has to bring along, because the file does not hold them. */
  missingFonts: string[];
  language: string | null;
  /** The file tells what is a heading and what is a list. */
  structured: boolean;
  smallest: number | null;
  /** Texts that lie on each other, and texts outside the page. */
  overlaps: string[];
  cutOff: string[];
}
const DATE_ONLY = /^[\p{L}.]*\s?\d{0,2}[/.]?\s?(19|20)\d{2}(\s*[-–—]\s*[\p{L}. ']*\s?\d{0,2}[/.]?\s?((19|20)\d{2})?)?$|^\d+\s*\/\s*\d+$/u;
export const MAX_READ_PAGES = 40;

export async function readPdf(buf: Buffer): Promise<ReadFile> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const unpdf: any = require('unpdf');
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(buf), { fontExtraProperties: true });
  const { OPS } = await unpdf.getResolvedPDFJS();
  const lines: ReadLine[] = [];
  const links: string[] = [];
  const fonts = new Set<string>();
  const missingFonts = new Set<string>();
  let images = 0;
  let columns = 1;
  let structured = false;
  const margins: string[] = [];
  const overlaps: string[] = [];
  const cutOff: string[] = [];
  const segments: Array<{ page: number; x: number; y: number; text: string }> = [];
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_READ_PAGES); n++) {
      const page = await pdf.getPage(n);
      const { height, width } = page.getViewport({ scale: 1 });
      const boxes: Array<{ x: number; end: number; y: number; size: number; text: string }> = [];
      const ops = await page.getOperatorList();
      images += ops.fnArray.filter((f: number) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageXObjectRepeat).length;
      for (const a of await page.getAnnotations()) if (a.subtype === 'Link' && (a.url || a.unsafeUrl)) links.push(a.url ?? a.unsafeUrl);
      const content = await page.getTextContent();
      for (const name of new Set<string>(content.items.map((i: any) => i.fontName).filter(Boolean))) {
        const f = page.commonObjs.has(name) ? page.commonObjs.get(name) : null;
        const label = String(f?.name ?? name).replace(/^[A-Z]{6}\+/, '');
        fonts.add(label);
        if (f?.missingFile) missingFonts.add(label);
      }
      let last: (ReadLine & { end: number }) | null = null;
      for (const i of content.items as Array<{ str: string; transform: number[]; width: number; height: number; hasEOL: boolean }>) {
        if (!i.str) continue;
        const size = Math.hypot(i.transform[2]!, i.transform[3]!) || i.height;
        const [x, y] = [i.transform[4]!, height - i.transform[5]!];
        if (i.str.trim() && Math.abs(i.transform[1]!) < 0.01) {
          const box = { x, end: x + i.width, y, size, text: i.str };
          if (x < -1 || box.end > width + 1 || y > height + 1 || y - size < -2) cutOff.push(i.str);
          const hit = boxes.find((b) => Math.abs(b.y - y) < Math.min(b.size, size) * 0.6 && Math.min(b.end, box.end) - Math.max(b.x, x) > Math.min(b.size, size) * 0.4);
          if (hit) overlaps.push(`${hit.text} / ${i.str}`);
          boxes.push(box);
        }
        const gap = last ? x - last.end : 0;
        const same = last && Math.abs(last.y - y) < Math.max(2, size * 0.3) && gap > -size;
        if (same && last) {
          if (gap > 18 && i.str.trim()) segments.push({ page: n, x, y, text: i.str });
          last.text += (gap > 18 ? '\t' : gap > size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(i.str) ? ' ' : '') + i.str;
          last.end = x + i.width;
          if (i.str.trim()) last.size = Math.max(last.size, size);
        } else if (i.str.trim()) {
          last = { text: i.str, page: n, x, y, size, end: x + i.width };
          lines.push(last);
          segments.push({ page: n, x, y, text: i.str });
        }
      }
      const tree = await page.getStructTree().catch(() => null);
      if (JSON.stringify(tree ?? '').includes('"H')) structured = true;
      const left = Math.min(...segments.filter((s) => s.page === n).map((s) => s.x));
      // A second column: several texts, not only dates, that begin at the same place in the middle, beside other text.
      const on = segments.filter((s) => s.page === n && !DATE_ONLY.test(s.text.trim()));
      const groups = new Map<number, typeof on>();
      for (const s of on) if (s.x - left > 120) groups.set(Math.round(s.x / 4), [...(groups.get(Math.round(s.x / 4)) ?? []), s]);
      const beside = (g: typeof on) => g.filter((s) => on.some((o) => o.x < s.x - 100 && Math.abs(o.y - s.y) < 14)).length;
      if ([...groups.values()].some((g) => g.length >= 4 && beside(g) >= 3)) columns = 2;
    }
    const meta = await pdf.getMetadata().catch(() => null);
    const mark = await pdf.getMarkInfo().catch(() => null);
    for (const l of lines) (l.text = l.text.replace(/[ \u00a0]+/g, ' ').trim()), delete (l as any).end;
    // The same line at the same height on every page belongs to the page, not to the text.
    if (pdf.numPages > 1) {
      const at = new Map<string, Set<number>>();
      for (const l of lines) at.set(`${Math.round(l.y)}:${l.text.replace(/\d+/g, '#')}`, (at.get(`${Math.round(l.y)}:${l.text.replace(/\d+/g, '#')}`) ?? new Set()).add(l.page));
      for (const [k, on] of at) if (on.size === Math.min(pdf.numPages, MAX_READ_PAGES)) margins.push(k.slice(k.indexOf(':') + 1));
    }
    const sizes = lines.filter((l) => l.text.length > 12).map((l) => l.size);
    return { kind: 'pdf', pages: pdf.numPages, text: lines.map((l) => l.text).join('\n'), lines, links, images, tables: 0, textBoxes: 0, columns, margins, fonts: [...fonts], missingFonts: [...missingFonts], language: meta?.info?.Language ?? null, structured: structured && !!(mark instanceof Map ? mark.get('Marked') : mark?.Marked), smallest: sizes.length ? Math.round(Math.min(...sizes) * 10) / 10 : null, overlaps, cutOff };
  } finally {
    await pdf.destroy?.();
  }
}

const MAX_UNPACKED = 40 * 1024 * 1024;
const unescape = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))) : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()]!));
const attr = (xml: string, name: string) => xml.match(new RegExp(`${name}="([^"]*)"`))?.[1];
const paragraphText = (xml: string) => unescape([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?: [^>]*)?\/>/g)].map((m) => m[1] ?? (m[2] === 'tab' ? '\t' : '\n')).join(''));

export async function readDocx(buf: Buffer): Promise<ReadFile> {
  let total = 0;
  const zip = unzipSync(new Uint8Array(buf), {
    filter: (f) => {
      if (!/\.(xml|rels)$/.test(f.name)) return false;
      if ((total += f.originalSize) > MAX_UNPACKED) throw new Error('This Word file is far larger inside than outside and was not opened.');
      return true;
    },
  });
  const part = (n: string) => (zip[n] ? strFromU8(zip[n]!) : '');
  const body = part('word/document.xml');
  if (!body) throw new Error('This is not a Word file.');
  const styles = part('word/styles.xml');
  const level = new Map<string, number>();
  const sizeOf = new Map<string, number>();
  for (const s of styles.split(/<w:style /).slice(1)) {
    const id = attr(s, 'w:styleId');
    const name = s.match(/<w:name w:val="([^"]*)"/)?.[1] ?? '';
    const h = /^title$/i.test(name) ? 0 : Number(name.match(/^heading (\d)/i)?.[1] ?? NaN);
    if (id && !Number.isNaN(h)) level.set(id, h);
    const z = s.match(/<w:sz w:val="(\d+)"/)?.[1];
    if (id && z) sizeOf.set(id, Number(z) / 2);
  }
  const base = Number(styles.match(/<w:docDefaults>[\s\S]*?<w:sz w:val="(\d+)"/)?.[1] ?? 20) / 2;
  const lines = body.split(/<w:p[ >]/).slice(1).flatMap((p): ReadLine[] => {
    const text = paragraphText(p).replace(/[ \u00a0]+/g, ' ').trim();
    if (!text) return [];
    const style = p.match(/<w:pStyle w:val="([^"]*)"/)?.[1] ?? '';
    const run = p.match(/<w:r[ >][\s\S]*?<w:sz w:val="(\d+)"/)?.[1];
    return [{ text, page: 1, x: 0, y: 0, size: run ? Number(run) / 2 : (sizeOf.get(style) ?? base), ...(level.has(style) ? { heading: level.get(style) } : {}), ...(/<w:numPr>/.test(p) ? { bullet: true } : {}) }];
  });
  const rels = part('word/_rels/document.xml.rels');
  const links = [...rels.matchAll(/<Relationship [^>]*>/g)].filter((m) => /hyperlink"/.test(m[0])).map((m) => unescape(attr(m[0], 'Target') ?? ''));
  for (const m of body.matchAll(/HYPERLINK\s+(?:&quot;|")([^"&]+)/g)) links.push(m[1]!);
  const margins = Object.keys(zip).filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).map((n) => paragraphText(part(n)).trim()).filter(Boolean);
  const fonts = new Set([...`${styles}${body}`.matchAll(/<w:rFonts [^>]*w:ascii="([^"]*)"/g)].map((m) => unescape(m[1]!)));
  const sizes = lines.filter((l) => l.text.length > 12).map((l) => l.size);
  return {
    kind: 'docx', pages: null, text: lines.map((l) => l.text).join('\n'), lines, links, images: (body.match(/<a:blip |<v:imagedata /g) ?? []).length, tables: (body.match(/<w:tbl>/g) ?? []).length,
    // Word writes a text box twice, once for old versions.
    textBoxes: (body.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '').match(/<w:txbxContent>/g) ?? []).length,
    columns: Math.max(1, ...[...body.matchAll(/<w:cols [^>]*w:num="(\d+)"/g)].map((m) => Number(m[1]))), margins, fonts: [...fonts], missingFonts: [],
    language: styles.match(/<w:lang [^>]*w:val="([^"]*)"/)?.[1] ?? null, structured: lines.some((l) => l.heading), smallest: sizes.length ? Math.min(...sizes) : null, overlaps: [], cutOff: [],
  };
}
export const readBack = (buf: Buffer, kind: 'pdf' | 'docx') => (kind === 'pdf' ? readPdf(buf) : readDocx(buf));

// ---------- Compare ----------

/**
 * Text without spaces and line ends, to find a line again wherever it was broken. In Hindi and Gujarati a PDF stores signs in the
 * order they are drawn, and some join into one, so for these scripts only the consonants are compared.
 */
export const squash = (s: string) => s.normalize('NFKC').replace(/[\s\u00ad\u200b-\u200d\u2060\ufeff]+/g, '').replace(/[\u2010\u2011\u2212]/g, '-').replace(/[\u0900-\u097f\u0a80-\u0aff]+/g, (w) => w.replace(/\p{M}/gu, '')).toLowerCase();

export interface Piece { what: string; section: string; text: string }
/** Every text of a resume in the order it should be read. */
export function piecesOf(r: ResumeDocument, order?: readonly string[], side: readonly string[] = []): Piece[] {
  const H = resumeHeadings(r.meta?.language);
  const out: Piece[] = [{ what: 'name', section: 'personal', text: r.name }];
  const add = (section: string, what: string, text?: string | null) => text?.trim() && out.push({ section, what, text });
  add('personal', 'headline', r.headline);
  const contact = () => r.contact.forEach((c, i) => add('personal', r.contacts?.[i]?.kind ?? 'contact', c));
  if (!side.includes('contact')) contact();
  const section = (key: string) => {
    add(key, 'heading', key === 'summary' && r.meta?.objective ? H.objective : (H as any)[key]);
    if (key === 'summary') r.summary!.split(/\n+/).forEach((t) => add(key, 'text', t));
    else if (key === 'skills') r.skills.forEach((g) => (add(key, 'group', g.category), g.items.forEach((s) => add(key, 'skill', s))));
    else {
      const items: any[] = (CORE_SECTIONS as readonly string[]).includes(key) ? (r as any)[key] : r.extras!.find((x) => x.kind === key)!.items;
      for (const e of items) {
        add(key, 'title', e.title);
        const short = key === 'language' || key === 'interest';
        if (short) {
          add(key, 'detail', e.detail);
          continue;
        }
        for (const w of [['organization', e.organization ?? e.subtitle], ['place', e.location], ['dates', e.dates], ['text', e.intro], ['detail', e.detail]] as const) add(key, w[0], w[1]);
        (e.bullets ?? []).forEach((b: string) => add(key, 'line', b));
        (e.details ?? []).forEach((d: any) => (add(key, 'detail', d.label), add(key, 'detail', d.text)));
        (e.links ?? []).forEach((l: any) => add(key, 'link', l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')));
      }
    }
  };
  const all = sectionOrder(r, order);
  all.filter((k) => !side.includes(k)).forEach(section);
  if (side.includes('contact')) contact();
  all.filter((k) => side.includes(k)).forEach(section);
  return out;
}

export interface Comparison { missing: Piece[]; outOfOrder: Piece[]; missingLinks: string[] }
/** Looks for every piece behind the one before it. Dates stand beside the title and may be read before or after the company. */
export function compareFile(r: ResumeDocument, f: ReadFile, order?: readonly string[], side: readonly string[] = []): Comparison {
  const hay = squash(f.text);
  const missing: Piece[] = [];
  const outOfOrder: Piece[] = [];
  let at = 0;
  let title = 0;
  for (const p of piecesOf(r, order, side)) {
    const needle = squash(p.text);
    if (!needle) continue;
    const loose = ['organization', 'place', 'dates'].includes(p.what);
    const i = hay.indexOf(needle, loose ? title : at);
    if (i >= 0) {
      if (p.what === 'title') title = i;
      at = loose ? Math.max(at, i + needle.length) : i + needle.length;
    } else (hay.includes(needle) ? outOfOrder : missing).push(p);
  }
  const plain = (u: string) => u.replace(/\/$/, '');
  const want = [...(r.contacts ?? []).map((c) => c.url), ...[...r.experience, ...r.projects, ...r.education, ...r.certifications, ...(r.extras ?? []).filter((x) => !['language', 'interest'].includes(x.kind)).flatMap((x) => x.items)].flatMap((e) => (e.links ?? []).map((l) => l.url))].filter((u): u is string => !!u);
  const have = new Set(f.links.map(plain));
  return { missing, outOfOrder, missingLinks: want.filter((u) => !have.has(plain(u))) };
}
