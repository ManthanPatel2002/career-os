/**
 * Message templates: texts the user keeps and reuses. [Brackets] mark what changes from message to message.
 * CareerOS fills a bracket only from a record (the job, the contact, the profile). Every other bracket stays in the text
 * for the user, and a message that still holds one cannot be sent.
 */
import type { MessageChannel, MessageFacts } from './messages';

export interface MessageTemplate {
  /** Built-in key, or the id of the user's own template. */
  key: string;
  name: string;
  channel: MessageChannel;
  whenToUse: string;
  subject: string | null;
  body: string;
}

/** What CareerOS can fill, and where the value comes from. */
export const PLACEHOLDERS = [
  { label: 'Recruiter name', from: 'the contact', also: ['Name', 'First name', 'Client name'] },
  { label: 'Job title', from: 'the job', also: ['Role', 'Project title'] },
  { label: 'Company', from: 'the job or the contact', also: [] },
  { label: 'Source', from: 'the job', also: [] },
  { label: 'Job link', from: 'the job', also: [] },
  { label: 'Applied on', from: 'the application', also: ['Applied date'] },
  { label: 'Interview date', from: 'the interview', also: [] },
  { label: 'Your name', from: 'your profile', also: ['My name'] },
  { label: 'Headline', from: 'your profile', also: [] },
  { label: 'Years', from: 'your profile', also: [] },
  { label: 'Skills', from: 'your profile, matched to the job', also: [] },
  { label: 'Project', from: 'your profile, matched to the job', also: [] },
  { label: 'City', from: 'your profile', also: [] },
  { label: 'Phone', from: 'your profile', also: [] },
  { label: 'Portfolio link', from: 'your profile', also: [] },
  { label: 'GitHub link', from: 'your profile', also: [] },
  { label: 'LinkedIn link', from: 'your profile', also: [] },
  { label: 'Notice period', from: 'your preferences', also: [] },
  { label: 'Expected pay', from: 'your preferences', also: [] },
] as const;
export type PlaceholderLabel = (typeof PLACEHOLDERS)[number]['label'];

export const BUILT_IN_TEMPLATES: MessageTemplate[] = [
  {
    key: 'cold_apply',
    name: 'Cold apply email',
    channel: 'email',
    whenToUse: 'A job post lists a recruiter or careers address. It works best soon after the post appears.',
    subject: 'Application: [Job title], [Your name]',
    body: `Hi [Recruiter name],

I saw the [Job title] opening at [Company] on [Source] and would like to apply. I'm a [Headline] and work with [Skills].

Most relevant to this role: [Project]. [One line on what it does and the result]

My resume is attached. Portfolio: [Portfolio link] · GitHub: [GitHub link]
Notice period: [Notice period] · Based in [City]

Would you have 15 minutes this week for a call?

Thanks,
[Your name]
[Phone]`,
  },
  {
    key: 'connection_note',
    name: 'LinkedIn connection note',
    channel: 'linkedin_connection',
    whenToUse: 'You want to connect with the recruiter or the person who posted the job. Up to 300 characters.',
    subject: null,
    body: `Hi [Recruiter name], I saw the [Job title] role at [Company]. I work with [Skills] and would like to connect and hear more about it. Thanks, [Your name]`,
  },
  {
    key: 'freelance_dm',
    name: 'Freelance message',
    channel: 'linkedin_message',
    whenToUse: 'Someone posts that they need a developer or a freelancer. Answer the same day.',
    subject: null,
    body: `Hi [Client name],

I read your post about [Job title]. I work with [Skills], and [Project] is a similar piece of work I did.

[One line on how you would start]

Could you share the main features, the timeline and the budget you have in mind? Then I can send you a clear plan and a price.

[Your name]
[Portfolio link]`,
  },
  {
    key: 'referral_ask',
    name: 'Referral request',
    channel: 'linkedin_message',
    whenToUse: 'You know someone who works at the company.',
    subject: null,
    body: `Hi [Name],

I'm applying for the [Job title] role at [Company], and I know you work there. Would you be willing to refer me, or point me to the right person?

For context: I work with [Skills], for example on [Project]. The post: [Job link]

If this doesn't suit you, that is completely fine.

Thanks,
[Your name]`,
  },
  {
    key: 'follow_up_1',
    name: 'Follow-up 1 (after a week)',
    channel: 'email',
    whenToUse: 'You applied or wrote about a week ago and have no answer.',
    subject: 'Following up: [Job title], [Your name]',
    body: `Hi [Recruiter name],

I applied for the [Job title] role at [Company] on [Applied on] and am still very interested.

[One new thing since you applied, or why the role fits]

Is there anything else you need from me? I'm happy to talk whenever suits you.

Thanks,
[Your name]`,
  },
  {
    key: 'follow_up_2',
    name: 'Follow-up 2 (the last one)',
    channel: 'email',
    whenToUse: 'A second and last message, a week or more after the first follow-up.',
    subject: 'Re: [Job title], [Your name]',
    body: `Hi [Recruiter name],

A last short note about the [Job title] role at [Company]. If it is filled or on hold, a one-line answer would help me plan.

If it is still open, I would be glad to talk.

Thanks,
[Your name]`,
  },
  {
    key: 'thank_you',
    name: 'Thank-you after an interview',
    channel: 'email',
    whenToUse: 'On the day of the interview or the day after.',
    subject: 'Thank you: [Job title]',
    body: `Hi [Recruiter name],

Thank you for your time on [Interview date]. [One thing from the conversation that you found useful]

It made me more interested in the [Job title] role. If you need anything else from me, just ask.

Kind regards,
[Your name]`,
  },
  {
    key: 'pay_reply',
    name: 'Reply about pay and notice period',
    channel: 'linkedin_message',
    whenToUse: 'A recruiter asks for your current pay, expected pay and notice period.',
    subject: null,
    body: `Hi [Recruiter name],

Thanks for getting back to me. Here are the details:
- Current pay: [Current pay]
- Expected: [Expected pay]
- Notice period: [Notice period]

I'm free for a first call on [Days and times].

[Your name]`,
  },
];
export const builtInTemplate = (key: string) => BUILT_IN_TEMPLATES.find((t) => t.key === key);

