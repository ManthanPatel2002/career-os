/**
 * The first two parts of the check: can a program read this file, and is its layout safe. For a resume made here the file is
 * compared with what should stand in it. For a file made elsewhere only what the file itself shows can be said.
 */
import { checkItem, findingKey, resumeHeadings, shorten, STEP_OF, type CheckFinding, type CheckItem, type ParsedResume, type ResumeDocument } from '@careeros/shared';
import { compareFile, squash, type Piece, type ReadFile } from './read-back';
import { contrast, templateOf, type Look } from './templates';

const NAME = { pdf: 'PDF', docx: 'Word file' } as const;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const PHONE = /\+?\d[\d\s()./-]{6,}\d/;
/** Signs that a missing font or a broken encoding leaves behind. */
const WRONG = /[\ufffd\u25a1\ue000-\uf8ff]|\(cid:\d+\)|Ã[\u0080-\u00bf]|â€/;
const INDIC = /[\u0900-\u0dff]/;
/** Scripts that are written from right to left. */
const RTL = /[\u0590-\u08ff]/;
const FONTS = /arial|arimo|calibri|carlito|times|tinos|helvetica|liberation|georgia|garamond|cambria|caladea|verdana|tahoma|trebuchet|book ?antiqua|palatino|noto|dejavu|open ?sans|roboto|lato|source|segoe|aptos|inter\b|gill|century|computer modern|^cm|^lm|symbol|wingdings|mono|courier/i;
const DATES: Array<[string, RegExp]> = [['“Jan 2024”', /\b[\p{L}]{3,}\.? (19|20)\d{2}\b/gu], ['“01/2024”', /\b(0?[1-9]|1[0-2])[/.](19|20)\d{2}\b/g], ['“2024-01”', /\b(19|20)\d{2}-(0[1-9]|1[0-2])\b/g]];
const MONTH = /^(jan|feb|m[aä]r|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz]|ene|abr|ago|dic|f[eé]v|avr|juin|juil|ao[uû]|d[eé]c)/i;
const PLACE: Record<string, CheckFinding['place']> = { personal: { step: 2, section: 'contact' } };
const placeOf = (p: Piece) => PLACE[p.section] ?? { step: STEP_OF[p.section] ?? 4, section: p.section, quote: p.text };

