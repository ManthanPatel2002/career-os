import { extractSkills, normalizeSkill, skillCategory } from '@careeros/shared';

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
const MONTH_WORD = String.raw`(?:[A-Za-z]{3,10}\.?\s*)?`;
const DATE_RANGE = new RegExp(String.raw`(${MONTH_WORD}\d{4})\s*[-–—to]+\s*(present|current|now|till date|${MONTH_WORD}\d{4})\s*$`, 'i');

/** Tolerant month parsing: handles typos like "Augest" or "Octomber" by the first three letters. */
export function parseMonth(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  if (/present|current|now|till/.test(t)) return null;
  const y = t.match(/(19|20)\d{2}/)?.[0];
  if (!y) return null;
  const m = MONTHS.findIndex((mm) => t.startsWith(mm) || t.includes(` ${mm}`));
  return m >= 0 ? `${y}-${String(m + 1).padStart(2, '0')}` : y;
}

const SECTION_HEAD = /^(career summary|summary|profile|objective|about me|skills|technical skills|work experience|experience|professional experience|employment|relevant projects|projects|education|certifications?|achievements|awards)\s*:?\s*$/i;

function isSkillLine(line: string): { category: string; items: string[] } | null {
  const m = line.match(/^([A-Za-z][A-Za-z ()/&.+-]{1,60}?)\s*:\s*(.+)$/);
  if (!m) return null;
  const items = m[2].split(/[,|]/).map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
  const maxWords = Math.max(...items.map((s) => s.split(/\s+/).length));
  if (maxWords > 5) return null;
  const skillyCategory = /(language|framework|librar|database|tool|platform|documentation|ui|component|broker|cloud|monitor|\bai\b|skill|technolog|devops|testing|stack)/i.test(m[1]);
  if (items.length < 2 && !(skillyCategory && maxWords <= 3)) return null;
  return { category: m[1].trim(), items };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.replace(/\.{2,}$/, '.').trim())
    .filter((s) => s.length > 3);
}

/**
 * Heuristic resume parser that works without any AI. It is tuned for common single-column resumes
 * and copes with PDFs whose text order is scrambled (headings extracted at the end).
 * Every result is marked "extracted" and must be confirmed by the user before it is verified.
 */
export function parseResumeText(raw: string): ParsedResume {
  const warnings: string[] = [];
  const lines = raw.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const email = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
  const phone = raw.match(/(?:\+?\d{1,3}[\s-]?)?(?:\d[\s-]?){10}\b/)?.[0]?.trim() ?? null;

  let fullName: string | null = null;
  let headline: string | null = null;
  let location: string | null = null;
  const contactIdx = lines.findIndex((l) => (email && l.includes(email)) || (phone && l.includes(phone)));
  if (lines[0] && !SECTION_HEAD.test(lines[0]) && lines[0].split(' ').length <= 5) {
    fullName = lines[0].replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }
  if (lines[1] && contactIdx !== 1 && !SECTION_HEAD.test(lines[1]) && lines[1].length < 80) headline = lines[1];
  if (contactIdx >= 0) {
    const parts = lines[contactIdx].split('|').map((p) => p.trim());
    location = parts.find((p) => !p.includes('@') && !/\d{7,}/.test(p.replace(/\D/g, '')) && /[a-z]/i.test(p))?.replace(/\s+,/g, ',') ?? null;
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
  const push = () => {
    if (cur.lines.length || cur.ref) blocks.push(cur);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i <= Math.max(1, contactIdx)) continue;
    if (/^(career summary|summary|profile|objective|about me)\s*:?$/i.test(line)) {
      push();
      cur = { kind: 'summary', lines: [] };
      continue;
    }
    if (SECTION_HEAD.test(line)) {
      // headings may appear out of order; they only end the current block
      push();
      cur = { kind: /education/i.test(line) ? 'education' : 'none', lines: [] };
      continue;
    }
    const skill = isSkillLine(line);
    if (skill) {
      for (const it of skill.items) {
        for (const piece of it.split(/\s*\(\s*|\s*\)\s*/).filter(Boolean)) {
          const name = normalizeSkill(piece.replace(/-(messaging|voice)$/i, ''));
          if (name.length > 1 && name.length < 50 && !skillMap.has(name)) skillMap.set(name, skill.category);
        }
      }
      continue;
    }
    if (/\b(bachelor|master|b\.?\s?e\.?\b|b\.?tech|m\.?tech|mca|bca|diploma|ph\.?d|hsc|ssc)\b/i.test(line) && line.length < 160) {
      push();
      const m = line.match(/^(.*?\))\s*(.*)$/) ?? line.match(/^(.*?(?:engineering|technology|science|arts|commerce|computer applications))\s*[,-]?\s*(.*)$/i);
      const edu = { title: (m?.[1] ?? line).trim(), organization: (m?.[2] || null)?.trim() || null, startDate: null as string | null, endDate: null as string | null, grade: null as string | null };
      education.push(edu);
      cur = { kind: 'education', lines: [], ref: edu };
      continue;
    }
    if (cur.kind === 'education' && cur.ref && /(cgpa|gpa|percentage|grade)/i.test(line)) {
      cur.ref.grade = line.match(/((?:cgpa|gpa|percentage|grade)\s*:?\s*[\d.]+\s*(?:\/\s*[\d.]+|%)?)/i)?.[1] ?? null;
      const dr = line.match(DATE_RANGE);
      if (dr) {
        cur.ref.startDate = parseMonth(dr[1]);
        cur.ref.endDate = parseMonth(dr[2]);
      }
      continue;
    }
    const dr = line.match(DATE_RANGE);
    if (dr && line.length < 160) {
      push();
      const head = line.slice(0, dr.index).trim().replace(/[,|-]\s*$/, '');
      const current = /present|current|now|till/i.test(dr[2]);
      const parts = head.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const exp = { title: parts[0], organization: parts[1] ?? null, location: parts.slice(2).join(', ') || null, startDate: parseMonth(dr[1]), endDate: current ? null : parseMonth(dr[2]), current, bullets: [] as string[] };
        experiences.push(exp);
        cur = { kind: 'experience', lines: [], ref: exp };
      } else {
        const proj = { title: head, startDate: parseMonth(dr[1]), endDate: current ? null : parseMonth(dr[2]), bullets: [] as string[], skills: [] as string[] };
        projects.push(proj);
        cur = { kind: 'project', lines: [], ref: proj };
      }
      continue;
    }
    if (/^(certified|certificate|certification)/i.test(line) || /\bcertified\b/i.test(line)) {
      certifications.push({ title: line, organization: null });
      continue;
    }
    if (cur.kind === 'none' && !summaryLines.length && experiences.length === 0 && projects.length === 0) {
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
        const startsLabel = /^[A-Z][A-Za-z0-9 &/()-]{1,40}\s?:\s/.test(l) || /^[-•*·]/.test(l);
        const prev = bullets[bullets.length - 1];
        if (!prev || startsLabel || /[.!]$/.test(prev)) bullets.push(l.replace(/^[-•*·]\s*/, ''));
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