/** A word or phrase in [brackets] that still waits for a value. Numbers such as [1] are left alone. */
export const BRACKET_RE = /\[[^\s\][\d][^\][\n]{1,90}\]/g;
export const bracketsIn = (...texts: Array<string | null | undefined>) => [...new Set(texts.flatMap((t) => t?.match(BRACKET_RE) ?? []))];

const LABELS = new Map<string, PlaceholderLabel>(PLACEHOLDERS.flatMap((p) => [p.label, ...p.also].map((l) => [l.toLowerCase(), p.label] as const)));
export type TemplateValues = Partial<Record<PlaceholderLabel, string | null>>;

const words = (xs: string[], n = 3) => {
  const a = xs.slice(0, n);
  return a.length < 2 ? (a[0] ?? null) : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const day = (iso: string, timeZone: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone });
/** "30 days", "1 month" stays as days: that is how it is recorded. Zero means now. */
export const noticeText = (days: number | null | undefined) => (days == null ? null : days === 0 ? 'available now' : `${days} day${days === 1 ? '' : 's'}`);

/** Values for the placeholders, from the same facts the message generator uses. */
export function templateValues(f: MessageFacts, x: { source?: string | null; city?: string | null; noticePeriodDays?: number | null; expectedPay?: string | null } = {}): TemplateValues {
  const link = (l: string) => f.links.find((k) => k.label === l)?.url ?? null;
  const tz = f.timeZone ?? 'UTC';
  const years = Math.floor(f.me.years ?? 0);
  return {
    'Recruiter name': f.recipient?.name?.trim().split(/\s+/)[0] ?? null,
    'Job title': f.job?.title ?? null,
    Company: f.job?.company ?? f.recipient?.company ?? null,
    Source: x.source ?? null,
    'Job link': f.job?.url ?? null,
    'Applied on': f.appliedAt ? day(f.appliedAt, tz) : null,
    'Interview date': f.interview ? day(f.interview.at, tz) : null,
    'Your name': f.me.name,
    Headline: f.me.headline,
    Years: years >= 1 ? String(years) : null,
    Skills: words(f.skills),
    Project: f.projects[0]?.name ?? null,
    City: x.city ?? null,
    Phone: f.me.phone ?? null,
    'Portfolio link': link('Portfolio') ?? link('Website'),
    'GitHub link': link('GitHub'),
    'LinkedIn link': link('LinkedIn'),
    'Notice period': noticeText(x.noticePeriodDays),
    'Expected pay': x.expectedPay ?? null,
  };
}

/** Put recorded values into the brackets. What has no record stays as it is and is listed in `open`. */
export function fillTemplate(t: Pick<MessageTemplate, 'subject' | 'body'>, values: TemplateValues) {
  const filled = new Set<string>();
  const put = (s: string) =>
    s.replace(BRACKET_RE, (m) => {
      const label = LABELS.get(m.slice(1, -1).trim().toLowerCase());
      const v = label && values[label]?.trim();
      if (!v) return m;
      filled.add(label);
      return v;
    });
  const subject = t.subject === null ? null : put(t.subject);
  const body = put(t.body);
  return { subject, body, filled: [...filled], open: bracketsIn(subject, body) };
}

/** From how many sent messages a reply rate means something. Below that only the counts are shown. */
export const REPLY_RATE_MIN = 10;
export const replyRate = (sent: number, replied: number) => (sent >= REPLY_RATE_MIN ? Math.round((100 * replied) / sent) : null);