/** How dates are written, most used first. */
export function dateStyles(text: string): Array<{ style: string; n: number }> {
  return DATES.map(([style, re], i) => ({ style, n: (text.match(re) ?? []).filter((m) => i || MONTH.test(m)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
}
const group = (ps: Piece[], kind: 'pdf' | 'docx', what: string, say: (p: Piece) => string): CheckFinding[] =>
  ps.slice(0, 8).map((p) => ({ key: findingKey(what, kind, p.section, p.text.slice(0, 40)), text: `${NAME[kind]}: ${say(p)}`, place: placeOf(p) }));

export interface OwnFile { read: ReadFile; /** Signs no font could write. */ missing?: string[] }
/** A resume made here: both files, compared with the text. */
export function checkOwnFiles(d: ResumeDocument, look: Look, files: OwnFile[], opts: { academic?: boolean } = {}): CheckItem[] {
  const all = files.map((f) => ({ ...f, kind: f.read.kind, cmp: compareFile(d, f.read, look.order, look.side) }));
  const first = templateOf(look.template).ats === 'first' && !look.side.length;
  const each = (fn: (f: (typeof all)[number]) => CheckFinding[]) => all.flatMap(fn);
  const lost = (test: (p: Piece) => boolean) => (f: (typeof all)[number]) => group(f.cmp.missing.filter(test), f.kind, 'missing', (p) => `“${shorten(p.text, 70)}” was not found when the file was read.`);
  const is = (...w: string[]) => (p: Piece) => w.includes(p.what);
  const contact = is('name', 'email', 'phone');
  const text = JSON.stringify(d);
  const reading: CheckItem[] = [
    checkItem('reading', 'text', 'The text can be selected, it is not only a picture', 4, 'bad', each((f) => (f.read.text.replace(/\s/g, '').length < 50 ? [{ key: findingKey('text', f.kind), text: `${NAME[f.kind]}: hardly any text was found.` }] : []))),
    checkItem('reading', 'complete', 'Nothing is missing in the files', 4, 'bad', each(lost((p) => !contact(p) && !is('heading', 'dates', 'line')(p)))),
    checkItem('reading', 'order', 'The text is read in the right order', 3, first ? 'bad' : 'warn', each((f) => group(f.cmp.outOfOrder, f.kind, 'order', (p) => `“${shorten(p.text, 70)}” is read at another place than it stands.`))),
    checkItem('reading', 'sections', 'All sections are found by their heading', 3, 'bad', each(lost(is('heading')))),
    checkItem('reading', 'contact', 'Name, email and phone are found', 4, 'bad', each(lost(contact))),
    checkItem('reading', 'links', 'Links can be opened', 1, 'warn', each((f) => f.cmp.missingLinks.slice(0, 5).map((u) => ({ key: findingKey('link', f.kind, u), text: `${NAME[f.kind]}: the link ${shorten(u, 70)} cannot be opened.` })))),
    checkItem('reading', 'dates', 'Dates are read as they stand', 2, 'bad', each(lost(is('dates')))),
    checkItem('reading', 'lists', 'Lines of lists stay whole', 2, 'bad', [
      ...each(lost(is('line'))),
      ...each((f) => (f.kind === 'docx' && f.read.lines.filter((l) => l.bullet).length < [...d.experience, ...d.projects].reduce((n, e) => n + e.bullets.length, 0) ? [{ key: 'lists:docx', text: 'Word file: some lines are not marked as a list.' }] : [])),
    ]),
    checkItem('reading', 'signs', 'No wrong signs', 3, 'bad', each((f) => [
      ...(f.missing?.length ? [{ key: findingKey('signs', f.kind, 'font'), text: `${NAME[f.kind]}: these signs cannot be written: ${f.missing.slice(0, 12).join(' ')}` }] : []),
      ...(WRONG.test(f.read.text) && !WRONG.test(text) ? [{ key: findingKey('signs', f.kind, 'wrong'), text: `${NAME[f.kind]}: wrong signs were read.` }] : []),
    ])),
  ];
  const script = INDIC.test(text) || RTL.test(text);
  if (script) reading.push(checkItem('reading', 'script', 'Script that some programs read wrongly', 2, 'warn', [{ key: 'script', text: 'This resume uses a script in which some programs change the order of signs. It looks right on the page.', fix: 'For a portal, send a version in Latin letters if you can. The ATS-first label does not count for this text.' }]));
  return [...reading, ...layout(all.map((f) => f.read), {
    headings: [], pages: { max: opts.academic ? 12 : 2 }, dates: d.experience.map((e) => e.dates ?? '').join('\n'), first, visual: templateOf(look.template).ats === 'visual' ? templateOf(look.template).name : null,
    accent: look.accent, size: look.size, contact: d.contact.map(squash).filter((x) => x.length > 5),
  })];
}

interface LayoutInput { headings: CheckFinding[]; pages: { max: number }; dates: string; first: boolean; visual: string | null; accent?: string; size?: number; contact: string[] }
function layout(files: ReadFile[], o: LayoutInput): CheckItem[] {
  const pdf = files.find((f) => f.kind === 'pdf');
  const each = (fn: (f: ReadFile) => CheckFinding[]) => files.flatMap(fn);
  const look = { step: 1, section: 'look' };
  const styles = dateStyles(o.dates);
  const small = (f: ReadFile) => f.smallest !== null && f.smallest < 8.5;
  const tiny = each((f) => (small(f) ? [{ key: findingKey('size', f.kind), text: `${NAME[f.kind]}: the smallest text has ${f.smallest} points. Under 8.5 it is hard to read.`, fix: 'Take a larger text size.', place: look }] : []));
  return [
    checkItem('layout', 'headings', 'Headings that programs know', 2, 'warn', o.headings),
    checkItem('layout', 'columns', 'One column', 3, 'warn', each((f) => (f.columns > 1 ? [{ key: findingKey('columns', f.kind), text: `${NAME[f.kind]}: it has two columns. Some programs mix the lines of both.`, fix: o.visual ? `“${o.visual}” is made for people. Take an ATS-first template for portals.` : 'Use one column for portals.', place: look }] : []))),
    checkItem('layout', 'tables', 'No tables and no text boxes', 3, 'warn', each((f) => (f.tables + f.textBoxes ? [{ key: findingKey('tables', f.kind), text: `${NAME[f.kind]}: ${[f.tables && `${f.tables} ${f.tables === 1 ? 'table' : 'tables'}`, f.textBoxes && `${f.textBoxes} ${f.textBoxes === 1 ? 'text box' : 'text boxes'}`].filter(Boolean).join(' and ')}. Some programs skip or mix this text.`, place: look }] : []))),
    checkItem('layout', 'margins', 'Nothing important in the header or footer', 3, 'bad', each((f) => { const m = squash(f.margins.join(' ')); return EMAIL.test(f.margins.join(' ')) || o.contact.some((c) => m.includes(c)) ? [{ key: findingKey('margins', f.kind), text: `${NAME[f.kind]}: contact details stand in the header or footer. Many programs do not read that.`, fix: 'Put them at the top of the text.', place: look }] : []; })),
    checkItem('layout', 'pictures', 'No pictures that hold content', 1, 'warn', each((f) => (f.images ? [{ key: findingKey('pictures', f.kind), text: `${NAME[f.kind]}: ${f.images === 1 ? 'a picture' : `${f.images} pictures`}. A program cannot read what is in a picture.`, fix: 'A photo is unusual in some countries, for example the UK and the USA.', place: look }] : []))),
    checkItem('layout', 'fonts', 'Common fonts', 1, 'warn', each((f) => f.fonts.filter((x) => x && !FONTS.test(x) && !/^g_d\d+_f\d+$/.test(x)).slice(0, 3).map((x) => ({ key: findingKey('font', f.kind, x), text: `${NAME[f.kind]}: the font “${shorten(x, 40)}” is unusual. Another computer may show another one.`, place: look })))),
    checkItem('layout', 'size', 'Text is large enough', 2, tiny.length && files.some((f) => (f.smallest ?? 9) < 8) ? 'bad' : 'warn', tiny),
    checkItem('layout', 'dates', 'Dates are written the same way', 1, 'warn', styles.length > 1 ? [{ key: 'date-style', text: `Dates are written in ${styles.length} ways: ${styles.map((s) => s.style).join(' and ')}.`, fix: 'Use one of them everywhere.' }] : []),
    checkItem('layout', 'pages', 'Number of pages', 2, 'warn', pdf?.pages && pdf.pages > o.pages.max ? [{ key: 'pages', text: `The PDF has ${pdf.pages} pages. ${o.pages.max === 2 ? 'Two are usual outside universities.' : ''}`.trim(), fix: 'Leave out older or less important entries, or take smaller margins.', place: look }] : []),
    checkItem('layout', 'cut', 'Nothing is cut off or lies on other text', 3, 'bad', each((f) => [...f.cutOff.slice(0, 3).map((t) => ({ key: findingKey('cut', f.kind, t), text: `${NAME[f.kind]}: “${shorten(t, 60)}” goes over the edge of the page.`, place: look })), ...f.overlaps.slice(0, 3).map((t) => ({ key: findingKey('overlap', f.kind, t), text: `${NAME[f.kind]}: texts lie on each other: “${shorten(t, 60)}”.`, place: look }))])),
    checkItem('layout', 'structure', 'Headings and language are marked in the file', 1, 'warn', each((f) => (f.structured ? [] : [{ key: findingKey('structure', f.kind), text: `${NAME[f.kind]}: headings are only larger or bold text. Screen readers and some programs do not see them as headings.`, fix: f.kind === 'docx' ? 'Use the heading styles of Word.' : 'Save the PDF with “tags” or “accessible” switched on.' }]))),
    ...(o.accent && contrast(o.accent) < 4.5 ? [checkItem('layout', 'contrast', 'Colours are easy to read', 1, 'warn', [{ key: 'contrast', text: 'The colour of the headings is too light on white.', place: look }])] : []),
  ];
}

const known = (lang?: string) => new Set(Object.values(resumeHeadings(lang)).map((h) => squash(String(h))));
const HEADINGS = new Set(['en-GB', 'de', 'fr', 'es', 'hi'].flatMap((l) => [...known(l)]));
const USUAL = /^(work |professional |employment )?(experience|history|employment)|education|skills|summary|profile|projects|certificat|berufserfahrung|ausbildung|kenntnisse|exp[eé]rience|formation|comp[eé]tences|experiencia|formaci[oó]n|habilidades/i;

/** A file made elsewhere. What was read from it is all that is known, so it is called "read", not "right". */
export function checkForeignFile(f: ReadFile, p: ParsedResume): CheckItem[] {
  const n = NAME[f.kind];
  const flat = f.text.replace(/\s/g, '');
  const none = flat.length < 50;
  const find = (key: string, ok: unknown, text: string, fix?: string): CheckFinding[] => (ok ? [] : [{ key, text, ...(fix ? { fix } : {}) }]);
  if (none) return [checkItem('reading', 'text', 'The text can be selected, it is not only a picture', 4, 'bad', [{ key: 'text:none', text: `The ${n} holds hardly any text${f.images ? ', only pictures of it' : ''}. A program reads nothing.`, fix: 'Save it again from the program it was written in, or import your details here and make a new file.' }])];
  const heads = f.lines.filter((l) => l.text.length < 45 && (HEADINGS.has(squash(l.text.replace(/:$/, ''))) || USUAL.test(l.text)));
  const roles = p.experiences;
  const bullets = f.lines.filter((l) => l.bullet || /^[•▪◦‣●*–-]\s/.test(l.text)).length;
  const reading = [
    checkItem('reading', 'text', 'The text can be selected, it is not only a picture', 4, 'bad', []),
    checkItem('reading', 'sections', 'Sections are found by their heading', 3, heads.length ? 'warn' : 'bad', find('sections', heads.length >= 2, heads.length ? `Only one known heading was found: “${shorten(heads[0]!.text, 40)}”.` : 'No known heading was found.', 'Use usual words: Work experience, Education, Skills.')),
    checkItem('reading', 'contact', 'Name, email and phone are found', 4, 'bad', [
      ...find('contact:name', p.fullName, 'No name was found at the top.'),
      ...find('contact:email', p.email ?? EMAIL.test(f.text), 'No email address was found.'),
      ...find('contact:phone', p.phone ?? PHONE.test(f.text), 'No phone number was found.'),
    ]),
    checkItem('reading', 'entries', 'Work or education is found', 3, 'bad', find('entries', roles.length + p.education.length + p.projects.length, 'No role, project or education could be read.', 'Write the job title, company and dates in one or two lines, and the points below them.')),
    checkItem('reading', 'dates', 'Dates are found', 2, 'warn', roles.filter((e) => !e.startDate).slice(0, 6).map((e) => ({ key: findingKey('date', e.title), text: `No dates were read for “${shorten(e.title, 60)}”.`, fix: 'Write them like “Mar 2021 – Present”.' }))),
    checkItem('reading', 'lists', 'Lists are kept', 1, 'warn', find('lists', bullets || !roles.length, 'No list was found. Points are easier to read than blocks of text.')),
    checkItem('reading', 'links', 'Links can be opened', 1, 'warn', find('links', f.links.length || !/linkedin\.com|github\.com|https?:\/\//i.test(f.text), 'Addresses stand there only as text and cannot be opened.')),
    checkItem('reading', 'signs', 'No wrong signs', 3, 'bad', find('signs', !WRONG.test(f.text), `Wrong signs were read, for example “${shorten(f.lines.find((l) => WRONG.test(l.text))?.text ?? '', 50)}”.`, 'A font does not hold these letters. Use Arial or Calibri.')),
  ];
  const headless = f.lines.filter((l) => l.heading === 1 || l.heading === 2).filter((l) => l.text.length < 45 && !HEADINGS.has(squash(l.text.replace(/:$/, ''))) && !USUAL.test(l.text)).slice(f.kind === 'docx' ? 1 : 0, 4);
  return [...reading, ...layout([f], { headings: f.kind === 'docx' && heads.length < 2 ? headless.map((l) => ({ key: findingKey('heading', l.text), text: `“${shorten(l.text, 40)}” is not a usual heading.` })) : [], pages: { max: 2 }, dates: f.text, first: false, visual: null, contact: [p.email, p.phone].filter((x): x is string => !!x).map(squash) })];
}
