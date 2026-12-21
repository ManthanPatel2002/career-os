import { z } from 'zod';
import { UNTRUSTED_DATA_RULES, wrapUntrusted } from './safety';
import type { LlmMessage } from './types';

/**
 * Message generator (v2 §7): types A–H, each in three variants.
 * Templates use only the facts passed in (verified profile items, the recruiter record the user
 * entered, the job as published, the recorded thread). checkMessage() flags anything in a draft
 * (from a template edit or a model) that is not backed by those facts.
 */

export const MESSAGE_CHANNELS = ['email', 'linkedin_message', 'linkedin_connection', 'other'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_TYPE_KEYS = ['linkedin_recruiter', 'connection_note', 'hiring_manager', 'founder', 'freelance_proposal', 'recruiter_email', 'follow_up', 'job_specific'] as const;
export type MessageTypeKey = (typeof MESSAGE_TYPE_KEYS)[number];

export const MESSAGE_VARIANTS = ['recommended', 'formal', 'concise'] as const;
export type MessageVariant = (typeof MESSAGE_VARIANTS)[number];

export interface MessageTypeDef {
  key: MessageTypeKey;
  letter: string;
  label: string;
  description: string;
  channels: MessageChannel[];
  /** Hard limit for the default channel, in characters. */
  limit: number;
  subject: boolean;
  needs: Array<'recipient' | 'job' | 'thread'>;
}

export const CHANNEL_LIMITS: Record<MessageChannel, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, other: 5000 };

export const MESSAGE_TYPES: MessageTypeDef[] = [
  { key: 'linkedin_recruiter', letter: 'A', label: 'LinkedIn recruiter message', description: 'Direct message to a recruiter on LinkedIn.', channels: ['linkedin_message'], limit: 1900, subject: false, needs: [] },
  { key: 'connection_note', letter: 'B', label: 'Connection note', description: 'Note sent with a LinkedIn connection request (up to 300 characters).', channels: ['linkedin_connection'], limit: 300, subject: false, needs: [] },
  { key: 'hiring_manager', letter: 'C', label: 'Hiring-manager message', description: 'Short message to the person the role reports to.', channels: ['linkedin_message', 'email'], limit: 1900, subject: false, needs: [] },
  { key: 'founder', letter: 'D', label: 'Founder / startup note', description: 'Note to a founder at an early-stage company.', channels: ['linkedin_message', 'email'], limit: 1900, subject: false, needs: [] },
  { key: 'freelance_proposal', letter: 'E', label: 'Freelance proposal', description: 'Proposal for a freelance or contract project, pasted into the platform.', channels: ['other', 'email'], limit: 5000, subject: false, needs: [] },
  { key: 'recruiter_email', letter: 'F', label: 'Recruiter email', description: 'Email with subject, your verified links and an attachment suggestion.', channels: ['email'], limit: 20000, subject: true, needs: [] },
  { key: 'follow_up', letter: 'G', label: 'Follow-up', description: 'Follow-up based on the recorded conversation with this person.', channels: ['email', 'linkedin_message'], limit: 1900, subject: false, needs: ['thread'] },
  { key: 'job_specific', letter: 'H', label: 'Job-specific message', description: 'Message about one job, with the skills it asks for that you have.', channels: ['email', 'linkedin_message'], limit: 1900, subject: false, needs: ['job'] },
];

export const messageType = (k: string) => MESSAGE_TYPES.find((t) => t.key === k);

export interface ThreadEntry {
  at: string; // ISO date
  direction: 'outbound' | 'inbound';
  channel: string;
  summary: string;
}

export interface MessageFacts {
  me: { name: string | null; headline: string | null; years: number | null; email?: string | null; phone?: string | null };
  /** Skills to mention: job-matched verified skills first, else top profile skills. */
  skills: string[];
  projects: Array<{ name: string; url?: string | null; tech?: string[] }>;
  /** Verified profile links only. */
  links: Array<{ label: string; url: string }>;
  recipient: { name: string | null; role: string | null; company: string | null; email: string | null; profileUrl: string | null } | null;
  job: { title: string; company: string | null; url: string | null; freelance?: boolean } | null;
  thread: ThreadEntry[];
  /** Everything the profile says, for checking numbers and claims. */
  evidence: string;
  resumeAvailable?: boolean;
  /** True only when an application for this job is recorded as submitted. */
  applied?: boolean;
  extra?: string | null;
}

