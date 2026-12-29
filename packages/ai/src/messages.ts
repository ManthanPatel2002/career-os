import { figuresIn } from '@careeros/shared';
import { z } from 'zod';
import { UNTRUSTED_DATA_RULES, wrapUntrusted } from './safety';
import { bracketsIn } from './templates';
import type { LlmMessage } from './types';

/**
 * Message generator: eighteen types, each in three or four versions.
 * Templates use only the facts passed in (confirmed profile items, the contact and interview the user recorded, the job as
 * published, the logged conversation, the user's own note). checkMessage() flags anything in a draft, from an edit or a
 * model, that those facts do not back.
 */

export const MESSAGE_CHANNELS = ['email', 'linkedin_message', 'linkedin_connection', 'whatsapp', 'other'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_TYPE_KEYS = [
  'linkedin_recruiter',
  'connection_note',
  'hiring_manager',
  'founder',
  'freelance_proposal',
  'recruiter_email',
  'follow_up',
  'job_specific',
  'thank_you',
  'interview_follow_up',
  'interview_confirm',
  'interview_reschedule',
  'referral_request',
  'networking',
  'collaboration',
  'lead_dm',
  'post_comment',
  'hr_contact',
] as const;
export type MessageTypeKey = (typeof MESSAGE_TYPE_KEYS)[number];

export const MESSAGE_VARIANTS = ['recommended', 'formal', 'concise', 'detailed'] as const;
export type MessageVariant = (typeof MESSAGE_VARIANTS)[number];
/** A connection note has no room for a detailed version. */
export const variantsFor = (channel: MessageChannel): MessageVariant[] => MESSAGE_VARIANTS.filter((v) => v !== 'detailed' || channel !== 'linkedin_connection');

export const MESSAGE_GROUPS = [
  { key: 'introduce', label: 'Introduce yourself' },
  { key: 'job', label: 'About a job' },
  { key: 'interview', label: 'Around an interview' },
  { key: 'relationship', label: 'Keep in touch' },
  { key: 'business', label: 'Freelance and working together' },
] as const;

export type MessageNeed = 'job' | 'person' | 'thread' | 'moment' | 'interview_held' | 'interview_upcoming' | 'note' | 'job_or_company';

export interface MessageTypeDef {
  key: MessageTypeKey;
  letter: string;
  group: (typeof MESSAGE_GROUPS)[number]['key'];
  label: string;
  description: string;
  channels: MessageChannel[];
  /** Hard limit for the default channel, in characters. */
  limit: number;
  subject: boolean;
  needs: MessageNeed[];
  /** What to write in the "in your own words" box for this type. */
  noteHint?: string;
}

export const CHANNEL_LIMITS: Record<MessageChannel, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, whatsapp: 1500, other: 5000 };

