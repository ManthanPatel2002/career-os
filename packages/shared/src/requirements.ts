import type { EmploymentType, Seniority } from './constants';
import { extractSalary, type Salary } from './salary';
import { canonicalSkill, extractSkills } from './skills';

export interface ExtractedRequirements {
  requiredSkills: string[];
  preferredSkills: string[];
  /** Skills named only in the title. They are shown, but a title asks for nothing, so they never count in the match. */
  titleSkills?: string[];
  minYears: number | null;
  maxYears: number | null;
  seniority: Seniority | null;
  responsibilities: string[];
  employmentType: EmploymentType;
  degreeRequired: boolean;
  certifications: string[];
  salary: Salary | null;
  method: 'deterministic' | 'llm' | 'llm+deterministic';
  /** REQUIREMENTS_VERSION at extraction; missing on older records. */
  version?: number;
}

const PREFERRED_HEAD = /(nice[\s-]to[\s-]have|preferred|bonus|good[\s-]to[\s-]have|plus\b|desirable|optional)/i;
const REQUIRED_HEAD = /(requirements?|qualifications?|must[\s-]have|what you('|’)ll need|skills|you have|who you are|required|tech stack|what we('|’)re looking for)/i;
const RESP_HEAD = /(responsibilit|what you('|’)ll do|your role|the role|day[\s-]to[\s-]day|you will|key duties|duties)/i;

function sections(text: string): Array<{ head: string; body: string[] }> {
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const out: Array<{ head: string; body: string[] }> = [{ head: '', body: [] }];
  for (const l of lines) {
    const isHead = l.length < 70 && !/^[-•*·]/.test(l) && (/:$/.test(l) || /^[A-Z][A-Za-z '’&/-]+$/.test(l)) && !/[.!?]$/.test(l);
    if (isHead) out.push({ head: l, body: [] });
    else out[out.length - 1].body.push(l.replace(/^[-•*·\d.)\s]+/, '').trim());
  }
  return out;
}

export function extractYears(text: string): { min: number | null; max: number | null } {
  const t = text.toLowerCase().replace(/–|—/g, '-');
  const range = t.match(/(\d{1,2})(?:\.\d)?\s*(?:-|to)\s*(\d{1,2})\s*\+?\s*(?:years|yrs|year)/);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const plus = t.match(/(\d{1,2})\s*\+\s*(?:years|yrs)/) ?? t.match(/(?:minimum|min\.?|at least)\s*(?:of\s*)?(\d{1,2})\s*(?:years|yrs)/) ?? t.match(/(\d{1,2})\s*(?:years|yrs)(?:'|’)?\s*(?:of\s+)?(?:professional\s+|relevant\s+|hands-on\s+|industry\s+)?experience/);
  if (plus) return { min: Number(plus[1]), max: null };
  return { min: null, max: null };
}

export function detectSeniority(title: string, text = ''): Seniority | null {
  const t = title.toLowerCase();
  if (/\bintern(ship)?\b|\btrainee\b/.test(t)) return 'intern';
  if (/\bprincipal\b|\bstaff\b|\barchitect\b|\bdistinguished\b/.test(t)) return 'principal';
  if (/\blead\b|\bhead of\b|\bmanager\b|\btech lead\b/.test(t)) return 'lead';
  if (/\bsenior\b|\bsr\.?\b|\biii\b/.test(t)) return 'senior';
  if (/\bjunior\b|\bjr\.?\b|\bfresher\b|\bentry\b|\bgraduate\b|\bi\b$/.test(t)) return 'junior';
  if (/\bmid\b|\bii\b|\bintermediate\b/.test(t)) return 'mid';
  const { min } = extractYears(text);
  if (min !== null) {
    if (min <= 1) return 'junior';
    if (min <= 4) return 'mid';
    if (min <= 8) return 'senior';
    return 'lead';
  }
  return null;
}

export function detectEmploymentType(text: string): EmploymentType {
  const t = text.toLowerCase();
  if (/\bfreelanc/.test(t)) return 'freelance';
  if (/\bcontract(or|ual)?\b|\bc2h\b|\bcontract[\s-]to[\s-]hire\b/.test(t)) return 'contract';
  if (/\bintern(ship)?\b/.test(t)) return 'internship';
  if (/\bpart[\s-]?time\b/.test(t)) return 'part_time';
  if (/\btemporary\b|\btemp\b/.test(t)) return 'temporary';
  if (/\bfull[\s-]?time\b|\bpermanent\b/.test(t)) return 'full_time';
  return 'unknown';
}

/** Raise when extraction changes, so stored requirements are read again when the job is next scored. */
export const REQUIREMENTS_VERSION = 3;

/** "GitLab" in GitLab's own posts names the employer, not a skill. Only names that read as a skill are taken out. */
function withoutEmployerName(text: string, company?: string | null): string {
  const names = company ? [company.trim(), company.trim().split(/[\s,(]/)[0]].filter((n) => canonicalSkill(n)) : [];
  return names.reduce((t, n) => t.replace(new RegExp(`(^|[^A-Za-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gi'), '$1 '), text);
}

/**
 * Deterministic requirement extraction from a job description.
 * Skills listed under "nice to have" headings are treated as preferred, everything else as required.
 */
export function extractRequirements(title: string, description: string, company?: string | null): ExtractedRequirements {
  const secs = sections(description);
  const preferredText: string[] = [];
  const requiredText: string[] = [];
  const responsibilities: string[] = [];
  for (const s of secs) {
    const body = s.body.join('\n');
    if (PREFERRED_HEAD.test(s.head)) preferredText.push(body);
    else if (RESP_HEAD.test(s.head)) {
      responsibilities.push(...s.body.filter((l) => l.length > 15).slice(0, 15));
      requiredText.push(body);
    } else if (REQUIRED_HEAD.test(s.head)) requiredText.push(body);
    else {
      // inline "nice to have" sentences
      for (const line of s.body) (PREFERRED_HEAD.test(line) ? preferredText : requiredText).push(line);
    }
  }
  if (!responsibilities.length) {
    responsibilities.push(
      ...description
        .split(/\n|(?<=\.)\s+/)
        .map((l) => l.replace(/^[-•*·\s]+/, '').trim())
        .filter((l) => /^(build|develop|design|implement|maintain|collaborate|write|own|lead|work|create|integrate|optimi[sz]e|deploy|test|ensure|participate|contribute|architect|debug|review)/i.test(l))
        .slice(0, 12),
    );
  }
  const required = extractSkills(withoutEmployerName(requiredText.join('\n'), company));
  const preferred = extractSkills(withoutEmployerName(preferredText.join('\n'), company)).filter((s) => !required.includes(s));
  const years = extractYears(description);
  const certs = [...description.matchAll(/\b(AWS Certified[\w\s-]{0,40}|Azure[\w\s-]{0,20}Certified|CKA|CKAD|PMP|Google Cloud Certified[\w\s-]{0,30})/g)].map((m) => m[1].trim());
  return {
    requiredSkills: required,
    preferredSkills: preferred,
    titleSkills: extractSkills(withoutEmployerName(title, company)).filter((s) => !required.includes(s) && !preferred.includes(s)),
    minYears: years.min,
    maxYears: years.max,
    seniority: detectSeniority(title, description),
    responsibilities,
    employmentType: detectEmploymentType(`${title}\n${description.slice(0, 2000)}`),
    degreeRequired: /\b(b\.?e\.?|b\.?tech|bachelor'?s?|degree in|m\.?tech|mca|bca|computer science degree)\b/i.test(description),
    certifications: [...new Set(certs)],
    salary: extractSalary(description),
    method: 'deterministic',
    version: REQUIREMENTS_VERSION,
  };
}