export interface DraftVariant {
  variant: MessageVariant;
  subject: string | null;
  body: string;
  why: string;
}

export interface MessageIssue {
  level: 'error' | 'warning';
  code: 'too_long' | 'unknown_link' | 'unknown_email' | 'unsupported_number' | 'placeholder' | 'wrong_name' | 'empty' | 'missing_subject';
  message: string;
}

// ---------- helpers ----------

const first = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;
const list = (xs: string[], n: number) => {
  const a = xs.slice(0, n);
  return a.length <= 1 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function greet(f: MessageFacts, v: MessageVariant): string {
  const n = f.recipient?.name?.trim() || null;
  if (v === 'formal') return n ? `Dear ${n},` : f.recipient?.company || f.job?.company ? `Dear ${f.recipient?.company ?? f.job?.company} team,` : 'Dear Hiring Team,';
  return n ? `Hi ${first(n)},` : 'Hello,';
}

function whoAmI(f: MessageFacts, short = false): string {
  const parts: string[] = [];
  const name = f.me.name;
  const head = f.me.headline;
  const yrs = f.me.years && f.me.years > 0 ? `${f.me.years} years of experience` : null;
  if (short) return [name ? `I'm ${name}` : 'I', head ? `${/^[aeiou]/i.test(head) ? 'an' : 'a'} ${head}` : null].filter(Boolean).join(', ');
  parts.push(name ? `I'm ${name}` : "I'm");
  if (head) parts.push(`${/^[aeiou]/i.test(head) ? 'an' : 'a'} ${head}`);
  let s = parts.join(', ');
  if (yrs) s += ` with ${yrs}`;
  return s;
}

const roleAt = (f: MessageFacts) => (f.job ? `the ${f.job.title} role${f.job.company ? ` at ${f.job.company}` : ''}` : null);
const company = (f: MessageFacts) => f.recipient?.company ?? f.job?.company ?? null;
const skillLine = (f: MessageFacts, n = 3) => (f.skills.length ? list(f.skills, n) : null);
const project = (f: MessageFacts) => f.projects[0] ?? null;
const sign = (f: MessageFacts, formal = false) => `${formal ? 'Kind regards' : 'Thanks'},\n${f.me.name ?? ''}`.trim();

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

// ---------- templates ----------

type Builder = (f: MessageFacts, v: MessageVariant, ch: MessageChannel) => { subject?: string | null; body: string; why: string };

const T: Record<MessageTypeKey, Builder> = {
  linkedin_recruiter: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f);
    const pr = project(f);
    if (v === 'concise')
      return { body: join(greet(f, v), `${whoAmI(f, true)}.`, role ? `I'm interested in ${role}${sk ? ` and work with ${sk}` : ''}.` : sk ? `I work with ${sk} and I'm open to new roles.` : "I'm open to new roles.", 'Could we have a quick chat?') + (f.me.name ? `\n${f.me.name}` : ''), why: 'Short enough to read in a notification preview; one clear ask.' };
    if (v === 'formal')
      return {
        body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I am writing to express my interest in ${role}.` : `I am exploring new opportunities${company(f) ? ` at ${company(f)}` : ''}.`), sk ? join(`My core skills include ${sk}`, pr ? `, and I recently worked on ${pr.name}.` : '.') : null, 'I would welcome the opportunity to discuss whether my background fits your current openings.', sign(f, true)),
        why: 'Full sentences and a formal greeting, for larger companies or agency recruiters.',
      };
    return {
      body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I came across ${role} and it lines up well with my work.` : `I'm exploring new roles${company(f) ? ` and ${company(f)} is on my list` : ''}.`), join(sk ? `I work mainly with ${sk}` : null, pr ? `${sk ? '; ' : ''}one example is ${pr.name}${pr.tech?.length ? ` (${list(pr.tech, 3)})` : ''}.` : sk ? '.' : null), 'Would you be open to a short call this week or next?', sign(f)),
      why: `Names the role, backs it with your matched skills${pr ? ' and a real project' : ''}, and ends with a specific ask.`,
    };
  },
  connection_note: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f, 2);
    const g = greet(f, v === 'formal' ? 'formal' : 'recommended');
    let body: string;
    if (v === 'concise') body = join(g, `${whoAmI(f, true)}.`, role ? `Interested in ${role}. Would like to connect.` : 'Would like to connect.');
    else if (v === 'formal') body = join(g, `${whoAmI(f, true)}.`, role ? `I am interested in ${role} and would appreciate connecting.` : `I would appreciate connecting${company(f) ? ` regarding opportunities at ${company(f)}` : ''}.`);
    else body = join(g, `${whoAmI(f, true)}${sk ? ` working with ${sk}` : ''}.`, role ? `I saw ${role} and would love to connect.` : `I'd love to connect${company(f) ? ` and follow ${company(f)}'s work` : ''}.`);
    return { body: clamp(body, v === 'concise' ? 200 : 300), why: v === 'concise' ? 'Under 200 characters, in case your account has the lower note limit.' : 'Fits the 300-character limit and says why you want to connect.' };
  },
  hiring_manager: (f, v, ch) => {
    const role = roleAt(f);
    const sk = skillLine(f);
    const pr = project(f);
    const subject = ch === 'email' ? (f.job ? `${f.job.title} — ${f.me.name ?? 'application'}` : `Introduction — ${f.me.name ?? ''}`.trim()) : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, role ? `${f.applied ? "I've applied for" : "I'm interested in"} ${role} and wanted to say hello directly.` : 'I wanted to introduce myself.', sk ? `I work with ${sk}.` : null), sign(f)), why: 'Two lines; respects a busy manager’s time.' };
    if (v === 'formal')
      return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `${f.applied ? 'I recently applied for' : 'I am interested in'} ${role} and wanted to introduce myself directly.` : 'I would like to introduce myself.'), sk ? join(`My experience centres on ${sk}`, pr ? `, including ${pr.name}.` : '.') : null, 'I would be grateful for the chance to discuss how I could contribute to your team.', sign(f, true)), why: 'Formal tone for managers in established companies.' };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'm interested in ${role} and wanted to reach out to you directly.` : 'I wanted to reach out directly.'), join(sk ? `The work lines up with what I do day to day: ${sk}.` : null, pr ? `A recent example is ${pr.name}${pr.tech?.length ? `, built with ${list(pr.tech, 3)}` : ''}.` : null), pr ? 'If it helps, I can walk you through that project in 15 minutes.' : 'Would you have 15 minutes for a short call?', sign(f)), why: pr ? 'Connects your real project to the role and offers something concrete.' : 'Connects your verified skills to the role and makes a concrete offer.' };
  },
  founder: (f, v, ch) => {
    const co = company(f);
    const sk = skillLine(f);
    const pr = project(f);
    const subject = ch === 'email' ? `${f.me.headline ?? 'Engineer'}${co ? ` for ${co}` : ''}` : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, co ? `I'd like to help build ${co}.` : "I'd like to help build what you're working on.", sk ? `I ship with ${sk}.` : null, 'Open to a quick chat?'), f.me.name ?? ''), why: 'Startup founders read fast; this is one breath long.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, co ? `I am interested in joining ${co} at this stage.` : 'I am interested in joining an early-stage team.'), sk ? join(`I work across ${sk}`, pr ? `, and built ${pr.name}.` : '.') : null, 'I would appreciate the chance to learn more about your plans and how I could contribute.', sign(f, true)), why: 'More formal, for founders of funded or enterprise-focused startups.' };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, co ? `I've been following ${co} and would like to help build it.` : "I'd like to help build what you're working on."), join(sk ? `I'm hands-on across ${sk}` : null, pr ? `${sk ? ' — ' : ''}for example ${pr.name}.` : sk ? '.' : null), 'Happy to start with a small, well-defined piece of work so you can see how I operate.', sign(f)), why: 'Shows you can own work end to end and lowers the risk for a small team.' };
  },
  freelance_proposal: (f, v) => {
    const title = f.job?.title ?? 'your project';
    const what = f.job ? `“${title}”` : title;
    const sk = skillLine(f, 4);
    const pr = project(f);
    const links = f.links.filter((l) => /github|portfolio|website/i.test(l.label));
    if (v === 'concise') return { body: para(greet(f, v), join(`${whoAmI(f, true)}.`, `I can help with ${what}${sk ? ` using ${sk}` : ''}.`), 'Could you share the main deliverable and your timeline? I will reply with a plan and an estimate.', f.me.name ?? ''), why: 'Short opener that asks for the details needed to quote properly.' };
    const plan = ['1. Confirm requirements and acceptance criteria with you.', '2. Build in small milestones you can review.', '3. Hand over code, setup notes and a short walkthrough.'].join('\n');
    if (v === 'formal') return { body: para(greet(f, v), join(`${whoAmI(f)}.`, `I have read the brief${f.job ? ` for “${title}”` : ''} and would like to submit a proposal.`), sk ? `Relevant skills: ${sk}.` : null, pr ? `Relevant work: ${pr.name}${pr.url ? ` (${pr.url})` : ''}.` : null, `Proposed approach:\n${plan}`, 'I will confirm price and timeline once we agree on scope.', links.length ? linksBlock({ ...f, links }) : null, sign(f, true)), why: `Structured proposal with approach${pr ? ' and evidence' : ''}; price left for you to set.` };
    return { body: para(greet(f, v), join(`${whoAmI(f)}.`, `I read your post${f.job ? ` “${title}”` : ''} and would like to help.`), join(sk ? `I'd build it with ${sk}.` : null, pr ? `Similar work: ${pr.name}${pr.url ? ` — ${pr.url}` : ''}.` : null), `How I'd approach it:\n${plan}`, 'A couple of questions before I estimate: what is the deadline, and is there existing code to build on?', sign(f)), why: `Shows a plan${pr ? ' and relevant proof' : ''}, and asks the questions that decide the estimate. No price is invented.` };
  },
  recruiter_email: (f, v) => {
    const role = roleAt(f);
    const sk = skillLine(f, 4);
    const pr = project(f);
    const subject = f.job ? `${f.job.title}${f.job.company ? ` — ${f.job.company}` : ''} | ${f.me.name ?? 'Application'}` : `${f.me.headline ?? 'Candidate'} — ${f.me.name ?? ''}`.trim();
    const att = f.resumeAvailable ? 'My resume is attached.' : null;
    const lb = linksBlock(f);
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'd like to be considered for ${role}.` : "I'm open to new roles and would like to be considered for suitable openings.", att), lb || null, sign(f)), why: 'Three lines plus links: easy to forward to a hiring manager.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I am writing to apply for ${role}.` : 'I am writing to enquire about suitable openings.'), sk ? join(`My core skills are ${sk}`, pr ? `, demonstrated in ${pr.name}.` : '.') : null, join(att, 'I would welcome the opportunity to discuss my application.'), lb || null, sign(f, true)), why: 'Formal application email with your verified links.' };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, role ? `I'm reaching out about ${role}.` : "I'm reaching out about roles on your team."), join(sk ? `I work with ${sk}` : null, pr ? `${sk ? ', and ' : ''}recently built ${pr.name}.` : sk ? '.' : null), join(att, 'Could we set up a short call to see if there is a fit?'), lb || null, sign(f)), why: `Subject names the role and you; body gives your verified skills${pr ? ' and a project' : ''}, a clear ask and only links from your profile.` };
  },
  follow_up: (f, v, ch) => {
    const outs = f.thread.filter((t) => t.direction === 'outbound');
    const last = outs[outs.length - 1] ?? f.thread[f.thread.length - 1];
    const topic = roleAt(f) ?? (last ? `my message` : 'our conversation');
    const when = last ? fmtDate(last.at) : null;
    const subject = ch === 'email' ? `Following up${f.job ? `: ${f.job.title}` : ''}` : null;
    const ref = when ? `on ${when}` : 'recently';
    if (v === 'concise') return { subject, body: para(greet(f, v), `Just following up on ${topic} — I wrote ${ref}. Is there any update?`, f.me.name ?? ''), why: 'One line; easy to answer.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), `I am following up on ${last && last.direction === 'outbound' ? 'my message' : 'our conversation'} ${ref} regarding ${topic}. I remain very interested and would be glad to provide anything further you need.`, sign(f, true)), why: 'Polite and formal; references the exact date from your recorded history.' };
    return { subject, body: para(greet(f, v), join(`I wanted to follow up on ${topic} — I wrote ${ref}.`, skillLine(f, 2) ? `I'm still very interested, and happy to share more about my work with ${skillLine(f, 2)}.` : "I'm still very interested."), 'Is there a good time to talk, or anything else I can send?', sign(f)), why: `Built from your recorded history${when ? ` (last contact ${when})` : ''}; restates interest and makes replying easy.` };
  },
  job_specific: (f, v, ch) => {
    const role = roleAt(f) ?? 'this role';
    const sk = skillLine(f, 4);
    const pr = project(f);
    const subject = ch === 'email' && f.job ? `${f.job.title}${f.job.company ? ` at ${f.job.company}` : ''} — ${f.me.name ?? 'application'}` : null;
    if (v === 'concise') return { subject, body: para(greet(f, v), join(`${whoAmI(f, true)}.`, `${f.applied ? "I've applied for" : "I'm interested in"} ${role}${sk ? ` — I have hands-on experience with ${sk}` : ''}.`), f.me.name ?? ''), why: 'One sentence of fit: the skills the job asks for that you have.' };
    if (v === 'formal') return { subject, body: para(greet(f, v), join(`${whoAmI(f)}.`, `I am interested in ${role}.`), sk ? join(`The role calls for ${sk}, which are core to my experience`, pr ? `, for example in ${pr.name}.` : '.') : null, 'I would be glad to discuss my application.', sign(f, true)), why: 'Maps the job’s requirements to your verified skills, formally.' };
    return { subject, body: para(greet(f, v), join(`${whoAmI(f)}, and ${role} matches what I do.`), join(sk ? `You're looking for ${sk} — those are skills I use in my work` : null, pr ? `${sk ? ', including on ' : 'A relevant project is '}${pr.name}${pr.tech?.length ? ` (${list(pr.tech, 3)})` : ''}.` : sk ? '.' : null), 'Could we talk about the role?', sign(f)), why: `Uses only the skills both the job asks for and your profile verifies${pr ? ', plus your most relevant project' : ''}.` };
  },
};