export const MESSAGE_TYPES: MessageTypeDef[] = [
  { key: 'linkedin_recruiter', letter: 'A', group: 'introduce', label: 'LinkedIn recruiter message', description: 'Direct message to a recruiter on LinkedIn.', channels: ['linkedin_message'], limit: 1900, subject: false, needs: [] },
  { key: 'connection_note', letter: 'B', group: 'introduce', label: 'Connection note', description: 'Note sent with a LinkedIn connection request (up to 300 characters).', channels: ['linkedin_connection'], limit: 300, subject: false, needs: [] },
  { key: 'hiring_manager', letter: 'C', group: 'introduce', label: 'Hiring-manager message', description: 'Short message to the person the role reports to.', channels: ['linkedin_message', 'email', 'whatsapp'], limit: 1900, subject: false, needs: [] },
  { key: 'founder', letter: 'D', group: 'introduce', label: 'Founder / startup note', description: 'Note to a founder at an early-stage company.', channels: ['linkedin_message', 'email', 'whatsapp'], limit: 1900, subject: false, needs: [] },
  { key: 'freelance_proposal', letter: 'E', group: 'business', label: 'Freelance proposal', description: 'Proposal for a freelance or contract project, pasted into the platform.', channels: ['other', 'email', 'whatsapp'], limit: 5000, subject: false, needs: [] },
  { key: 'recruiter_email', letter: 'F', group: 'job', label: 'Recruiter email', description: 'Email with subject, your verified links and an attachment suggestion.', channels: ['email'], limit: 20000, subject: true, needs: [] },
  { key: 'follow_up', letter: 'G', group: 'job', label: 'Follow-up', description: 'Asks for news on a recorded conversation or application.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['thread'] },
  { key: 'job_specific', letter: 'H', group: 'job', label: 'Job-specific message', description: 'Message about one job, with the skills it asks for that you have.', channels: ['email', 'linkedin_message', 'whatsapp', 'other'], limit: 1900, subject: false, needs: ['job'] },
  { key: 'thank_you', letter: 'I', group: 'interview', label: 'Thank-you note', description: 'Thanks someone for an interview, a call or help you recorded.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['moment'], noteHint: 'One thing you talked about, e.g. “I liked hearing how the team tests releases.”' },
  { key: 'interview_follow_up', letter: 'J', group: 'interview', label: 'Interview follow-up', description: 'Asks about the next step after an interview that has taken place.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['interview_held'] },
  { key: 'interview_confirm', letter: 'K', group: 'interview', label: 'Confirm an interview', description: 'Confirms the date and asks for whatever is still missing, such as the meeting link.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['interview_upcoming'] },
  { key: 'interview_reschedule', letter: 'L', group: 'interview', label: 'Move an interview', description: 'Asks to change the date and offers the times you write.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['interview_upcoming', 'note'], noteHint: 'The times that suit you, e.g. “I am free on Monday after 2 pm or any time on Tuesday.”' },
  { key: 'referral_request', letter: 'M', group: 'relationship', label: 'Referral request', description: 'Asks someone you know to refer you, and makes it easy to say no.', channels: ['linkedin_message', 'email', 'whatsapp'], limit: 1900, subject: false, needs: ['person', 'job_or_company'], noteHint: 'How you know each other, e.g. “We worked together on the billing team.”' },
  { key: 'networking', letter: 'N', group: 'relationship', label: 'Networking message', description: 'Gets in touch with a mentor, former colleague or someone in your field.', channels: ['linkedin_message', 'email', 'whatsapp'], limit: 1900, subject: false, needs: ['person'], noteHint: 'What you would like to talk about, e.g. “I am moving towards platform work and would value your view.”' },
  { key: 'collaboration', letter: 'O', group: 'business', label: 'Collaboration proposal', description: 'Suggests working together on something specific.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: ['person', 'note'], noteHint: 'The idea in one or two sentences, e.g. “I would like to co-write a talk on testing data pipelines.”' },
  { key: 'lead_dm', letter: 'P', group: 'business', label: 'Reply to a hiring post', description: 'Direct message to the person who posted a project: who you are, similar work and how you would start.', channels: ['linkedin_message', 'email', 'whatsapp', 'other'], limit: 1900, subject: false, needs: ['job'] },
  { key: 'post_comment', letter: 'Q', group: 'business', label: 'Public comment', description: 'Short comment under a hiring post. Everyone can read it, so it names no contact details.', channels: ['other'], limit: 600, subject: false, needs: ['job'] },
  { key: 'hr_contact', letter: 'R', group: 'introduce', label: 'Message to HR', description: 'Short message to the HR team: who you are, the role, and who the right person is.', channels: ['email', 'linkedin_message', 'whatsapp'], limit: 1900, subject: false, needs: [] },
];

export const messageType = (k: string) => MESSAGE_TYPES.find((t) => t.key === k);

/** Which types usually fit a contact, by how you know them. */
export const TYPES_FOR_CONTACT: Record<string, MessageTypeKey[]> = {
  recruiter: ['linkedin_recruiter', 'recruiter_email', 'hr_contact', 'follow_up'],
  hiring_manager: ['hiring_manager', 'follow_up', 'thank_you'],
  colleague: ['networking', 'referral_request', 'collaboration'],
  mentor: ['networking', 'thank_you'],
  founder: ['founder', 'collaboration', 'follow_up'],
  client: ['freelance_proposal', 'lead_dm', 'follow_up', 'thank_you'],
  professional: ['networking', 'referral_request', 'collaboration'],
  community: ['networking', 'collaboration'],
  collaborator: ['collaboration', 'follow_up', 'thank_you'],
};

export interface ThreadEntry {
  at: string; // ISO date
  direction: 'outbound' | 'inbound';
  channel: string;
  summary: string;
}

export interface InterviewFact {
  /** Interview type as recorded: phone, technical, hr, … */
  type: string;
  title: string | null;
  company: string | null;
  at: string; // ISO date and time
  durationMinutes?: number | null;
  /** True when a meeting link or a place is recorded. */
  hasPlace?: boolean;
  /** Names exactly as the user wrote them. */
  interviewers: string[];
  held: boolean;
}

export interface MessageFacts {
  me: { name: string | null; headline: string | null; years: number | null; email?: string | null; phone?: string | null };
  /** Skills to mention: job-matched verified skills first, else top profile skills. */
  skills: string[];
  projects: Array<{ name: string; url?: string | null; tech?: string[] }>;
  /** Titles of Evidence Vault achievements that are ready and shareable. */
  achievements?: string[];
  /** Verified profile links only. */
  links: Array<{ label: string; url: string }>;
  recipient: { name: string | null; role: string | null; company: string | null; email: string | null; profileUrl: string | null; category?: string | null } | null;
  job: { title: string; company: string | null; url: string | null; freelance?: boolean } | null;
  interview?: InterviewFact | null;
  thread: ThreadEntry[];
  /** Everything the profile says, for checking numbers and claims. */
  evidence: string;
  resumeAvailable?: boolean;
  /** True only when an application for this job is recorded as submitted. */
  applied?: boolean;
  appliedAt?: string | null;
  /** The user's own words. Templates place them unchanged. */
  extra?: string | null;
  timeZone?: string;
}

export interface DraftVariant {
  variant: MessageVariant;
  subject: string | null;
  body: string;
  why: string;
}

export interface MessageIssue {
  level: 'error' | 'warning';
  code: 'too_long' | 'unknown_link' | 'unknown_email' | 'unsupported_number' | 'unknown_date' | 'generic_phrase' | 'placeholder' | 'wrong_name' | 'empty' | 'missing_subject';
  message: string;
}

// ---------- helpers ----------

const first = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;
const list = (xs: string[], n: number) => {
  const a = xs.slice(0, n);
  return a.length <= 1 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const fmtDate = (iso: string, timeZone = 'UTC') => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });

/** "Thu 24 Dec, 15:00 IST". The zone is spelled as people there write it, or as an offset. */
export function fmtMoment(iso: string, timeZone = 'UTC'): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).replace(',', '');
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
  const zone = ['en-GB', 'en-US', 'en-IN', 'en-AU'].map((l) => new Intl.DateTimeFormat(l, { timeZone, timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '');
  return `${day}, ${time} ${zone.find((z) => z && !/[+-]\d/.test(z)) ?? zone[0]}`;
}

function greet(f: MessageFacts, v: MessageVariant): string {
  const n = f.recipient?.name?.trim() || null;
  if (v === 'formal') return n ? `Dear ${n},` : f.recipient?.company || f.job?.company ? `Dear ${f.recipient?.company ?? f.job?.company} team,` : 'Dear Hiring Team,';
  return n ? `Hi ${first(n)},` : 'Hello,';
}

const article = (s: string) => (/^[aeiou]/i.test(s) ? 'an' : 'a');

function whoAmI(f: MessageFacts, short = false): string {
  const head = f.me.headline ? `${article(f.me.headline)} ${f.me.headline}` : null;
  const s = [f.me.name ? `I'm ${f.me.name}` : "I'm", head ?? (f.me.name ? null : 'getting in touch for the first time')].filter(Boolean).join(f.me.name ? ', ' : ' ');
  // Whole years only, rounded down: 3.9 years is written as 3.
  const years = Math.floor(f.me.years ?? 0);
  return short || years < 1 ? s : `${s} with ${years} ${years === 1 ? 'year' : 'years'} of experience`;
}

const roleAt = (f: MessageFacts) => (f.job ? `the ${f.job.title} role${f.job.company ? ` at ${f.job.company}` : ''}` : null);
const company = (f: MessageFacts) => f.recipient?.company ?? f.job?.company ?? null;
const skillLine = (f: MessageFacts, n = 3) => (f.skills.length ? list(f.skills, n) : null);
const project = (f: MessageFacts) => f.projects[0] ?? null;
const withTech = (p: { name: string; tech?: string[] }) => `${p.name}${p.tech?.length ? ` (${list(p.tech, 3)})` : ''}`;
const sign = (f: MessageFacts, formal = false) => `${formal ? 'Kind regards' : 'Thanks'},\n${f.me.name ?? ''}`.trim();
/** The user's own sentence, unchanged except for a missing full stop. */
const own = (f: MessageFacts) => {
  const s = f.extra?.trim();
  return s ? (/[.!?…)]$/.test(s) ? s : `${s}.`) : null;
};

function linksBlock(f: MessageFacts): string {
  return f.links.map((l) => `${l.label}: ${l.url}`).join('\n');
}

function clamp(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(', '));
  return (at > max * 0.6 ? cut.slice(0, at + 1) : cut.replace(/\s+\S*$/, '')).trim();
}

const join = (...xs: Array<string | null | false | undefined>) => xs.filter(Boolean).join(' ').replace(/\s+([,;.])/g, '$1');
const para = (...xs: Array<string | null | false | undefined>) => xs.filter(Boolean).join('\n\n');

/** The detailed version's evidence: matched skills, up to two projects and up to two vault achievements. */
function proof(f: MessageFacts, title: string, forRole = !!f.job): string | null {
  const lines = [
    f.skills.length ? `- ${forRole ? 'Skills the role asks for that I use' : 'Main skills'}: ${list(f.skills, 5)}` : null,
    ...f.projects.slice(0, 2).map((p) => `- Project: ${withTech(p)}${p.url ? `, ${p.url}` : ''}`),
    ...(f.achievements ?? []).slice(0, 2).map((a) => `- Result: ${a}`),
  ].filter(Boolean);
  return lines.length ? `${title}\n${lines.join('\n')}` : null;
}
/** What the detailed version rests on, for its reason line. */
const proofWhy = (f: MessageFacts) => list([f.skills.length ? 'your matched skills' : '', f.projects.length ? 'your projects' : '', f.achievements?.length ? 'results from your Evidence Vault' : ''].filter(Boolean), 3) || 'what your profile holds so far';

const INTERVIEW_NAMES: Record<string, string> = { phone: 'phone interview', technical: 'technical interview', hr: 'HR interview', managerial: 'interview with the manager', assignment: 'assignment review', onsite: 'on-site interview' };
const interviewName = (f: MessageFacts) => INTERVIEW_NAMES[f.interview?.type ?? ''] ?? 'interview';
const day = (f: MessageFacts, iso: string) => fmtDate(iso, f.timeZone);

/** What a thank-you is for: the interview, else the last thing the other person did with you. */
export function thankFor(f: Pick<MessageFacts, 'interview' | 'thread'>): { at: string; kind: 'interview' | 'talk' | 'reply' } | null {
  if (f.interview?.held) return { at: f.interview.at, kind: 'interview' };
  const last = [...f.thread].reverse().find((t) => t.direction === 'inbound' || ['call', 'meeting', 'event'].includes(t.channel));
  return last ? { at: last.at, kind: ['call', 'meeting', 'event'].includes(last.channel) ? 'talk' : 'reply' } : null;
}

// ---------- templates ----------

/** `ownWords`: the builder already placed the user's note. */
type Builder = (f: MessageFacts, v: MessageVariant, ch: MessageChannel) => { subject?: string | null; body: string; why: string; ownWords?: boolean };

const T: Record<MessageTypeKey, Builder> = {
  linkedin_recruiter: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f);
    const pr = project(f);
    const co = company(f);
    if (v === 'concise')
      return { ownWords: true, body: join(greet(f, v), `${whoAmI(f, true)}.`, own(f), role ? `I'm interested in ${role}${sk ? ` and work with ${sk}` : ''}.` : sk ? `I work with ${sk} and I'm open to new roles.` : "I'm open to new roles.", 'Could we have a quick chat?') + (f.me.name ? `\n${f.me.name}` : ''), why: 'Short enough to read in a notification preview, with one clear ask.' };
    if (v === 'formal')
      return {
        body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I am writing to express my interest in ${role}.` : `I am looking at new roles${co ? ` at ${co}` : ''}.`), sk ? `My core skills include ${sk}${pr ? `, and I have worked on ${pr.name}` : ''}.` : null, 'I would welcome the opportunity to discuss whether my background fits your current openings.', sign(f, true)),
        why: 'Full sentences and a formal greeting, for larger companies or agency recruiters.',
      };
    if (v === 'detailed')
      return { body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'm writing about ${role}.` : `I'm looking at new roles${co ? ` at ${co}` : ''}.`), proof(f, 'What I would bring:'), 'If this looks like a fit, could we set up a short call? I can send my resume first if that is easier.', sign(f)), why: `For a recruiter who screens before replying: lists ${proofWhy(f)}.` };
    return {
      body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I came across ${role} and it lines up well with my work.` : `I'm looking at new roles${co ? `, and ${co} is one of the companies I'd like to talk to` : ''}.`), join(sk ? `I work mainly with ${sk}` : null, pr ? `${sk ? '; ' : ''}one example is ${withTech(pr)}.` : sk ? '.' : null), 'Would you be open to a short call this week or next?', sign(f)),
      why: `${role ? 'Names the role' : 'Says what you are looking for'}, backs it with your matched skills${pr ? ' and a real project' : ''}, and ends with a specific ask.`,
    };
  },
  connection_note: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f, 2);
    const co = company(f);
    const g = greet(f, v);
    const max = v === 'concise' ? 200 : 300;
    const build = (note: string | null) => {
      if (v === 'concise') return join(g, `${whoAmI(f, true)}.`, note, role ? `Interested in ${role}. Would like to connect.` : 'Would like to connect.');
      if (v === 'formal') return join(g, `${whoAmI(f, true)}.`, note, role ? `I am interested in ${role} and would appreciate connecting.` : `I would appreciate connecting${co ? ` regarding opportunities at ${co}` : ''}.`);
      return join(g, `${whoAmI(f, true)}${sk ? ` working with ${sk}` : ''}.`, note, role ? `I saw ${role} and would like to connect.` : `I'd like to connect${co ? ` and hear more about ${co}` : ''}.`);
    };
    const withNote = build(own(f));
    return { ownWords: true, body: withNote.length <= max ? withNote : clamp(build(null), max), why: v === 'concise' ? 'Under 200 characters, in case your account has the lower note limit.' : 'Fits the 300-character limit and says why you want to connect.' };
  },
  hiring_manager: (f, v, ch) => {
    const role = roleAt(f);
    const sk = skillLine(f);
    const pr = project(f);
    const subject = ch === 'email' ? (f.job ? `${f.job.title}: ${f.me.name ?? 'application'}` : `Introduction: ${f.me.name ?? ''}`.trim()) : null;
    const interest = role ? `${f.applied ? "I've applied for" : "I'm interested in"} ${role}` : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, interest ? `${interest} and wanted to say hello directly.` : 'I wanted to introduce myself.', sk ? `I work with ${sk}.` : null), sign(f)), why: 'Two lines, out of respect for a busy manager’s time.' };
    if (v === 'formal')
      return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I ${f.applied ? 'have applied for' : 'am interested in'} ${role} and wanted to introduce myself directly.` : 'I would like to introduce myself.'), sk ? `My experience centres on ${sk}${pr ? `, including ${pr.name}` : ''}.` : null, 'I would be grateful for the chance to discuss how I could contribute to your team.', sign(f, true)), why: 'Formal tone for managers in established companies.' };
    if (v === 'detailed')
      return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, interest ? `${interest} and wanted to write to you directly.` : 'I wanted to introduce myself.'), proof(f, 'The parts of my work that seem closest to yours:'), "I'd like to hear what the team needs most in the first few months. Would you have 15 minutes for a call?", sign(f)), why: `For a manager who wants specifics: shows ${proofWhy(f)} and asks about the team's needs.` };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, interest ? `${interest} and wanted to reach out to you directly.` : 'I wanted to reach out directly.'), join(sk ? `The work lines up with what I do: ${sk}.` : null, pr ? `One example is ${pr.name}${pr.tech?.length ? `, built with ${list(pr.tech, 3)}` : ''}.` : null), pr ? 'If it helps, I can walk you through that project in 15 minutes.' : 'Would you have 15 minutes for a short call?', sign(f)), why: pr ? 'Connects your real project to the role and offers something concrete.' : 'Connects your verified skills to the role and makes a concrete offer.' };
  },
  hr_contact: (f, v, ch) => {
    const role = roleAt(f);
    const co = company(f);
    const sk = skillLine(f);
    const subject = ch === 'email' ? (f.job ? `${f.job.title}: ${f.me.name ?? 'question about the role'}` : `Open roles${co ? ` at ${co}` : ''}: ${f.me.name ?? ''}`.replace(/: $/, '')) : null;
    const about = role ? `${f.applied ? "I've applied for" : "I'm interested in"} ${role}.` : `I'm looking at open roles${co ? ` at ${co}` : ''}.`;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, about), 'Who is the right person to talk to?', sign(f)), why: 'One question that is quick to answer or to forward.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I ${f.applied ? 'have applied for' : 'would like to apply for'} ${role}.` : `I would like to ask about open roles${co ? ` at ${co}` : ''}.`), sk ? `My experience centres on ${sk}.` : null, 'Could you please tell me how the selection works and whether you need anything else from me?', sign(f)), why: 'Asks how the selection works, which HR can answer.' };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, about), proof(f, 'What I would bring:'), 'Could you tell me what the next steps are, and who the right person is if it is not you?', sign(f)), why: 'The longer version, for HR to forward to the team.' };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, about), sk ? `I work mainly with ${sk}.` : null, 'Could you tell me what the next steps are, or forward this to the right person?', sign(f)), why: 'Short, names the role, and is easy to forward.' };
  },
  founder: (f, v, ch) => {
    const co = company(f);
    const sk = skillLine(f);
    const pr = project(f);
    const subject = ch === 'email' ? `${f.me.headline ?? f.me.name ?? 'Introduction'}${co ? ` for ${co}` : ''}` : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, co ? `I'd like to help build ${co}.` : "I'd like to help build what you're working on.", sk ? `I work with ${sk}.` : null, 'Open to a quick chat?'), f.me.name ?? ''), why: 'Startup founders read fast; this takes a few seconds.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, co ? `I am interested in joining ${co} at this stage.` : 'I am interested in joining an early-stage team.'), sk ? `I work across ${sk}${pr ? `, and worked on ${pr.name}` : ''}.` : null, 'I would appreciate the chance to learn more about your plans and how I could contribute.', sign(f, true)), why: 'More formal, for founders of funded or enterprise-focused startups.' };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, co ? `I'd like to help build ${co}.` : "I'd like to help build what you're working on."), proof(f, 'What I can take on:'), 'I would start with one small, well-defined piece of work, so you can judge the fit before either of us commits. What is the most urgent thing on your list?', sign(f)), why: `Gives a founder enough to decide: ${proofWhy(f)}, and a small first step.` };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, co ? `I came across ${co} and would like to help build it.` : "I'd like to help build what you're working on."), sk || pr ? `${sk ? `I work hands-on with ${sk}` : 'One example of my work'}${pr ? (sk ? `, for example on ${pr.name}` : ` is ${pr.name}`) : ''}.` : null, 'Happy to start with a small, well-defined piece of work so you can see how I operate.', sign(f)), why: 'Shows you can own work end to end and lowers the risk for a small team.' };
  },
  freelance_proposal: (f, v, ch) => {
    const what = f.job ? `“${f.job.title}”` : 'your project';
    const sk = skillLine(f, 4);
    const pr = project(f);
    const co = company(f);
    const subject = ch === 'email' ? (f.job ? `Proposal: ${f.job.title}` : 'Freelance help') : null;
    const links = f.links.filter((l) => /github|portfolio|website/i.test(l.label));
    const seen = f.job ? `I read your post ${what} and would like to help.` : `I take on freelance work and would like to offer my help${co ? ` to ${co}` : ''}.`;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, `I can help with ${what}${sk ? ` using ${sk}` : ''}.`), 'Could you share the main deliverable and your timeline? I will reply with a plan and an estimate.', f.me.name ?? ''), why: 'Short opener that asks for the details needed to quote properly.' };
    const plan = ['1. Confirm requirements and acceptance criteria with you.', '2. Build in small milestones you can review.', '3. Hand over the work, setup notes and a short walkthrough.'].join('\n');
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, f.job ? `I have read the brief for ${what} and would like to submit a proposal.` : seen), sk ? `Relevant skills: ${sk}.` : null, pr ? `Relevant work: ${pr.name}${pr.url ? ` (${pr.url})` : ''}.` : null, `Proposed approach:\n${plan}`, 'I will confirm price and timeline once we agree on scope.', links.length ? linksBlock({ ...f, links }) : null, sign(f, true)), why: `Structured proposal with an approach${pr ? ' and real work to look at' : ''}; price left for you to set.` };
    if (v === 'detailed')
      return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, seen), proof(f, 'Why I can do this:'), `How I'd approach it:\n${plan}`, 'To give you a fair estimate I need to know:\n- What does a finished result look like for you?\n- Is there existing work to build on, and who else is involved?\n- When do you need it, and is any part more urgent?', links.length ? linksBlock({ ...f, links }) : null, 'I will send a price and timeline once these are clear.', sign(f)), why: `For larger work: shows ${proofWhy(f)}, a plan, and the questions that decide the estimate. No price is invented.` };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, seen), join(sk ? `I'd build it with ${sk}.` : null, pr ? `Similar work: ${pr.name}${pr.url ? `, ${pr.url}` : ''}.` : null), `How I'd approach it:\n${plan}`, 'Two questions before I estimate: what is the deadline, and is there existing work to build on?', sign(f)), why: `Shows a plan${pr ? ' and relevant work' : ''}, and asks the questions that decide the estimate. No price is invented.` };
  },
  lead_dm: (f, v, ch) => {
    const what = `“${f.job!.title}”`;
    const sk = skillLine(f, 4);
    const pr = project(f);
    const subject = ch === 'email' ? `About your post: ${f.job!.title}` : null;
    const work = pr ? `Similar work: ${withTech(pr)}${pr.url ? `, ${pr.url}` : ''}.` : null;
    const plan = 'How I would start: agree the scope and what “done” means, build in small steps you can check, then hand over the work with notes.';
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`I saw your post ${what}.`, `${whoAmI(f, true)}${sk ? `, and I work with ${sk}` : ''}.`), 'Is it still open? I can send a short plan.', f.me.name ?? ''), why: 'Three lines, for a post with many replies.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`I read your post ${what} and would like to help.`, `${whoAmI(f)}.`), sk ? `Relevant skills: ${sk}.` : null, work, 'Could we arrange a short call to go through the scope?', sign(f, true)), why: 'Formal wording, for a company or an agency.' };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join(`I saw your post ${what}.`, `${whoAmI(f)}.`), proof(f, 'Why I can do this:', true), plan, 'To give you a fair quote I need to know what a finished result looks like for you and when you need it. Could we talk for ten minutes?', sign(f)), why: `Rests on ${proofWhy(f)}, and asks what a quote needs.` };
    return { subject, body: para(greet(f, v), join(`I saw your post ${what}.`, `${whoAmI(f)}.`), join(sk ? `I work with ${sk}.` : null, work), plan, 'I am happy to send a quote after a ten-minute call. When suits you?', sign(f)), why: 'Says who you are, shows one similar piece of work and leads to a call. It names no price.' };
  },
  post_comment: (f, v) => {
    const sk = skillLine(f, v === 'concise' ? 2 : 3);
    const years = Math.floor(f.me.years ?? 0);
    const me = `${sk ? `I work with ${sk}` : f.me.headline ? `I am ${article(f.me.headline)} ${f.me.headline}` : 'I take on work like this'}${years >= 1 && v !== 'concise' ? ` and have ${years} ${years === 1 ? 'year' : 'years'} of experience` : ''}.`;
    const pr = project(f);
    if (v === 'concise') return { body: `Interested. ${me} I will send you a message.`, why: 'One line, for a busy thread.' };
    if (v === 'formal') return { body: `I would be glad to help with this. ${me} I will send you a private message with a short plan.`, why: 'Polite and neutral, for a company post.' };
    if (v === 'detailed') return { body: join('I would like to help with this.', me, pr ? `A similar piece of work of mine is ${withTech(pr)}.` : null, 'I will send you a message with a short plan and two questions about the scope.'), why: 'Names one similar piece of work.' };
    return { body: `Interested. ${me} I will send you a message with a short plan.`, why: 'Short, says what you do and that a message follows.' };
  },
  recruiter_email: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f, 4);
    const pr = project(f);
    const subject = f.job ? `${f.job.title}${f.job.company ? ` at ${f.job.company}` : ''} | ${f.me.name ?? 'Application'}` : [f.me.headline, f.me.name].filter(Boolean).join(' | ') || 'Introduction';
    const att = f.resumeAvailable ? 'My resume is attached.' : null;
    const lb = linksBlock(f);
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'd like to be considered for ${role}.` : "I'm open to new roles and would like to be considered for suitable openings.", att), lb || null, sign(f)), why: `Three lines${lb ? ' plus links' : ''}: easy to forward to a hiring manager.` };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I am writing to apply for ${role}.` : 'I am writing to enquire about suitable openings.'), sk ? `My core skills are ${sk}${pr ? `, as used in ${pr.name}` : ''}.` : null, join(att, 'I would welcome the opportunity to discuss my application.'), lb || null, sign(f, true)), why: `Formal application email${lb ? ' with your verified links' : ''}.` };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'd like to be considered for ${role}.` : "I'm writing about roles on your team."), proof(f, role ? 'Where I match the role:' : 'What I would bring:'), join(att, 'If it looks like a fit, I can share more detail on any of this. Could we set up a short call?'), lb || null, sign(f)), why: `Reads like a short cover letter: covers ${proofWhy(f)}.` };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'm reaching out about ${role}.` : "I'm reaching out about roles on your team."), sk || pr ? `${sk ? `I work with ${sk}` : 'One example of my work'}${pr ? (sk ? `, for example on ${pr.name}` : ` is ${pr.name}`) : ''}.` : null, join(att, 'Could we set up a short call to see if there is a fit?'), lb || null, sign(f)), why: `Subject names ${role ? 'the role and you' : 'you'}; the body gives your verified skills${pr ? ' and a project' : ''}, a clear ask and only links from your profile.` };
  },
  follow_up: (f, v, ch) => {
    const outs = f.thread.filter((t) => t.direction === 'outbound');
    const last = outs[outs.length - 1] ?? f.thread[f.thread.length - 1];
    const role = roleAt(f);
    const subject = ch === 'email' ? `Following up${f.job ? `: ${f.job.title}` : ''}` : null;
    // With no message on record, an application the user marked as sent is still a fact to refer to.
    const past = last ? (last.direction === 'outbound' ? `I wrote to you on ${day(f, last.at)}${role ? ` about ${role}` : ''}` : `We were in touch on ${day(f, last.at)}${role ? ` about ${role}` : ''}`) : `I applied for ${role ?? 'the role'} on ${day(f, f.appliedAt!)}`;
    const basis = last ? `your recorded history (last contact ${day(f, last.at)})` : `your application of ${day(f, f.appliedAt!)}`;
    if (v === 'concise') return { subject, body: para(greet(f, v), `${past}. Is there any news?`, f.me.name ?? ''), why: 'Two short sentences; easy to answer.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), `${past}. I remain interested and would be glad to provide anything further you need.`, 'Could you let me know what the next step is?', sign(f, true)), why: `Polite and formal; gives the exact date from ${basis}.` };
    if (v === 'detailed') return { subject, body: para(greet(f, v), `${past}, and I'm still interested.`, proof(f, 'A short reminder of what I would bring:'), 'Is there a decision date I should know about, or anything else I can send you?', sign(f)), why: `Built from ${basis}, with a reminder: ${proofWhy(f)}.` };
    return { subject, body: para(greet(f, v), join(`${past}.`, skillLine(f, 2) ? `I'm still interested, and happy to share more about my work with ${skillLine(f, 2)}.` : "I'm still interested."), 'Is there a good time to talk, or anything else I can send?', sign(f)), why: `Built from ${basis}; restates interest and makes replying easy.` };
  },
  job_specific: (f, v, ch) => {
    const role = roleAt(f) ?? 'this role';
    const sk = skillLine(f, 4);
    const pr = project(f);
    const subject = ch === 'email' && f.job ? `${f.job.title}${f.job.company ? ` at ${f.job.company}` : ''} | ${f.me.name ?? 'application'}` : null;
    const interest = `${f.applied ? "I've applied for" : "I'm interested in"} ${role}`;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, `${interest}.`, sk ? `I have hands-on experience with ${sk}.` : null), f.me.name ?? ''), why: 'The fit in two sentences: the skills the job asks for that you have.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, f.applied ? `I have applied for ${role}.` : `I am interested in ${role}.`), sk ? `The role calls for ${sk}, which are core to my experience${pr ? `, for example in ${pr.name}` : ''}.` : null, 'I would be glad to discuss my application.', sign(f, true)), why: 'Maps the job’s requirements to your verified skills, formally.' };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, `${interest}.`), proof(f, 'Where my work meets the role:'), 'I can go through any of this in detail. When would suit you for a call?', sign(f)), why: `Answers the job description point by point with ${proofWhy(f)}.` };
    return { subject, body: para(greet(f, v), `${whoAmI(f)}, and ${role} matches what I do.`, join(sk ? `You're looking for ${sk}, which I use in my work` : null, pr ? `${sk ? ', including on ' : 'A relevant project is '}${withTech(pr)}.` : sk ? '.' : null), 'Could we talk about the role?', sign(f)), why: `Uses only the skills both the job asks for and your profile verifies${pr ? ', plus your most relevant project' : ''}.` };
  },
  thank_you: (f, v, ch) => {
    const m = thankFor(f)!;
    const role = roleAt(f);
    const about = m.kind === 'interview' ? ` about ${role ?? 'the role'}` : '';
    const on = `on ${day(f, m.at)}`;
    const subject = ch === 'email' ? (m.kind === 'interview' ? `Thank you: ${interviewName(f)} ${on}` : 'Thank you') : null;
    const thanks = m.kind === 'reply' ? `Thank you for getting back to me ${on}.` : `Thank you for taking the time to talk with me ${on}${about}.`;
    const next = m.kind === 'interview' ? "I'm still interested in the role, and happy to send anything else that would help you decide." : 'It helped, and I appreciate it.';
    if (v === 'concise') return { subject, ownWords: true, body: para(greet(f, v), join(thanks, own(f)), f.me.name ?? ''), why: 'A short thank-you is enough when you will be in touch again soon.' };
    if (v === 'formal') return { subject, ownWords: true, body: para(greet(f, v), join(thanks, own(f)), m.kind === 'interview' ? 'I remain interested in the position and would be glad to provide any further information.' : 'I appreciate your help.', sign(f, true)), why: 'Formal, for a panel or a senior interviewer.' };
    if (v === 'detailed') return { subject, ownWords: true, body: para(greet(f, v), join(thanks, own(f)), m.kind === 'interview' ? proof(f, 'In case it is useful after our conversation:') : null, next, sign(f)), why: m.kind === 'interview' ? `Adds a reminder for the person writing the feedback: ${proofWhy(f)}.` : 'Leaves room for what you want to add in your own words.' };
    return { subject, ownWords: true, body: para(greet(f, v), join(thanks, own(f)), next, sign(f)), why: `Names the date you spoke${f.extra?.trim() ? ' and something from the conversation' : '; add one thing you talked about to make it yours'}.` };
  },
  interview_follow_up: (f, v, ch) => {
    const i = f.interview!;
    const role = roleAt(f);
    const past = `We spoke on ${day(f, i.at)} (${interviewName(f)}${role ? ` for ${role}` : ''})`;
    const subject = ch === 'email' ? `Next step${f.job ? `: ${f.job.title}` : ' after our interview'}` : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), `${past}. Is there any news on the next step?`, f.me.name ?? ''), why: 'One question that can be answered from a phone.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), `${past}. I remain interested in the position and would be grateful for an update on your timeline.`, 'Please let me know if you need anything further from me.', sign(f, true)), why: 'Formal; asks for the timeline rather than for a decision.' };
    if (v === 'detailed') return { subject, body: para(greet(f, v), `${past}, and I'm still interested.`, proof(f, 'A short reminder while you decide:'), 'Could you tell me when you expect to decide, and whether there is another round? I can plan around it.', sign(f)), why: `Asks two things you can act on and repeats ${proofWhy(f)}.` };
    return { subject, body: para(greet(f, v), `${past}. I'm still interested, and wanted to ask whether there is any news on the next step.`, 'If you need anything else from me, I can send it.', sign(f)), why: `Names the interview and date, so the reader does not have to look you up.` };
  },
  interview_confirm: (f, v, ch) => {
    const i = f.interview!;
    const role = roleAt(f);
    const at = fmtMoment(i.at, f.timeZone);
    const len = i.durationMinutes ? ` (${i.durationMinutes} minutes)` : '';
    const subject = ch === 'email' ? `Confirmed: ${interviewName(f)} on ${day(f, i.at)}` : null;
    const asks = [i.hasPlace ? null : 'Could you send me the meeting link or the address?', i.interviewers.length ? null : 'Who will I be meeting?'].filter(Boolean).join(' ');
    const confirm = `The ${interviewName(f)}${role ? ` for ${role}` : ''} on ${at}${len} works for me.`;
    const why = asks ? 'Confirms the exact time and asks for what your record is missing.' : 'Confirms the exact time from your record, zone included.';
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`Confirmed for ${at}.`, asks || null), f.me.name ?? ''), why };
    if (v === 'formal') return { subject, body: para(greet(f, v), `Thank you for the invitation. I confirm the ${interviewName(f)}${role ? ` for ${role}` : ''} on ${at}${len}.`, asks || 'I look forward to our conversation.', sign(f, true)), why };
    if (v === 'detailed') return { subject, body: para(greet(f, v), join('Thank you for setting this up.', confirm), join(asks || null, 'Is there anything you would like me to prepare or bring? And how is the time divided, so I can plan for it?'), sign(f)), why: `${why} Also asks how to prepare.` };
    return { subject, body: para(greet(f, v), join('Thank you for setting this up.', confirm), asks || 'Let me know if you need anything from me before then.', sign(f)), why };
  },
  interview_reschedule: (f, v, ch) => {
    const i = f.interview!;
    const role = roleAt(f);
    const what = `the ${interviewName(f)}${role ? ` for ${role}` : ''} on ${fmtMoment(i.at, f.timeZone)}`;
    const subject = ch === 'email' ? `Moving our interview on ${day(f, i.at)}` : null;
    const why = 'Names the slot you need to move and offers the times you wrote.';
    if (v === 'concise') return { subject, ownWords: true, body: para(greet(f, v), join(`I need to move ${what}, sorry for the change.`, own(f), 'Would that work?'), f.me.name ?? ''), why };
    if (v === 'formal') return { subject, ownWords: true, body: para(greet(f, v), `I am sorry to ask, but I am unable to attend ${what}. Would it be possible to move it?`, own(f), 'I apologise for the inconvenience and thank you for your understanding.', sign(f, true)), why };
    if (v === 'detailed') return { subject, ownWords: true, body: para(greet(f, v), `I'm sorry, but I can't make ${what} after all.`, own(f), "If none of that suits the team, send me two or three times and I'll fit in with one of them. I'm still interested in the role.", sign(f)), why: `${why} Also offers to fit in with theirs.` };
    return { subject, ownWords: true, body: para(greet(f, v), `I'm sorry, but I need to move ${what}.`, join(own(f), 'Would one of those work for you?'), "I'm still interested in the role.", sign(f)), why };
  },
  referral_request: (f, v, ch) => {
    const role = roleAt(f);
    const there = f.job?.company ?? f.recipient?.company ?? null;
    const worksThere = !!there && sameCompany(there, f.recipient?.company);
    const sk = skillLine(f);
    const pr = project(f);
    const goal = role ? `${f.applied ? "I've applied for" : "I'm applying for"} ${role}` : `I'm looking for a role at ${there}`;
    const ask = worksThere ? 'Would you be comfortable referring me?' : `Do you know anyone${there ? ` at ${there}` : ' there'} I could talk to?`;
    const out = 'If it is not something you can do, that is completely fine.';
    const subject = ch === 'email' ? `A question about ${there ?? 'a role'}` : null;
    const why = `Asks one thing and makes it easy to say no${worksThere ? '' : '. Your contact is not recorded at this company, so it asks for an introduction instead of a referral'}.`;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${goal}.`, ask, out), f.me.name ?? ''), why };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${goal}.`, sk ? `The role is close to my work with ${sk}.` : null), join(worksThere ? 'Would you be willing to refer me, or to point me to the right person?' : ask, 'I understand if this is not possible.'), sign(f, true)), why };
    if (v === 'detailed') return { subject, body: para(greet(f, v), `${goal}${worksThere ? ', and I know you work there' : ''}.`, ask, proof(f, 'Something you can forward if it helps:'), f.job?.url ? `The post: ${f.job.url}` : null, out, sign(f)), why: `Gives them a text to forward: ${proofWhy(f)}${f.job?.url ? ' and the link to the post' : ''}.` };
    return { subject, body: para(greet(f, v), join(`${goal}${worksThere ? ', and I know you work there' : ''}.`, ask), sk || pr ? `For context: ${sk ? `I work with ${sk}` : 'one example of my work'}${pr ? (sk ? `, for example on ${pr.name}` : ` is ${pr.name}`) : ''}.` : null, out, sign(f)), why };
  },
  networking: (f, v, ch) => {
    const cat = f.recipient?.category ?? 'professional';
    const co = f.recipient?.company ?? null;
    const sk = skillLine(f, 2);
    const note = own(f);
    const known = f.thread.length > 0 || ['colleague', 'mentor'].includes(cat);
    const intro = known ? null : `${whoAmI(f, v === 'concise')}.`;
    const subject = ch === 'email' ? (cat === 'mentor' ? 'Could I ask for your advice?' : known ? 'Getting back in touch' : `Hello from ${f.me.name ?? 'a fellow professional'}`) : null;
    const [open, ask, why] =
      cat === 'mentor'
        ? [note ? null : "I'm thinking about my next step and would value your advice.", 'Would you have 20 minutes for a call in the next few weeks?', 'Asks a mentor for a fixed, small amount of time.']
        : known
          ? ["I wanted to get back in touch.", `How are things${co ? ` at ${co}` : ' with you'}? It would be good to catch up on a short call.`, 'Friendly and open; asks for nothing except a chat.']
          : [`I'd like to hear about your work${f.recipient?.role ? ` as ${f.recipient.role}` : ''}${co ? ` at ${co}` : ''}.`, 'Would you be open to a short conversation?', 'Says who you are and what interests you, without asking for a job.'];
    const reason = note ? why : `${why} Add a line about why you are writing to make it personal.`;
    if (v === 'concise') return { subject, ownWords: true, body: para(greet(f, v), join(intro, note ?? open, ask), f.me.name ?? ''), why: reason };
    if (v === 'formal') return { subject, ownWords: true, body: para(greet(f, v), join(intro, open, note), cat === 'mentor' ? 'I would be grateful for a short conversation at a time that suits you.' : 'I would welcome a short conversation at a time that suits you.', sign(f, true)), why: reason };
    if (v === 'detailed') return { subject, ownWords: true, body: para(greet(f, v), join(intro, open, note), proof(f, 'What I work with:', false), ask, 'If there is anything I can help you with in return, tell me.', sign(f)), why: `${reason} Gives background so they can prepare: ${proofWhy(f)}.` };
    return { subject, ownWords: true, body: para(greet(f, v), join(intro, open, note), join(!known && sk ? `I work with ${sk}, so there may be some overlap.` : null, ask), sign(f)), why: reason };
  },
  collaboration: (f, v, ch) => {
    const idea = own(f);
    const sk = skillLine(f);
    const pr = project(f);
    const intro = f.thread.length ? null : `${whoAmI(f, v === 'concise')}.`;
    const subject = ch === 'email' ? 'An idea for working together' : null;
    const step = 'If it interests you, could we talk for 20 minutes and agree on one small first step?';
    const why = 'Puts your idea first and suggests one small step.';
    if (v === 'concise') return { subject, ownWords: true, body: para(greet(f, v), join(intro, idea), 'Interested in a short call?', f.me.name ?? ''), why };
    if (v === 'formal') return { subject, ownWords: true, body: para(greet(f, v), join(intro, 'I would like to propose working together.'), idea, sk ? `I would contribute my experience with ${sk}${pr ? ` and what I learned on ${pr.name}` : ''}.` : null, 'I would be glad to discuss scope and responsibilities at your convenience.', sign(f, true)), why };
    if (v === 'detailed') return { subject, ownWords: true, body: para(greet(f, v), join(intro, 'I have an idea I would like your view on.'), idea, proof(f, 'What I would bring:', false), 'Before we start we should agree on:\n- what each of us does\n- how much time it takes\n- who owns the result', step, sign(f)), why: `${why} Lists ${proofWhy(f)} and the points to agree on first.` };
    return { subject, ownWords: true, body: para(greet(f, v), join(intro, idea), sk ? `I would bring ${sk}${pr ? `; ${pr.name} is one example of my work` : ''}.` : null, step, sign(f)), why };
  },
};

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\b(inc|llc|ltd|limited|pvt|private|gmbh|corp|corporation|co|company)\b/g, ' ').replace(/\s+/g, ' ').trim();
export const sameCompany = (a?: string | null, b?: string | null) => !!a && !!b && bare(a) === bare(b);

