import type { EmploymentType, Seniority } from './constants';
import { extractSkills } from './skills';

export interface ExtractedRequirements {
  requiredSkills: string[];
  preferredSkills: string[];
  minYears: number | null;
  maxYears: number | null;
  seniority: Seniority | null;
  responsibilities: string[];
  employmentType: EmploymentType;
  degreeRequired: boolean;
  certifications: string[];
  salary: { min: number | null; max: number | null; currency: string | null; period: 'year' | 'month' | 'hour' | null } | null;
  method: 'deterministic' | 'llm' | 'llm+deterministic';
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

export function extractSalary(text: string): ExtractedRequirements['salary'] {
  const t = text.replace(/,/g, '');
  const lpa = t.match(/(?:₹|inr|rs\.?)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:-|to|–)\s*(\d{1,3}(?:\.\d+)?)\s*(?:lpa|lakhs?|l\.p\.a)/i);
  if (lpa) return { min: Number(lpa[1]) * 100000, max: Number(lpa[2]) * 100000, currency: 'INR', period: 'year' };
  const usd = t.match(/\$\s?(\d{2,3})(k|,000)?\s*(?:-|to|–)\s*\$?\s?(\d{2,3})(k|,000)?/i);
  if (usd) {
    const mul = (s?: string) => (s ? 1000 : 1);
    const min = Number(usd[1]) * mul(usd[2]);
    const max = Number(usd[3]) * mul(usd[4] ?? usd[2]);
    const period = max < 500 ? 'hour' : 'year';
    return { min, max, currency: 'USD', period };
  }
  return null;
}

/**
 * Deterministic requirement extraction from a job description.
 * Skills listed under "nice to have" headings are treated as preferred, everything else as required.
 */
export function extractRequirements(title: string, description: string): ExtractedRequirements {
  const secs = sections(description);
  const preferredText: string[] = [];
  const requiredText: string[] = [title];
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
  const required = extractSkills(requiredText.join('\n'));
  const preferred = extractSkills(preferredText.join('\n')).filter((s) => !required.includes(s));
  const years = extractYears(description);
  const certs = [...description.matchAll(/\b(AWS Certified[\w\s-]{0,40}|Azure[\w\s-]{0,20}Certified|CKA|CKAD|PMP|Google Cloud Certified[\w\s-]{0,30})/g)].map((m) => m[1].trim());
  return {
    requiredSkills: required,
    preferredSkills: preferred,
    minYears: years.min,
    maxYears: years.max,
    seniority: detectSeniority(title, description),
    responsibilities,
    employmentType: detectEmploymentType(`${title}\n${description.slice(0, 2000)}`),
    degreeRequired: /\b(b\.?e\.?|b\.?tech|bachelor'?s?|degree in|m\.?tech|mca|bca|computer science degree)\b/i.test(description),
    certifications: [...new Set(certs)],
    salary: extractSalary(description),
    method: 'deterministic',
  };
}