/** Three variants of one message type, built only from the given facts. */
export function templateVariants(type: MessageTypeKey, facts: MessageFacts, channel?: MessageChannel): DraftVariant[] {
  const def = messageType(type);
  if (!def) throw new Error(`Unknown message type ${type}`);
  const ch = channel && def.channels.includes(channel) ? channel : def.channels[0];
  return MESSAGE_VARIANTS.map((variant) => {
    const r = T[type](facts, variant, ch);
    const subject = def.subject || ch === 'email' ? (r.subject ?? (facts.job ? facts.job.title : `Hello from ${facts.me.name ?? 'a candidate'}`)) : null;
    return { variant, subject, body: r.body.replace(/\n{3,}/g, '\n\n').trim(), why: r.why };
  });
}

export function missingFor(type: MessageTypeKey, facts: Pick<MessageFacts, 'job' | 'thread' | 'recipient'>): string | null {
  const def = messageType(type);
  if (!def) return 'Unknown message type';
  if (def.needs.includes('job') && !facts.job) return 'Choose a job for a job-specific message.';
  if (def.needs.includes('thread') && !facts.thread.length) return 'There is no recorded conversation with this person yet, so a follow-up would be invented. Log a message or email first, or pick another type.';
  return null;
}

// ---------- checks ----------