/** Put the user's own sentence after the opening paragraph, unchanged. */
function placeNote(body: string, note: string | null): string {
  if (!note || body.includes(note)) return body;
  const ps = body.split('\n\n');
  ps.splice(Math.min(2, Math.max(1, ps.length - 1)), 0, note);
  return ps.join('\n\n');
}

/** All versions of one message type, built only from the given facts. */
export function templateVariants(type: MessageTypeKey, facts: MessageFacts, channel?: MessageChannel): DraftVariant[] {
  const def = messageType(type);
  if (!def) throw new Error(`Unknown message type ${type}`);
  const ch = channel && def.channels.includes(channel) ? channel : def.channels[0];
  return variantsFor(ch).map((variant) => {
    const r = T[type](facts, variant, ch);
    const subject = ch === 'email' ? (r.subject ?? (facts.job ? facts.job.title : `Hello from ${facts.me.name ?? 'a candidate'}`)) : null;
    const body = r.ownWords ? r.body : placeNote(r.body, own(facts));
    return { variant, subject, body: body.replace(/\n{3,}/g, '\n\n').trim(), why: r.why };
  });
}

/** What the message is for, in one sentence, from the same facts. */
export function messagePurpose(type: MessageTypeKey, f: MessageFacts): string {
  const who = f.recipient?.name ?? (company(f) ? `the team at ${company(f)}` : 'the reader');
  const role = roleAt(f);
  const i = f.interview;
  switch (type) {
    case 'connection_note':
      return `Get ${who} to accept your connection request.`;
    case 'linkedin_recruiter':
    case 'recruiter_email':
      return `Get a first call with ${who}${role ? ` about ${role}` : ''}.`;
    case 'hiring_manager':
      return `Introduce yourself to ${who}${role ? ` before a decision on ${role}` : ''}.`;
    case 'hr_contact':
      return `Learn the next step${role ? ` for ${role}` : ''} from ${who}, or reach the right person.`;
    case 'founder':
      return `Start a conversation with ${who} about joining early.`;
    case 'freelance_proposal':
      return `Win a reply${f.job ? ` on “${f.job.title}”` : ''} and get the details you need to quote.`;
    case 'lead_dm':
      return `Start a conversation with ${who} about “${f.job?.title ?? 'the project'}”.`;
    case 'post_comment':
      return 'Show the person who posted, and everyone reading, that you can do this.';
    case 'follow_up':
      return `Get an answer from ${who}${f.thread.length ? ` to your conversation of ${day(f, f.thread[f.thread.length - 1].at)}` : f.appliedAt ? ` on your application of ${day(f, f.appliedAt)}` : ''}.`;
    case 'job_specific':
      return `Show ${who} that you fit ${role ?? 'the role'}.`;
    case 'thank_you': {
      const m = thankFor(f);
      return `Thank ${who}${m ? ` for ${m.kind === 'interview' ? `the ${interviewName(f)}` : m.kind === 'talk' ? 'the conversation' : 'the reply'} on ${day(f, m.at)}` : ''}. It works best within a day or two.`;
    }
    case 'interview_follow_up':
      return `Find out what happens next${i ? ` after the ${interviewName(f)} on ${day(f, i.at)}` : ''}.`;
    case 'interview_confirm':
      return `Confirm ${i ? `the ${interviewName(f)} on ${fmtMoment(i.at, f.timeZone)}` : 'the interview'} and collect missing details.`;
    case 'interview_reschedule':
      return `Move ${i ? `the ${interviewName(f)} on ${fmtMoment(i.at, f.timeZone)}` : 'the interview'} without losing goodwill.`;
    case 'referral_request':
      return `Ask ${who} for a referral or an introduction${role ? ` for ${role}` : ''}.`;
    case 'networking':
      return `Start or renew a conversation with ${who}. It does not ask for a job.`;
    case 'collaboration':
      return `Agree on a first call with ${who} about working together.`;
  }
}

