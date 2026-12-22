import { canonicalSkill, extractSkills, normalizeSkill, skillCategory } from '@careeros/shared';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type DocKind = 'pdf' | 'docx';

/** Detect file type from magic bytes (never trust the extension or client mime type). */
export function sniffDocument(buf: Buffer): DocKind | null {
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    // DOCX is a zip containing word/document.xml
    if (buf.includes(Buffer.from('word/'))) return 'docx';
  }
  return null;
}

export async function extractText(buf: Buffer, kind: DocKind): Promise<{ text: string; pages: number }> {
  if (kind === 'pdf') {
    // unpdf is ESM; Node 22 supports require() of ESM.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const unpdf: any = require('unpdf');
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(buf));
    const { text, totalPages } = await unpdf.extractText(pdf, { mergePages: false });
    return { text: (text as string[]).join('\n\n'), pages: totalPages };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mammoth = require('mammoth') as { extractRawText(i: { buffer: Buffer }): Promise<{ value: string }> };
  const { value } = await mammoth.extractRawText({ buffer: buf });
  return { text: value, pages: 1 };
}

export interface ParsedResume {
  fullName: string | null;
  headline: string | null;
  summary: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  experiences: Array<{ title: string; organization: string | null; location: string | null; startDate: string | null; endDate: string | null; current: boolean; bullets: string[] }>;
  projects: Array<{ title: string; startDate: string | null; endDate: string | null; bullets: string[]; skills: string[] }>;
  education: Array<{ title: string; organization: string | null; startDate: string | null; endDate: string | null; grade: string | null }>;
  skills: Array<{ name: string; category: string | null }>;
  certifications: Array<{ title: string; organization: string | null }>;
  warnings: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Month names with room for typos ("Augest"), but not "Marketing" or "Junior". */
const MONTH = String.raw`\b(?:(?:jan|feb|apr|aug|sep|oct|nov|dec)[a-z]{0,7}|mar(?:ch)?|may|june?|july?)\b`;
const DATE = String.raw`(?:(?:${MONTH}\.?,?\s*)?|\d{1,2}[/.])(?:19|20)\d{2}`;
const DATE_RANGE = new RegExp(String.raw`(${DATE})\s*(?:[-–—]+|to|until)\s*(present|current|now|today|ongoing|till date|${DATE})\s*\)?(?:\s*[|·(].{0,40})?$`, 'i');
const GRADUATED = new RegExp(String.raw`[\s,(|-]*(${DATE})\)?$`, 'i');
const OPEN_END = /present|current|now|today|ongoing|till/i;

/** Tolerant month parsing: handles "03/2021" and typos like "Augest" or "Octomber" by the first three letters. */
export function parseMonth(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  if (OPEN_END.test(t)) return null;
  const y = t.match(/(19|20)\d{2}/)?.[0];
  if (!y) return null;
  const n = Number(t.match(/^(\d{1,2})[/.]/)?.[1]);
  if (n >= 1 && n <= 12) return `${y}-${String(n).padStart(2, '0')}`;
  const m = MONTHS.findIndex((mm) => t.startsWith(mm) || t.includes(` ${mm}`));
  return m >= 0 ? `${y}-${String(m + 1).padStart(2, '0')}` : y;
}

type Section = 'summary' | 'skills' | 'experience' | 'project' | 'education' | 'certification' | 'other';
const SECTIONS: Array<[Section, RegExp]> = [
  ['summary', /^(career |professional |executive )?(summary|profile|objective)$|^about( me)?$/],
  ['skills', /^(technical |key |core |professional |soft )?(skills|competencies)( (and|&) (tools|technologies|competencies|expertise))?$|^(technologies|tools|tech stack|areas of expertise)$/],
  ['experience', /^(work|professional|relevant|career|clinical|teaching)? ?(experience|history)$|^employment( history)?$|^internships?$/],
  ['project', /^(relevant|personal|key|academic|selected|side|major)? ?projects$/],
  ['education', /^education( (and|&) (training|qualifications))?$|^(academic|educational) (background|qualifications?|history)$|^qualifications$/],
  ['certification', /^(professional )?(certifications?|certificates|licen[cs]es)( (and|&) (certifications?|licen[cs]es|training|courses))?$|^courses$/],
  ['other', /^(achievements|awards|honou?rs)( (and|&) (awards|honou?rs|achievements))?$|^(spoken )?languages( known)?$|^(hobbies|interests)( (and|&) (hobbies|interests))?$|^references$|^publications$|^volunteer(ing)?( (work|experience))?$|^personal (details|information)$|^declaration$/],
];
const sectionOf = (line: string): Section | null => {
  const t = line.replace(/\s*:\s*$/, '').toLowerCase();
  return t.length > 45 ? null : (SECTIONS.find(([, re]) => re.test(t))?.[0] ?? null);
};

/** Words that job titles end or start with. Only used to tell a title from an employer. */
const TITLE = /\b(developer|engineer|programmer|architect|designer|tester|analyst|scientist|researcher|administrator|manager|lead|head|director|officer|executive|president|founder|owner|partner|consultant|advis[eo]r|specialist|coordinator|supervisor|associate|assistant|intern|trainee|apprentice|freelancer?|contractor|representative|agent|clerk|cashier|driver|operator|technician|mechanic|electrician|chef|cook|nurse|midwife|doctor|physician|pharmacist|therapist|carer|teacher|lecturer|professor|tutor|trainer|accountant|auditor|bookkeeper|buyer|planner|recruiter|writer|editor|journalist|translator|photographer|lawyer|solicitor|paralegal|receptionist|secretary|sde|c[tefo]o)\b/i;
/** A line that says what somebody did, so it is not a title or an employer. */
const DID = /^(\w+ed|built|led|wrote|ran|made|won|grew|cut|set|taught|kept|sold|took|gave|oversaw|drove|brought|held|began|responsible|worked|working)\b/i;
const BULLET = /^[-•*·▪●◦‣–]\s*/;
const isName = (l: string | undefined): l is string => !!l && l.length < 80 && l.split(' ').length <= 9 && !/[.;:]$/.test(l) && !BULLET.test(l) && !DID.test(l) && /^[A-Z0-9(]/.test(l) && !sectionOf(l) && !isSkillLine(l) && !DATE_RANGE.test(l) && !/@|https?:/.test(l);

/** "Title | Employer | Place", "Title at Employer", "Title, Employer, Place": the parts in the order they stand. */
function headParts(head: string): string[] {
  const h = head.replace(/^[\s,|·–—-]+|[\s,|·–—(-]+$/g, '');
  for (const sep of [/\s+[|·]\s+/, /\s+[–—-]\s+/, /\s+(?:at|@)\s+(?=[A-Z])/]) {
    const parts = h.split(sep);
    if (parts.length > 1) return [parts[0], ...parts.slice(1).flatMap((x) => x.split(','))].map((x) => x.trim()).filter(Boolean);
  }
  return h.split(',').map((x) => x.trim()).filter(Boolean);
}

/** Degrees that are clear in any text, and short ones that only count under an education heading ("MS Office", "to be"). */
const DEGREE = /\b(bachelor(?:'?s)?\b(?! party)|master'?s\b(?= (?:degree|in))|master (?:of|in)\b|b\.?tech|m\.?tech|mca|bca|b\.?\s?sc|m\.?\s?sc|b\.?\s?com|m\.?\s?com|mba|bba|diploma|ph\.?d|hsc|ssc)\b|\bassociate (?:of|degree)\b/i;
const DEGREE_CODE = /\b(?:B\.\s?E|B\.\s?A|M\.\s?A|M\.\s?S|M\.\s?E|B\.\s?Ed|M\.\s?Ed|LL\.?[BM])\b/;
const DEGREE_SHORT = /\b(?:BE|BA|MA|MS|ME|BEd|MEd|GCSEs?|GED|A-levels?|high school|higher secondary|secondary school)\b/;
const isDegree = (l: string, inEducation: boolean) => l.length < 160 && ((DEGREE.test(l) && (inEducation || !/\.$/.test(l))) || DEGREE_CODE.test(l) || (inEducation && DEGREE_SHORT.test(l)));

function isSkillLine(line: string): { category: string; items: string[] } | null {
  const m = line.match(/^([A-Za-z][A-Za-z ()/&.+-]{1,60}?)\s*:\s*(.+)$/);
  if (!m) return null;
  const items = m[2].split(/[,|]/).map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
  if (!items.length) return null;
  const maxWords = Math.max(...items.map((s) => s.split(/\s+/).length));
  if (maxWords > 5) return null;
  const skillyCategory = /(language|framework|librar|database|tool|platform|documentation|ui|component|broker|cloud|monitor|\bai\b|skill|technolog|devops|testing|stack)/i.test(m[1]);
  if (items.length < 2 && !(skillyCategory && maxWords <= 3)) return null;
  return { category: m[1].trim(), items };
}

/** A line under a skills heading that has no "Category:" in front: a list, or one known skill. */
function plainSkills(line: string): string[] {
  const items = line.replace(BULLET, '').replace(/\.$/, '').split(/\s*[,|;•·▪●]\s*/).map((x) => x.replace(/^and\s+/i, '').trim()).filter(Boolean)
    .flatMap((x) => { const two = x.split(/\s+(?:and|&)\s+/i); return !canonicalSkill(x) && two.length === 2 && two.every((y) => canonicalSkill(y)) ? two : [x]; });
  if (items.length === 1) return canonicalSkill(items[0]) ? items : [];
  return items.some((x) => x.split(/\s+/).length > 4) ? items.filter((x) => canonicalSkill(x)) : items;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.replace(/\.{2,}$/, '.').trim())
    .filter((s) => s.length > 3);
}

/**
 * Heuristic resume parser that works without any AI. It follows the headings of common single-column resumes, and
 * copes with PDFs whose text order is scrambled (headings extracted at the end): there the dates and commas decide.
 * Every result is marked "extracted" and must be confirmed by the user before it is verified.
 */
export function parseResumeText(raw: string): ParsedResume {
  const warnings: string[] = [];
  const lines = raw.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  while (lines.length && /^(resume|résumé|cv|curriculum vitae)$/i.test(lines[0])) lines.shift();
  const email = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
  const top = lines.slice(0, 8).filter((l) => !DATE_RANGE.test(l)).join('\n');
  const phone = raw.match(/(?:\+?\d{1,3}[\s-]?)?(?:\d[\s-]?){10}\b/)?.[0]?.trim() ?? top.match(/\+\d[\d ().-]{7,18}\d|\(\d{2,5}\)[\d .-]{5,12}\d/)?.[0]?.trim() ?? null;

  let fullName: string | null = null;
  let headline: string | null = null;
  let location: string | null = null;
  const contactIdx = lines.findIndex((l) => (email && l.includes(email)) || (phone && l.includes(phone)));
  if (lines[0] && contactIdx !== 0 && !sectionOf(lines[0]) && lines[0].split(' ').length <= 5) {
    const n = lines[0];
    // Only a name in capitals (or all small) is written anew; "Aoife McCarthy" stays as it is.
    fullName = n === n.toUpperCase() || n === n.toLowerCase() ? n.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, (x) => x.toUpperCase()) : n;
  }
  if (lines[1] && contactIdx !== 1 && !sectionOf(lines[1]) && lines[1].length < 80) headline = lines[1];
  if (contactIdx >= 0) {
    const parts = lines[contactIdx].split(/\s*[|•·]\s*/).map((p) => p.replace(/^(location|address)\s*:\s*/i, '').trim());
    location = parts.find((p) => !/@|https?:|www\.|\.(com|io|dev|net|org|in)\b|linkedin|github|^(e-?mail|phone|mobile|tel)\b/i.test(p) && !(phone && p.includes(phone)) && !/\d{7,}/.test(p.replace(/\D/g, '')) && /[a-z]/i.test(p))?.replace(/\s+,/g, ',') ?? null;
  }

  const experiences: ParsedResume['experiences'] = [];
  const projects: ParsedResume['projects'] = [];
  const education: ParsedResume['education'] = [];
  const skillMap = new Map<string, string | null>();
  const certifications: ParsedResume['certifications'] = [];
  let summaryLines: string[] = [];

  type Block = { kind: 'experience' | 'project' | 'summary' | 'education' | 'none'; lines: string[]; ref?: any };
  let cur: Block = { kind: 'none', lines: [] };
  const blocks: Block[] = [];
  let section: Section | null = null;
  let school: string | null = null;
  const push = () => {
    if (cur.lines.length || cur.ref) blocks.push(cur);
  };
  const addSkills = (names: string[], category: string | null) => {
    for (const it of names)
      for (const piece of it.split(/\s*\(\s*|\s*\)\s*/).filter(Boolean)) {
        const name = normalizeSkill(piece.replace(/-(messaging|voice)$/i, ''));
        if (name.length > 1 && name.length < 50 && !skillMap.has(name)) skillMap.set(name, category);
      }
  };
  /** The lines just before a date on its own line: "Title" and "Employer" in either order, or both in one line. */
  const before = (): string[] => {
    const last = cur.lines[cur.lines.length - 1];
    if (!isName(last)) return [];
    cur.lines.pop();
    const parts = headParts(last);
    const above = cur.lines[cur.lines.length - 1];
    if (parts.length > 1 || !isName(above) || !(TITLE.test(last) || TITLE.test(above))) return parts;
    cur.lines.pop();
    return [...headParts(above), ...parts];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i <= Math.max(1, contactIdx) && !sectionOf(line)) continue;
    const sec = sectionOf(line);
    if (sec) {
      // headings may appear out of order; they end the current block and say what probably follows
      push();
      section = sec;
      school = null;
      cur = { kind: sec === 'summary' ? 'summary' : sec === 'education' ? 'education' : 'none', lines: [] };
      continue;
    }
    // contact lines that stand under the first one
    if (!section && /@|https?:\/\/|www\.|linkedin\.com|github\.com|^(e-?mail|phone|mobile|address|location)\s*:/i.test(line) && line.length < 160) continue;
    const inEdu = section === 'education';
    const skill = section === 'other' ? null : isSkillLine(line);
    if (skill && !(inEdu && /grade|score|gpa|percentage/i.test(skill.category))) {
      addSkills(skill.items, skill.category);
      continue;
    }
    if (isDegree(line.replace(BULLET, ''), inEdu)) {
      push();
      let text = line.replace(BULLET, '');
      const dr = text.match(DATE_RANGE);
      const year = dr ? null : text.match(GRADUATED);
      if (dr) text = text.slice(0, dr.index);
      else if (year) text = text.slice(0, year.index);
      text = text.replace(/[\s,|(–—-]+$/, '');
      const m = text.match(/^(.*?\))\s*[,–—|-]?\s*(.*)$/) ?? text.match(/^([^,|]*?(?:engineering|technology|science|arts|commerce|computer applications))\s*[,|–—-]?\s*(.*)$/i) ?? text.match(/^(.*?)(?:\s*[,|]\s*|\s+[–—-]\s+|\s+(?:from|at)\s+)(.*)$/);
      const edu = { title: (m?.[1] ?? text).trim(), organization: m?.[2]?.trim() || school, startDate: dr ? parseMonth(dr[1]) : null, endDate: dr ? parseMonth(dr[2]) : parseMonth(year?.[1]), grade: null as string | null };
      school = null;
      education.push(edu);
      cur = { kind: 'education', lines: [], ref: edu };
      continue;
    }
    if (cur.kind === 'education' && (cur.ref || inEdu) && !/\bcertifi/i.test(line)) {
      const dr = line.match(DATE_RANGE);
      const grade = line.match(/((?:cgpa|gpa|percentage|grade)\s*:?\s*[\d.]+\s*(?:\/\s*[\d.]+|%)?)/i)?.[1];
      if (cur.ref && grade) cur.ref.grade = grade;
      if (cur.ref && dr) {
        cur.ref.startDate = parseMonth(dr[1]);
        cur.ref.endDate = parseMonth(dr[2]);
      }
      if (grade) continue;
      const rest = (dr ? line.slice(0, dr.index) : line).replace(/[\s,|(–—-]+$/, '');
      // Under an education heading a name without a degree is the school, for the entry above or the one that follows.
      if (inEdu && (dr || isName(rest))) {
        if (rest && cur.ref && !cur.ref.organization) cur.ref.organization = rest;
        else if (rest) school = rest;
        continue;
      }
    }
    const dr = line.match(DATE_RANGE);
    if (dr && line.length < 160 && !BULLET.test(line) && !(DID.test(line) && line.split(' ').length > 8)) {
      const start = parseMonth(dr[1]);
      const current = OPEN_END.test(dr[2]);
      const endDate = current ? null : parseMonth(dr[2]);
      let parts = headParts(line.slice(0, dr.index));
      const alone = !parts.length;
      if (alone) parts = before();
      // "Employer 2020 - 2022" with the title on the next line, or the other way round.
      if (section === 'experience' && parts.length === 1 && isName(lines[i + 1]) && (TITLE.test(parts[0]) || TITLE.test(lines[i + 1]))) parts = [parts[0], ...headParts(lines[++i])];
      if (!parts.length) {
        cur.lines.push(line);
        continue;
      }
      push();
      const job = section === 'project' ? parts.length > 1 && TITLE.test(parts[0]) : parts.length > 1 || (section === 'experience' && TITLE.test(parts[0]));
      if (job) {
        const [title, organization] = !TITLE.test(parts[0]) && TITLE.test(parts[1] ?? '') ? [parts[1], parts[0]] : [parts[0], parts[1] ?? null];
        const exp = { title, organization, location: parts.slice(2).join(', ') || null, startDate: start, endDate, current, bullets: [] as string[] };
        experiences.push(exp);
        cur = { kind: 'experience', lines: [], ref: exp };
      } else {
        const proj = { title: section === 'project' ? parts[0] : parts.join(', '), startDate: start, endDate, bullets: [] as string[], skills: [] as string[] };
        projects.push(proj);
        cur = { kind: 'project', lines: [], ref: proj };
      }
      continue;
    }
    if (section === 'skills') {
      addSkills(plainSkills(line), null);
      continue;
    }
    const plain = line.replace(BULLET, '');
    if (section === 'certification' ? plain.length < 140 : line.length < 110 && !/\.$/.test(line) && (/^(certified|certificate|certification)/i.test(plain) || (/\bcertified\b/i.test(plain) && !DID.test(plain)))) {
      certifications.push({ title: plain, organization: null });
      continue;
    }
    // A project without dates: a short name, then what was done.
    if (section === 'project' && isName(line) && (cur.kind === 'none' || /[.!]$/.test(cur.lines[cur.lines.length - 1] ?? '')) && lines[i + 1] && !DATE_RANGE.test(lines[i + 1])) {
      push();
      const proj = { title: headParts(line)[0] ?? line, startDate: null, endDate: null, bullets: [] as string[], skills: [] as string[] };
      projects.push(proj);
      cur = { kind: 'project', lines: [], ref: proj };
      continue;
    }
    if (!section && cur.kind === 'none' && !summaryLines.length && experiences.length === 0 && projects.length === 0) {
      cur = { kind: 'summary', lines: [] };
    }
    cur.lines.push(line);
  }
  push();

  for (const b of blocks) {
    if (b.kind === 'summary') summaryLines = summaryLines.concat(b.lines);
    if ((b.kind === 'experience' || b.kind === 'project') && b.ref) {
      // re-join wrapped lines: a bullet starts on "Label:" or after a sentence end
      const bullets: string[] = [];
      for (const l of b.lines) {
        const startsLabel = /^[A-Z][A-Za-z0-9 &/()-]{1,40}\s?:\s/.test(l) || BULLET.test(l);
        const prev = bullets[bullets.length - 1];
        if (!prev || startsLabel || /[.!]$/.test(prev)) bullets.push(l.replace(BULLET, ''));
        else bullets[bullets.length - 1] = prev.endsWith('-') ? prev + l : `${prev} ${l}`;
      }
      const finalBullets = b.kind === 'experience' && bullets.length <= 2 ? bullets.flatMap(splitSentences) : bullets;
      b.ref.bullets = finalBullets.map((x: string) => x.replace(/\.{2,}$/, '.').trim());
      if (b.kind === 'project') b.ref.skills = extractSkills(b.ref.bullets.join(' '));
    }
  }

  // Skills mentioned only in experience/project text are also captured (still "extracted")
  for (const s of extractSkills(raw)) if (!skillMap.has(s)) skillMap.set(s, null);

  if (!experiences.length) warnings.push('No work experience entries detected; please add them manually.');
  if (!education.length) warnings.push('No education detected.');
  if (!skillMap.size) warnings.push('No skills detected.');

  return {
    fullName,
    headline,
    summary: summaryLines.join(' ').trim() || null,
    email,
    phone,
    location,
    experiences,
    projects,
    education,
    skills: [...skillMap.entries()].map(([name, category]) => ({ name, category: category ?? skillCategory(name) })),
    certifications,
    warnings,
  };
}