const URL_RE = /\bhttps?:\/\/[^\s<>()"']+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
export const METRIC_RE = /(?:[$₹€£]\s?\d[\d,.]*\s?(?:k|m|cr|lpa|lakh)?|\b\d[\d,.]*\s?(?:%|x\b|\+|k\+|\s?(?:users|customers|clients|requests|ms|million|lakh|projects|apps|applications|products|companies|teams|engineers|developers|people|countries|downloads|installs|hours|years|months)\b))/gi;
const normUrl = (u: string) => u.replace(/[.,;:!?)]+$/, '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();

export function checkMessage(d: { subject?: string | null; body: string }, facts: MessageFacts, channel: MessageChannel, typeDef?: MessageTypeDef): MessageIssue[] {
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
  const ev = facts.evidence.toLowerCase();
  for (const m of new Set(text.match(METRIC_RE) ?? [])) {
    const core = m.replace(/\s+/g, ' ').trim().toLowerCase();
    const digits = core.match(/\d[\d,.]*/)?.[0] ?? '';
    if (digits && !ev.includes(core) && !ev.includes(digits)) out.push({ level: 'warning', code: 'unsupported_number', message: `“${m.trim()}” is not in your profile. Remove it or add the evidence to your profile first.` });
  }
  if (/\[[A-Z][^\]]{1,40}\]|\{\{[^}]+\}\}|<[A-Z][A-Za-z ]{1,30}>/.test(text)) out.push({ level: 'error', code: 'placeholder', message: 'Fill in or remove the placeholder text.' });
  const g = d.body.match(/^(?:Hi|Hello|Hey|Dear)\s+([A-Z][\p{L}'-]+)/u);
  if (g && !['Hiring', 'Team', 'Sir', 'Madam', 'All'].includes(g[1])) {
    const known = (facts.recipient?.name ?? '').toLowerCase().split(/\s+/);
    const co = (company(facts) ?? '').toLowerCase();
    if (!known.includes(g[1].toLowerCase()) && !co.startsWith(g[1].toLowerCase())) out.push({ level: 'warning', code: 'wrong_name', message: `The greeting names “${g[1]}”, which is not the recipient on record.` });
  }
  return out;
}

// ---------- model prompt ----------

export const messageVariantsSchema = z.object({
  variants: z
    .array(z.object({ variant: z.enum(MESSAGE_VARIANTS), subject: z.string().nullable().optional(), body: z.string().min(1), why: z.string().default('') }))
    .length(3),
});

export function messageVariantsPrompt(type: MessageTypeDef, channel: MessageChannel, facts: MessageFacts, profileText: string, jobSnippet?: string | null): LlmMessage[] {
  const thread = facts.thread.map((t) => `${t.at.slice(0, 10)} ${t.direction} via ${t.channel}: ${t.summary}`).join('\n');
  const limit = channel === type.channels[0] ? type.limit : CHANNEL_LIMITS[channel];
  return [
    {
      role: 'system',
      content: `You are a professional outreach writer inside CareerOS, a private career assistant for one candidate.\n${UNTRUSTED_DATA_RULES}\nWrite three variants of one message: "recommended" (best default), "formal", and "concise". Each "why" says in one sentence why that variant fits. Use only facts from the candidate profile and the context given. Never invent names, emails, links, numbers, metrics, employers, dates or achievements. If the recipient's name is not given, do not use a name. Do not use placeholders like [Company]. Output JSON only: {"variants":[{"variant","subject","body","why"}]}.`,
    },
    {
      role: 'user',
      content: [
        `Message type: ${type.letter} — ${type.label}: ${type.description}`,
        `Channel: ${channel}. Each body must be at most ${limit} characters${channel === 'linkedin_connection' ? ' (concise variant at most 200)' : ''}.${channel === 'email' ? ' Include a subject for each.' : ' subject must be null.'}`,
        `Recipient: ${facts.recipient?.name ?? 'unknown name'}${facts.recipient?.role ? `, ${facts.recipient.role}` : ''}${company(facts) ? ` at ${company(facts)}` : ''}.`,
        facts.job ? `Job: ${facts.job.title}${facts.job.company ? ` at ${facts.job.company}` : ''}.` : 'No specific job.',
        facts.skills.length ? `Skills to emphasise (verified, matched): ${facts.skills.join(', ')}.` : '',
        facts.projects.length ? `Relevant projects: ${facts.projects.map((p) => p.name).join('; ')}.` : '',
        facts.links.length ? `Links you may include (verified): ${facts.links.map((l) => l.url).join(' ')}.` : 'Include no links.',
        type.key === 'recruiter_email' && facts.resumeAvailable ? 'Mention that the resume is attached.' : '',
        type.key === 'freelance_proposal' ? 'Do not state a price or timeline; ask for what is needed to estimate.' : '',
        thread ? `Conversation so far (oldest first):\n${thread}` : '',
        facts.extra ? `Candidate's note: ${facts.extra}` : '',
        `\nCandidate profile:\n${profileText}`,
        jobSnippet ? wrapUntrusted('job', jobSnippet, 3000) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}