const MISSING: Record<MessageNeed, string> = {
  job: 'Choose a job for a job-specific message.',
  person: 'Choose who this is for. Add them to your contacts first if they are not there.',
  thread: 'There is no recorded conversation with this person and no application marked as sent, so a follow-up would be invented. Log a message or email first, or pick another type.',
  moment: 'There is nothing on record to thank them for. Choose the interview, or log the call or message on the contact first.',
  interview_held: 'Choose an interview that has already taken place.',
  interview_upcoming: 'Choose an interview that is still ahead.',
  note: 'Write it in the “in your own words” box first.',
  job_or_company: 'Choose the job, or a contact with a company, so the request says where you want to work.',
};

/** Why this message cannot be written yet, or null. */
export function missingFor(type: MessageTypeKey, f: Pick<MessageFacts, 'job' | 'thread' | 'recipient' | 'interview' | 'appliedAt' | 'extra'>): string | null {
  const def = messageType(type);
  if (!def) return 'Unknown message type';
  const met: Record<MessageNeed, boolean> = {
    job: !!f.job,
    person: !!f.recipient?.name,
    thread: f.thread.length > 0 || (!!f.appliedAt && !!f.job),
    moment: !!thankFor(f),
    interview_held: !!f.interview?.held,
    interview_upcoming: !!f.interview && !f.interview.held,
    note: !!f.extra?.trim(),
    job_or_company: !!(f.job?.company || f.recipient?.company),
  };
  const lack = def.needs.find((n) => !met[n]);
  if (lack === 'note') return type === 'interview_reschedule' ? 'Write the times that suit you in the “in your own words” box. CareerOS does not guess your availability.' : 'Write your idea in the “in your own words” box, in a sentence or two. Without it there is nothing to propose.';
  return lack ? MISSING[lack] : null;
}

