/** Cover letters from facts: fixed sentences in four tones, and the gate for a letter that a model wrote. Works without AI. */
import { namedSkills, skillKey } from './skills';
import { figuresIn } from './text';
import { wordingProblems } from './resume-suggest';

export const LETTER_TONES = { formal: 'Formal', professional: 'Professional', concise: 'Concise', personal: 'Personal' } as const;
export type LetterTone = keyof typeof LETTER_TONES;
/** `warm` is the name of `personal` from before. */
export const letterTone = (t?: string | null): LetterTone => (t === 'warm' ? 'personal' : t && t in LETTER_TONES ? (t as LetterTone) : 'professional');

export interface LetterFacts {
  name?: string | null;
  headline?: string | null;
  years: number;
  /** The latest confirmed role. */
  role?: { title: string; organization?: string | null; current?: boolean } | null;
  job: { title: string; company?: string | null };
  /** Skills of the person that the job asks for. */
  skills: string[];
  /** Asked for and not in the profile. */
  missing: string[];
  /** Work that fits, with one line of it as it stands in the records. */
  work: Array<{ title: string; line?: string | null }>;
}

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const trim = (s: string) => s.trim().replace(/[.;]+$/, '');

/** Every sentence is made of a fact that was handed in. A fact that is missing leaves its sentence out. */
export function letterFromFacts(f: LetterFacts, tone: LetterTone): string {
  const at = f.job.company ? ` at ${f.job.company}` : '';
  // Full years only: "14.4 years" reads like a machine, and rounding up would claim more.
  const n = Math.floor(f.years);
  const years = n > 0 ? `${n} ${n === 1 ? 'year' : 'years'} of professional experience` : '';
  const role = f.role ? `${f.role.current ? 'currently' : 'most recently'} as ${f.role.title}${f.role.organization ? ` at ${f.role.organization}` : ''}` : '';
  const who = f.headline
    ? `I am ${/^[aeiou]/i.test(f.headline) ? 'an' : 'a'} ${f.headline}${years ? ` with ${years}` : ''}${role ? `, ${role}` : ''}.`
    : years ? `I have ${years}${role ? `, ${role}` : ''}.` : role ? `I work ${role}.`.replace('I work most recently', 'I worked most recently') : '';
  const skills = f.skills.slice(0, tone === 'concise' ? 4 : 6);
  const work = f.work.slice(0, tone === 'concise' ? 1 : 2).map((w) => `${trim(w.title)}${w.line ? ` (${trim(w.line)})` : ''}`);
  const missing = f.missing.slice(0, 3);
  const them = missing.length > 1 ? 'them' : 'it';
  const name = f.name?.trim() ?? '';
  const paras: Record<LetterTone, string[]> = {
    formal: [
      'Dear Sir or Madam,',
      `I hereby apply for the position of ${f.job.title}${at}. ${who}`,
      skills.length ? `Your requirements include ${list(skills)}. I have worked with ${skills.length > 1 ? 'these' : 'this'}, as the enclosed resume shows.` : '',
      work.length ? `Relevant work includes ${work.join('; and ')}.` : '',
      missing.length ? `I have not yet worked professionally with ${list(missing)}.` : '',
      'I would be grateful for the opportunity of an interview. Thank you for considering my application.',
      `Yours faithfully,\n${name}`,
    ],
    professional: [
      `Dear Hiring Team${at},`,
      `I am writing to apply for the ${f.job.title} position. ${who}`,
      skills.length ? `My experience covers ${list(skills)}, which ${skills.length > 1 ? 'are' : 'is'} listed in your requirements.` : '',
      work.length ? `Relevant work includes ${work.join('; and ')}.` : '',
      missing.length ? `I have not yet worked professionally with ${list(missing)}, and I am ready to learn ${them}.` : '',
      'Thank you for your time. I would welcome the opportunity to talk about the role.',
      `Sincerely,\n${name}`,
    ],
    concise: [
      'Hello,',
      `I am applying for ${f.job.title}${at}. ${who}`,
      [skills.length ? `From your list I bring ${list(skills)}.` : '', work.length ? `An example: ${work[0]}.` : ''].filter(Boolean).join(' '),
      missing.length ? `New to me: ${list(missing)}.` : '',
      'My resume is attached. I am happy to answer questions.',
      `Regards,\n${name}`,
    ],
    personal: [
      `Hello${f.job.company ? ` ${f.job.company} team` : ''},`,
      `your opening for ${f.job.title} caught my attention, and I would like to tell you a little about myself. ${who}`,
      skills.length ? `You are looking for someone who knows ${list(skills)}. That is part of what I do.` : '',
      work.length ? `One thing I would like to show you is ${work.join('; another is ')}.` : '',
      missing.length ? `To be open with you: I have not worked with ${list(missing)} yet. I would like to learn ${them}.` : '',
      'If this sounds like a fit, I would be glad to talk with you.',
      `Kind regards,\n${name}`,
    ],
  };
  return paras[tone].map((x) => x.trim()).filter(Boolean).join('\n\n').replace(/^(Hello[^\n]*,)\n\nyour/, '$1\n\nYour');
}

/** Says openly that something is not there yet. Such a sentence may name a gap. */
const OPEN_GAP = /\b(not (?:yet )?(?:worked|used|had)|have(?:n['’]t| not)|new to me|yet to|learn(?:ing)?|no (?:professional )?experience)\b/i;

/**
 * Takes out each sentence with a figure, skill, name or level that neither the records nor the name of the job hold. What the job
 * asks for is no proof that the person has it.
 */
export function checkedLetter(text: string, own: { all: string; skills: string[]; job: { title: string; company?: string | null; text: string } }): { text: string; left: Array<{ sentence: string; why: string[] }> } {
  const left: Array<{ sentence: string; why: string[] }> = [];
  const all = `${own.all}\n${own.job.title}\n${own.job.company ?? ''}`;
  const jobText = own.job.text.toLowerCase();
  const mine = new Set([...own.skills, ...namedSkills(own.all)].map(skillKey));
  const known = new Set(figuresIn(all, { days: true }));
  const paras = text.trim().split(/\n\s*\n/).map((para, i, xs) => {
    // Greeting and signature hold a name and nothing to check.
    if ((i === 0 && para.length < 90) || (i === xs.length - 1 && para.length < 90)) return para.trim();
    return (para.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?](?=\S)|$)+/g) ?? [para]).filter((s) => {
      const why = wordingProblems(s.trim(), { near: all, all, skills: own.skills }).filter((w) => {
        const gap = namedSkills(w).some((x) => !mine.has(skillKey(x)));
        if (gap) return !OPEN_GAP.test(s);
        if (figuresIn(w).some((n) => !known.has(n))) return true;
        // A place or a product that the job names is no claim about the person.
        return !jobText.includes(w.toLowerCase());
      });
      if (why.length) left.push({ sentence: s.trim(), why });
      return !why.length;
    }).join('').trim();
  });
  return { text: paras.filter(Boolean).join('\n\n'), left };
}
