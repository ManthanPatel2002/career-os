/** Tips for one application message, from the job, the profile and the draft as it stands. A tip goes away when it is done. */
import { mentionsSkill } from './skills';

export interface AdviceInput {
  channel: 'email' | 'linkedin';
  subject: string | null;
  body: string;
  job: { title: string; company: string | null; source: string | null; city: string | null; required: string[]; onSite: boolean };
  /** Skills of the post the user has, and the projects that use them. */
  matched: string[];
  missing: string[];
  project: { name: string; skills: string[] } | null;
  noticePeriodDays: number | null;
  city: string | null;
}
export interface Advice {
  key: string;
  text: string;
}

/** A word or phrase in [brackets] that still waits for a value. Numbers such as [1] are left alone. */
export const BRACKET_RE = /\[[^\s\][\d][^\][\n]{1,90}\]/g;
export const bracketsIn = (...texts: Array<string | null | undefined>) => [...new Set(texts.flatMap((t) => t?.match(BRACKET_RE) ?? []))];

const has = (text: string, s: string | null | undefined) => !!s && text.toLowerCase().includes(s.toLowerCase());
export const wordCount = (s: string) => s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** A short message gets read. */
export const WORDS_MAX = 150;

export function applyAdvice(i: AdviceInput): Advice[] {
  const out: Advice[] = [];
  const text = `${i.subject ?? ''}\n${i.body}`;
  const n = wordCount(i.body);
  if (!has(text, i.job.title)) out.push({ key: 'title', text: `Name the exact job title, “${i.job.title}”. Recruiters handle many openings at once.` });
  else if (i.job.source && !has(text, i.job.source)) out.push({ key: 'source', text: `Say where you found it (${i.job.source}).` });
  if (i.job.company && !has(text, i.job.company)) out.push({ key: 'company', text: `Mention ${i.job.company} by name.` });
  if (i.project && !has(text, i.project.name)) out.push({ key: 'project', text: `Name one project that fits: ${i.project.name}${i.project.skills.length ? ` uses ${i.project.skills.slice(0, 3).join(', ')}, which they ask for` : ''}.` });
  const shown = i.matched.filter((s) => mentionsSkill(text, s));
  if (i.matched.length && !shown.length) out.push({ key: 'skills', text: `Name the skills you share with the post: ${i.matched.slice(0, 3).join(', ')}.` });
  const claimed = i.missing.filter((s) => mentionsSkill(text, s));
  if (claimed.length) out.push({ key: 'overclaim', text: `You mention ${claimed.join(', ')}, which is not confirmed in your profile. Add the proof to your profile or take it out.` });
  else if (i.missing.length) out.push({ key: 'gap', text: `They also ask for ${i.missing.slice(0, 3).join(', ')}, which your profile does not show. Leave it out rather than claim it.` });
  if (i.channel === 'email' && i.noticePeriodDays !== null && !/\bnotice\b|\bavailable now\b|\bjoin\b/i.test(text)) out.push({ key: 'notice', text: `Give your notice period${i.job.onSite && i.city ? ` and city (${i.city})` : ''} up front.${i.job.onSite ? ' On-site roles often filter on both.' : ''}` });
  if (i.channel === 'email' && n > WORDS_MAX) out.push({ key: 'length', text: `It has ${n} words. Aim for under ${WORDS_MAX}.` });
  return out;
}