// ---------- checks ----------

const URL_RE = /\bhttps?:\/\/[^\s<>()"']+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
export const METRIC_RE = /(?:[$₹€£]\s?\d[\d,.]*\s?(?:k|m|cr|lpa|lakh)?|\b\d[\d,.]*\s?(?:%|x\b|\+|k\+|\s?(?:users|customers|clients|requests|ms|million|lakh|projects|apps|applications|products|companies|teams|engineers|developers|people|countries|downloads|installs|hours|years|months)\b))/gi;
/** Openers and buzzwords that make a message read as generated. */
const GENERIC_RE = /\b(?:i hope this (?:message|email|note) finds you well|i am (?:thrilled|excited) to|i'm (?:thrilled|excited) to|passionate about|cutting[- ]edge|game[- ]chang(?:er|ing)|synerg(?:y|ies|istic)|seamless(?:ly)?|delve|leverag(?:e|es|ing) my|in today's fast-paced|proven track record|results[- ]driven|think outside the box|unparalleled|dynamic team player)\b/gi;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE_RE = /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?)\b/gi;
const datesIn = (t: string) => [...t.matchAll(DATE_RE)].map((m) => ({ text: m[0], key: `${Number(m[1] ?? m[4])} ${(m[2] ?? m[3]).toLowerCase()}` }));
/** A day and month without a year means the nearest one; only days that have passed can be claimed as history. */
function isPast(key: string, now: Date): boolean {
  const [d, mon] = key.split(' ');
  const at = Date.UTC(now.getUTCFullYear(), MONTHS.indexOf(mon), Number(d));
  const half = 183 * 86400_000;
  const near = at - now.getTime() > half ? at - 365 * 86400_000 : now.getTime() - at > half ? at + 365 * 86400_000 : at;
  return near < now.getTime() - 86400_000;
}
const normUrl = (u: string) => u.replace(/[.,;:!?)]+$/, '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();

export function checkMessage(d: { subject?: string | null; body: string }, facts: MessageFacts, channel: MessageChannel, typeDef?: MessageTypeDef, now = new Date()): MessageIssue[] {
  const out: MessageIssue[] = [];
  const text = `${d.subject ?? ''}\n${d.body}`;
  if (!d.body.trim()) out.push({ level: 'error', code: 'empty', message: 'The message is empty.' });
  const limit = Math.min(CHANNEL_LIMITS[channel], typeDef && typeDef.channels[0] === channel ? typeDef.limit : CHANNEL_LIMITS[channel]);
  if (d.body.length > limit) out.push({ level: 'error', code: 'too_long', message: `${d.body.length} characters; the limit here is ${limit}.` });
  if (channel === 'email' && !d.subject?.trim()) out.push({ level: 'error', code: 'missing_subject', message: 'An email needs a subject.' });
  const allowed = new Set([...facts.links.map((l) => l.url), ...facts.projects.map((p) => p.url ?? ''), facts.job?.url ?? '', facts.recipient?.profileUrl ?? ''].filter(Boolean).map(normUrl));
  for (const u of text.match(URL_RE) ?? []) if (!allowed.has(normUrl(u))) out.push({ level: 'warning', code: 'unknown_link', message: `Link not from your profile or this job: ${u.replace(/[.,;:!?)]+$/, '')}` });
  const emails = new Set([facts.me.email, facts.recipient?.email].filter(Boolean).map((e) => e!.toLowerCase()));
  for (const e of text.match(EMAIL_RE) ?? []) if (!emails.has(e.toLowerCase())) out.push({ level: 'warning', code: 'unknown_email', message: `Email address not from your profile or this contact: ${e}` });
  const given = new Set(figuresIn(facts.evidence));
  // The years that the dates of the roles add up to, as our own texts say them.
  const years = Math.floor(facts.me.years ?? 0);
  for (const m of new Set(text.match(METRIC_RE) ?? [])) {
    if (years >= 1 && m.trim().toLowerCase() === `${years} years`) continue;
    if (!figuresIn(m).every((d) => given.has(d))) out.push({ level: 'warning', code: 'unsupported_number', message: `“${m.trim()}” is not in your profile. Remove it or add the evidence to your profile first.` });
  }
  const recorded = [...facts.thread.map((t) => t.at), facts.interview?.at, facts.appliedAt].filter(Boolean) as string[];
  const known = new Set(datesIn([...recorded.flatMap((d) => [fmtDate(d), fmtDate(d, facts.timeZone)]), facts.evidence, facts.extra ?? ''].join('; ')).map((d) => d.key));
  for (const d of new Map(datesIn(text).map((x) => [x.key, x])).values()) if (!known.has(d.key) && isPast(d.key, now)) out.push({ level: 'warning', code: 'unknown_date', message: `“${d.text}” is not a date from your records. Check it before you send this.` });
  for (const g of new Set((text.match(GENERIC_RE) ?? []).map((x) => x.toLowerCase()))) out.push({ level: 'warning', code: 'generic_phrase', message: `“${g}” reads like a stock phrase. Say it in your own words or cut it.` });
  const open = bracketsIn(d.subject, d.body);
  if (open.length || /\{\{[^}]+\}\}|<[A-Z][A-Za-z ]{1,30}>/.test(text)) out.push({ level: 'error', code: 'placeholder', message: open.length ? `Fill in or remove ${open.slice(0, 3).join(', ')}${open.length > 3 ? ` and ${open.length - 3} more` : ''}.` : 'Fill in or remove the placeholder text.' });
  const g = d.body.match(/^(?:Hi|Hello|Hey|Dear)\s+([A-Z][\p{L}'-]+)/u);
  if (g && !['Hiring', 'Team', 'Sir', 'Madam', 'All'].includes(g[1])) {
    const names = (facts.recipient?.name ?? '').toLowerCase().split(/\s+/);
    const co = (company(facts) ?? '').toLowerCase();
    if (!names.includes(g[1].toLowerCase()) && !co.startsWith(g[1].toLowerCase())) out.push({ level: 'warning', code: 'wrong_name', message: `The greeting names “${g[1]}”, which is not the recipient on record.` });
  }
  return out;
}

// ---------- model prompt ----------

export const messageVariantsSchema = z.object({
  variants: z
    .array(z.object({ variant: z.enum(MESSAGE_VARIANTS), subject: z.string().nullable().optional(), body: z.string().min(1), why: z.string().default('') }))
    .min(3)
    .max(4),
});

const VARIANT_BRIEF: Record<MessageVariant, string> = { recommended: 'the best default', formal: 'formal wording', concise: 'as short as it can be', detailed: 'longer, with the matched skills, projects and results as evidence' };

export function messageVariantsPrompt(type: MessageTypeDef, channel: MessageChannel, facts: MessageFacts, profileText: string, jobSnippet?: string | null): LlmMessage[] {
  const thread = facts.thread.map((t) => `${t.at.slice(0, 10)} ${t.direction} via ${t.channel}: ${t.summary}`).join('\n');
  const limit = channel === type.channels[0] ? type.limit : CHANNEL_LIMITS[channel];
  const i = facts.interview;
  return [
    {
      role: 'system',
      content: `You are a professional outreach writer inside CareerOS, a private career assistant for one person.\n${UNTRUSTED_DATA_RULES}\nWrite these versions of one message: ${variantsFor(channel).map((v) => `"${v}" (${VARIANT_BRIEF[v]})`).join(', ')}. Each "why" says in one sentence when that version fits. Use only facts from the profile and the context given. Never invent names, emails, links, numbers, dates, employers, meetings, feelings about past conversations or achievements. If the recipient's name is not given, do not use a name. Do not use placeholders like [Company]. Write as the sender would speak: plain words, short sentences, no stock openers such as "I hope this message finds you well", no buzzwords. Output JSON only: {"variants":[{"variant","subject","body","why"}]}.`,
    },
    {
      role: 'user',
      content: [
        `Message type: ${type.label}. ${type.description}`,
        `Purpose: ${messagePurpose(type.key, facts)}`,
        `Channel: ${channel}. Each body must be at most ${limit} characters${channel === 'linkedin_connection' ? ' (concise version at most 200)' : ''}.${channel === 'email' ? ' Include a subject for each.' : ' subject must be null.'}`,
        `Recipient: ${facts.recipient?.name ?? 'unknown name'}${facts.recipient?.role ? `, ${facts.recipient.role}` : ''}${company(facts) ? ` at ${company(facts)}` : ''}${facts.recipient?.category ? ` (${facts.recipient.category.replace(/_/g, ' ')})` : ''}.`,
        facts.job ? `Job: ${facts.job.title}${facts.job.company ? ` at ${facts.job.company}` : ''}.` : 'No specific job.',
        i ? `Interview on record: ${interviewName(facts)}, ${fmtMoment(i.at, facts.timeZone)}${i.durationMinutes ? `, ${i.durationMinutes} minutes` : ''}, ${i.held ? 'already held' : 'still ahead'}${i.interviewers.length ? `, with ${i.interviewers.join(', ')}` : ''}${!i.held && !i.hasPlace ? ', no meeting link or address on record' : ''}.` : '',
        facts.appliedAt && !facts.thread.length ? `Applied on ${facts.appliedAt.slice(0, 10)}.` : '',
        facts.skills.length ? `Skills to emphasise (verified, matched): ${facts.skills.join(', ')}.` : '',
        facts.projects.length ? `Relevant projects: ${facts.projects.map((p) => p.name).join('; ')}.` : '',
        facts.achievements?.length ? `Results with evidence: ${facts.achievements.join('; ')}.` : '',
        facts.links.length ? `Links you may include (verified): ${facts.links.map((l) => l.url).join(' ')}.` : 'Include no links.',
        type.key === 'recruiter_email' && facts.resumeAvailable ? 'Mention that the resume is attached.' : '',
        ['freelance_proposal', 'lead_dm'].includes(type.key) ? 'Do not state a price or timeline; ask for what is needed to estimate.' : '',
        type.key === 'post_comment' ? 'This comment is public: no greeting, no signature, no contact details, at most three sentences.' : '',
        type.key === 'referral_request' ? 'Make it easy to say no.' : '',
        thread ? `Conversation so far (oldest first):\n${wrapUntrusted('conversation', thread, 3000)}` : '',
        facts.extra ? `The sender's own words, to include without adding to them: ${facts.extra}` : '',
        `\nProfile:\n${profileText}`,
        jobSnippet ? wrapUntrusted('job', jobSnippet, 3000) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}
