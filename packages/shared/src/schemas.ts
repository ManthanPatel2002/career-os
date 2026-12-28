import { LINE_STYLES } from './achievement-text';
import { EVIDENCE_KINDS } from './evidence';
import { isRealDay, isTimeZone, zoneName } from './time';
import { ALERT_CHANNELS, DAILY_LIMITS } from './alerts';
import { LANES } from './scan';
import { AUTHOR_TYPES, POST_KINDS } from './posts';
import { RISK_LEVELS } from './post-risk';
import { JOB_ORIGINS } from './constants';
import { DETAIL_KEYS, EXTRA_KEYS, RESUME_LANGUAGES, RESUME_SECTIONS, RESUME_TYPES } from './resume';
import { z } from 'zod';
import {
  ACHIEVEMENT_CATEGORIES,
  APPLY_METHOD_LABELS,
  APPLICATION_STATUSES,
  EMPLOYMENT_TYPES,
  INTERVIEW_TYPES,
  JOB_STATUSES,
  OPPORTUNITY_KINDS,
  OUTREACH_CHANNELS,
  OUTREACH_STATUSES,
  PROFILE_ITEM_TYPES,
  RECRUITER_STATUSES,
  VERIFICATION_STATES,
  WORK_MODES,
  COMPANY_STAGES,
  CONTACT_CATEGORIES,
  RESEARCH_TOPICS,
  KNOWLEDGE_SOURCES,
  type KnowledgeSource,
  INTERACTION_CHANNELS,
  GOAL_HORIZONS,
  GOAL_KIND_LABELS,
  GOAL_STATUS_LABELS,
  INTERVIEW_STAGE_LABELS,
  JOURNAL_KIND_LABELS,
  LEARNING_STATUS_LABELS,
  LEARNING_TYPE_LABELS,
  MOCK_LEVELS,
  REVIEW_TYPES,
  CLIENT_PROJECT_STATUSES,
  CURRENCIES,
  PRESENCE_TYPES,
  PRICING_LABELS,
} from './constants';
import type { ExportFormat, ZipContents } from './resume-export';

const optStr = (max = 500) => z.string().trim().max(max).optional().nullable();
/**
 * The schema for a partial update. Plain `.partial()` still fills in `.default()` values for missing fields, so an edit of
 * one field would silently reset others. Here a missing field stays missing.
 */
export function updateOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(Object.entries(schema.shape).map(([k, f]) => [k, (f instanceof z.ZodDefault ? (f.unwrap() as z.ZodType) : (f as unknown as z.ZodType)).optional()]));
  return z.object(shape) as unknown as z.ZodType<Partial<z.infer<z.ZodObject<S>>>>;
}

/** The keys of a label map as an enum. */
const keysOf = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]];
const objectId = z.string().regex(/^[a-f0-9]{24}$/);

const url = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Must start with http:// or https://')
  .optional()
  .nullable();
/** One day of the calendar, for example 2026-12-28. */
export const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine(isRealDay, 'There is no such day');
const day = daySchema;
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}(-\d{2})?([T ].*)?$/, 'Use YYYY-MM or YYYY-MM-DD')
  .refine(isRealDay, 'There is no such day')
  .optional()
  .nullable();

export const timeZoneSchema = z.string().max(60).refine(isTimeZone, 'Unknown time zone').transform(zoneName);

export const registerSchema = z.object({
  /** The browser's time zone, so that days and schedules start out right. */
  timeZone: z.string().max(60).optional(),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z
    .string()
    .min(10, 'At least 10 characters')
    .max(200)
    .refine((p) => /[a-z]/i.test(p) && /\d/.test(p), 'Use letters and at least one number'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: registerSchema.shape.password,
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().max(40).optional(),
  q: z.string().trim().max(200).optional(),
});
export type Pagination = z.infer<typeof paginationSchema>;

const locTerm = z.string().trim().min(2).max(60);
/** Location preferences: a home country and up to three priority areas (tiers 1-3). */
export const locationPreferencesSchema = z.object({
  homeCountry: z.object({
    name: z.string().trim().min(2).max(60),
    code: z.string().trim().regex(/^[a-zA-Z]{2}$/, 'Use a two-letter country code'),
    terms: z.array(locTerm).max(80),
    regionTerms: z.array(locTerm).max(20).default([]),
  }),
  areas: z.array(z.object({ label: z.string().trim().min(2).max(60), terms: z.array(locTerm).max(40) })).max(3),
});

export const resumeDesignSchema = z.object({
  font: z.string().max(40).nullable(), size: z.number().min(8).max(13).nullable(), spacing: z.number().min(0.8).max(1.6).nullable(), margin: z.number().min(24).max(90).nullable(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(), pageSize: z.enum(['A4', 'LETTER']).nullable(), photo: z.boolean().nullable(), pictures: z.boolean().nullable(), pageNumbers: z.boolean().nullable(),
  dateStyle: z.enum(['long', 'short', 'number', 'year']).nullable(), breakBefore: z.array(z.string().max(40)).max(30).nullable(),
}).partial();
/** What a new resume begins with. */
export const resumeDefaultsSchema = z.object({ template: z.string().max(40).regex(/^[a-z-]+$/).nullable(), language: z.enum(keysOf(RESUME_LANGUAGES)).nullable(), country: optStr(80), design: resumeDesignSchema.nullable() }).partial();
export const profileSchema = z.object({
  fullName: optStr(120),
  headline: optStr(200),
  summary: optStr(4000),
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal('')),
  phone: optStr(40),
  location: optStr(200),
  city: optStr(120),
  state: optStr(120),
  country: optStr(120),
  links: z
    .object({ github: url, linkedin: url, portfolio: url, website: url, naukri: url })
    .partial()
    .optional(),
  /** Other public profiles, with the name you give them. */
  otherLinks: z.array(z.object({ label: z.string().trim().min(1).max(60), url: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, 'Must start with http:// or https://') })).max(10).optional(),
  /** The day you last updated your profile on Naukri, as you say it. */
  naukriUpdatedAt: z.string().datetime().nullable().optional(),
  softSkills: z.array(z.string().trim().max(80)).max(50).optional(),
  totalYearsExperience: z.number().min(0).max(60).optional().nullable(),
  preferences: z
    .object({
      locationTiers: z.array(z.number().int().min(0).max(8)).max(9),
      locations: locationPreferencesSchema,
      careerFields: z.array(z.string().trim().max(40)).max(5),
      includeInternationalOnsite: z.boolean().optional(),
      countries: z.array(z.string().trim().max(60)).max(30).optional(),
      radiusKm: z.number().int().min(0).max(500).nullable().optional(),
      remoteTimezones: z.array(z.string().trim().max(40)).max(20).optional(),
      jobTitles: z.array(z.string().trim().min(1).max(120)).max(60),
      employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).max(7),
      workModes: z.array(z.enum(WORK_MODES)).max(4),
      expectedSalaryMin: z.number().min(0).max(1e9).nullable(),
      expectedSalaryMax: z.number().min(0).max(1e9).nullable(),
      currentSalary: z.number().min(0).max(1e9).nullable(),
      salaryCurrency: z.string().trim().max(5),
      noticePeriodDays: z.number().int().min(0).max(365).nullable(),
      /** What you ask for an hour of freelance work. */
      freelanceRate: z.number().min(0).max(1e7).nullable(),
      freelanceCurrency: z.string().trim().max(5),
      openToRelocation: z.boolean(),
      minMatchScore: z.number().int().min(0).max(100),
      resume: resumeDefaultsSchema.nullable(),
    })
    .partial()
    .optional(),
});
export type ProfileInput = z.infer<typeof profileSchema>;

/** A pointer to something that backs a claim: a record in CareerOS, or an https page. */
export const evidenceRefSchema = z
  .object({
    kind: z.enum(EVIDENCE_KINDS),
    id: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable(),
    url: z.string().trim().url().max(500).regex(/^https:\/\//i, 'Use an https link').optional().nullable(),
    label: optStr(200),
  })
  .refine((r) => (r.kind === 'link' ? !!r.url : !!r.id), { message: 'A link needs a url; other evidence needs an id' });

/** Further facts of an entry: roles have a team size, projects a role and a problem, education a field. */
export const itemDetailsSchema = z.object({
  teamSize: z.number().int().min(1).max(100_000).nullable(),
  projectType: z.string().trim().max(80).nullable(),
  role: z.string().trim().max(120).nullable(),
  problem: z.string().trim().max(1000).nullable(),
  architecture: z.string().trim().max(1000).nullable(),
  features: z.array(z.string().trim().min(1).max(200)).max(20).nullable(),
  repoUrl: url,
  demoUrl: url,
  state: z.enum(['planned', 'in_progress', 'finished', 'paused']).nullable(),
  field: z.string().trim().max(160).nullable(),
  picture: z.string().max(80).regex(/^[a-z0-9.-]+$/).nullable(),
}).partial();

export const profileItemSchema = z.object({
  type: z.enum(PROFILE_ITEM_TYPES),
  title: z.string().trim().min(1).max(200),
  organization: optStr(200),
  location: optStr(200),
  startDate: isoDate,
  endDate: isoDate,
  current: z.boolean().optional(),
  description: optStr(6000),
  bullets: z.array(z.string().trim().max(1000)).max(40).optional(),
  skills: z.array(z.string().trim().max(80)).max(80).optional(),
  url: url,
  level: optStr(60),
  category: optStr(80),
  verification: z.enum(VERIFICATION_STATES).optional(),
  evidence: z.array(z.string().trim().max(500)).max(30).optional(),
  /** Skills: your own rating, 1 Learning to 5 Expert. */
  proficiency: z.number().int().min(1).max(5).optional().nullable(),
  /** Certifications: the start date is the issue date. */
  expiresAt: isoDate,
  credentialId: optStr(120),
  order: z.number().int().optional(),
  /** Projects: false keeps it in the profile but out of resumes, messages and answers to employers. */
  inApplications: z.boolean().optional(),
  /** Roles: full-time, contract and so on. */
  employmentType: z.enum(EMPLOYMENT_TYPES).optional().nullable(),
  /** A certificate, letter or page that shows this entry is true. */
  evidenceRefs: z.array(evidenceRefSchema).max(10).optional(),
  details: itemDetailsSchema.nullable().optional(),
});
export type ProfileItemInput = z.infer<typeof profileItemSchema>;
/** An entry of the kind “extra” has to say which one it is. */
export const extraKindMissing = (i: { type?: string; category?: string | null }) => i.type === 'extra' && !(EXTRA_KEYS as string[]).includes(i.category ?? '');
export const profileItemUpdateSchema = updateOf(profileItemSchema);

export const achievementSchema = z.object({
  title: z.string().trim().min(3).max(200),
  situation: optStr(2000),
  task: optStr(2000),
  action: optStr(3000),
  result: optStr(2000),
  date: isoDate,
  skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  evidenceRefs: z.array(evidenceRefSchema).max(20).optional(),
  metrics: z.array(z.object({ claim: z.string().trim().min(1).max(200), evidenceIndex: z.number().int().min(0).max(19).optional().nullable(), basis: optStr(500) })).max(20).optional(),
  /** `public` may also stand in the portfolio entry of its project; `shareable` only in applications. */
  visibility: z.enum(['private', 'shareable', 'public']).optional(),
  category: z.enum(keysOf(ACHIEVEMENT_CATEGORIES)).optional().nullable(),
  /** The role and the project it belongs to. */
  employerId: objectId.optional().nullable(),
  projectId: objectId.optional().nullable(),
  /** One line for a resume, chosen by the user. */
  line: optStr(600),
});
export type AchievementInput = z.infer<typeof achievementSchema>;
export const achievementLineSchema = achievementSchema.pick({ situation: true, task: true, action: true, result: true, skills: true, metrics: true, evidenceRefs: true }).extend({ title: optStr(200), style: z.enum(LINE_STYLES).default('standard') });
/** The weekly question about new achievements. */
export const captureSchema = z.object({ enabled: z.boolean(), weekday: z.number().int().min(0).max(6), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 18:00') });

export const jobImportSchema = z.object({
  url: url,
  title: z.string().trim().min(2).max(300),
  company: optStr(200),
  location: optStr(300),
  description: z.string().trim().min(20, 'Paste the full description').max(60000),
  kind: z.enum(OPPORTUNITY_KINDS).default('job'),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  remote: z.boolean().optional(),
  postedAt: isoDate,
  sourceName: optStr(80),
  authorName: optStr(200),
  contact: optStr(300),
  budget: optStr(120),
  deadline: isoDate,
});
export type JobImportInput = z.infer<typeof jobImportSchema>;

export const hiringPostSchema = z.object({
  url: url,
  text: z.string().trim().min(20).max(20000),
  sourceName: optStr(80),
});

// ---------- posts ----------
const pick = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional();
const postUrl = z.string().trim().max(2000).refine((u) => /^https?:\/\/\S+$/i.test(u), 'Use an address that starts with https://').optional().nullable().or(z.literal(''));
const postAuthor = { authorName: optStr(160), authorUrl: postUrl, authorHeadline: optStr(300) };
/** A post you add: its text, or its address, or both. */
export const postAddSchema = z.object({ text: z.string().max(60_000).optional(), url: postUrl, platform: z.string().max(30).regex(/^[a-z_]+$/).optional().nullable(), postedAt: isoDate, ...postAuthor })
  .refine((b) => (b.text?.trim().length ?? 0) >= 20 || (!b.text?.trim() && !!b.url), { message: 'Paste the text of the post (at least 20 characters), or give its address.', path: ['text'] });
const openingEdit = z.object({
  title: z.string().trim().min(2).max(200).optional(), company: pick(z.string().trim().max(200)), places: pick(z.array(z.string().trim().min(1).max(80)).max(10)), work: pick(z.enum(WORK_MODES)), employment: pick(z.enum(EMPLOYMENT_TYPES)),
  years: pick(z.object({ min: z.number().min(0).max(60).nullable(), max: z.number().min(0).max(60).nullable() })), pay: pick(z.object({ min: z.number().min(0).max(1e10).nullable(), max: z.number().min(0).max(1e10).nullable(), currency: z.string().trim().max(5).nullable(), period: z.enum(['year', 'month', 'week', 'day', 'hour']).nullable() })),
  skills: pick(z.array(z.string().trim().min(1).max(60)).max(40)), preferred: pick(z.array(z.string().trim().min(1).max(60)).max(40)), education: pick(z.string().trim().max(200)), duration: pick(z.string().trim().max(80)), deadline: pick(day), joining: pick(z.string().trim().max(120)), removed: z.boolean().optional(),
});
export const postEditSchema = z.object({
  text: z.string().trim().min(20).max(60_000).optional(), url: postUrl, postedAt: isoDate, ...postAuthor, kind: z.enum(POST_KINDS).optional(), openings: z.record(z.string().max(200), openingEdit).optional(), added: z.array(openingEdit.extend({ title: z.string().trim().min(2).max(200) })).max(12).optional(),
  publisher: z.object({ name: pick(z.string().trim().max(160)), type: pick(z.enum(AUTHOR_TYPES)), email: pick(z.string().trim().email().max(200)), phone: pick(z.string().trim().max(40)), link: pick(z.string().trim().url().max(2000)) }).optional(),
});

export const jobQuerySchema = paginationSchema.extend({
  tier: z.coerce.number().int().min(0).max(8).optional(),
  kind: z.enum(OPPORTUNITY_KINDS).optional(),
  kinds: z.string().max(100).optional(),
  status: z.enum(JOB_STATUSES).optional(),
  source: z.string().max(60).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  workMode: z.enum(WORK_MODES).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  saved: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  startup: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  postedWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  lane: z.enum(LANES).optional(),
  /** Saved in the last 24 hours. */
  fresh: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** Asks for at most this many years. Listings that state none are kept. */
  maxYears: z.coerce.number().int().min(0).max(40).optional(),
  hideApplied: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  origin: z.enum(JOB_ORIGINS).optional(),
  /** Who wrote the post. `recruiters`: HR, recruiters and agencies. */
  author: z.enum(['recruiters', 'founder']).optional(),
  platform: z.string().max(30).optional(),
  title: z.string().trim().max(120).optional(),
  company: z.string().trim().max(120).optional(),
  /** Name of the person who posted it, or of a contact linked to it. */
  recruiter: z.string().trim().max(120).optional(),
  /** Every one of these must be asked for, separated by commas. */
  skills: z.string().trim().max(300).optional(),
  place: z.string().trim().max(120).optional(),
  /** Yearly pay, in the currency given. Openings that state none are left out. */
  payMin: z.coerce.number().min(0).max(1e10).optional(),
  payMax: z.coerce.number().min(0).max(1e10).optional(),
  payCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  /** Asks for at least this many years. */
  minYears: z.coerce.number().int().min(0).max(40).optional(),
  hasContact: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  hasLink: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** `ask`: suspicious or high risk. */
  risk: z.enum([...RISK_LEVELS, 'ask']).optional(),
  /** Checked by you, or not. */
  verified: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** Also those that are closed or expired, or only those. */
  over: z.enum(['with', 'only']).optional(),
  /** With `minScore`: keep posts that say too little for a score. */
  unscored: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** Also count listings and posts under the same filters. */
  counts: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
export type JobQuery = z.infer<typeof jobQuerySchema>;

export const searchRunSchema = z.object({
  sources: z.array(z.string().max(60)).max(30).optional(),
  titles: z.array(z.string().trim().max(120)).max(30).optional(),
  tiers: z.array(z.number().int().min(1).max(8)).max(8).optional(),
  includeFreelance: z.boolean().optional(),
});

export const applicationSchema = z.object({
  jobId: z.string().max(40).optional().nullable(),
  title: z.string().trim().min(1).max(300),
  company: z.string().trim().min(1).max(200),
  url: url,
  source: optStr(80),
  status: z.enum(APPLICATION_STATUSES).default('discovered'),
  appliedAt: isoDate,
  followUpAt: isoDate,
  resumeVersionId: z.string().max(40).optional().nullable(),
  coverLetterId: z.string().max(40).optional().nullable(),
  recruiterIds: z.array(z.string().max(40)).max(20).optional(),
  notes: optStr(10000),
  salary: optStr(120),
  location: optStr(200),
  mode: z.enum(['assisted', 'api', 'external']).optional(),
});
export const applicationUpdateSchema = updateOf(applicationSchema.extend({
  /** Another resume in place of the attached one happens only when the person says so. */
  confirmReplace: z.boolean().optional(),
  /** Take the newest approved version of the resume that is attached. */
  newestVersion: z.boolean().optional(),
}));
export const applicationStatusSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  note: optStr(2000),
  /** Required when moving to "applied": the user confirms THEY submitted it. */
  confirmSubmittedByUser: z.boolean().optional(),
  /** Optional evidence for "applied": where you submitted it, the site's reference, and when. */
  method: z.enum(Object.keys(APPLY_METHOD_LABELS) as [keyof typeof APPLY_METHOD_LABELS, ...Array<keyof typeof APPLY_METHOD_LABELS>]).optional(),
  reference: optStr(120),
  submittedAt: z.string().datetime({ offset: true }).optional(),
});

export const recruiterSchema = z.object({
  name: z.string().trim().min(1).max(160),
  company: optStr(200),
  role: optStr(160),
  linkedinUrl: url,
  /** A public profile somewhere else, and where. */
  profileUrl: url,
  platform: optStr(30),
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal('')),
  phone: optStr(40),
  publicInfo: optStr(4000),
  sourceUrl: url,
  status: z.enum(RECRUITER_STATUSES).default('new'),
  nextFollowUpAt: isoDate,
  notes: optStr(10000),
  jobIds: z.array(z.string().max(40)).max(50).optional(),
  category: z.enum(CONTACT_CATEGORIES).default('recruiter'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  /** What you want from this relationship, in your words. */
  goal: optStr(500),
});
export const recruiterUpdateSchema = updateOf(recruiterSchema);

export const communicationSchema = z.object({
  channel: z.enum(INTERACTION_CHANNELS),
  direction: z.enum(['outbound', 'inbound']),
  summary: z.string().trim().min(1).max(5000),
  occurredAt: isoDate,
  /** Set the next follow-up in the same step. */
  nextFollowUpAt: isoDate,
});

const shortList = z.array(z.string().trim().min(1).max(120)).max(50).optional();
export const companySchema = z.object({
  name: z.string().trim().min(1).max(200),
  /** Other names the company posts jobs under. */
  aliases: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  website: url,
  careersUrl: url,
  industry: optStr(120),
  headquarters: optStr(160),
  locations: shortList,
  size: optStr(80),
  products: shortList,
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: optStr(10000),
});
export type CompanyInput = z.infer<typeof companySchema>;
export const companyUpdateSchema = updateOf(companySchema);
export const companyStageSchema = z.object({ stage: z.enum(COMPANY_STAGES) });
/** A research note. With a source link it counts as sourced; without one it is shown as the user's own note. */
export const companyResearchSchema = z.object({ topic: z.enum(RESEARCH_TOPICS), text: z.string().trim().min(3).max(4000), sourceUrl: url });

export const outreachGenerateSchema = z.object({
  channel: z.enum(OUTREACH_CHANNELS),
  jobId: z.string().max(40).optional().nullable(),
  recruiterId: z.string().max(40).optional().nullable(),
  purpose: z.enum(['introduction', 'application', 'follow_up', 'thank_you', 'freelance_pitch']).default('introduction'),
  extraContext: optStr(2000),
});
export const outreachUpdateSchema = z.object({
  subject: optStr(300),
  body: z.string().trim().max(10000).optional(),
  status: z.enum(OUTREACH_STATUSES).optional(),
  recipient: optStr(300),
});

export const emailSendSchema = z.object({
  to: z.string().trim().email().max(200),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
  attachmentIds: z.array(z.string().max(40)).max(5).optional(),
  applicationId: z.string().max(40).optional().nullable(),
  recruiterId: z.string().max(40).optional().nullable(),
  outreachId: z.string().max(40).optional().nullable(),
  /** The approval created by the preview endpoint, and the one-time token the user got by approving it. */
  approvalId: z.string().regex(/^[a-f0-9]{24}$/),
  approvalToken: z.string().min(10).max(200),
});

export const interviewSchema = z.object({
  applicationId: z.string().max(40).optional().nullable(),
  jobId: z.string().max(40).optional().nullable(),
  company: optStr(200),
  title: optStr(200),
  type: z.enum(INTERVIEW_TYPES).default('technical'),
  scheduledAt: isoDate,
  durationMinutes: z.number().int().min(5).max(600).optional().nullable(),
  location: optStr(300),
  meetingUrl: url,
  interviewers: optStr(500),
  notes: optStr(10000),
  outcome: z.enum(['pending', 'passed', 'failed', 'cancelled']).optional(),
  stage: z.enum(keysOf(INTERVIEW_STAGE_LABELS)).optional().nullable(),
  /** What you were asked, how you answered and how it went. */
  questions: z.array(z.object({ question: z.string().trim().min(1).max(1000), answer: optStr(4000), went: z.enum(['well', 'ok', 'badly']).optional().nullable() })).max(60).optional(),
  /** What they told you afterwards. */
  feedback: optStr(5000),
  nextSteps: optStr(2000),
  followUpAt: isoDate,
  /** How many rounds they said there are. */
  rounds: z.number().int().min(1).max(20).optional().nullable(),
  /** Questions you want to ask them. */
  askThem: z.array(z.string().trim().min(1).max(500)).max(30).optional(),
});
export const interviewUpdateSchema = updateOf(interviewSchema);

export const llmProviderSchema = z.object({
  id: z.string().trim().min(1).max(40).regex(/^[a-z0-9-]+$/),
  kind: z.enum(['ollama', 'openai_compatible', 'anthropic']),
  label: z.string().trim().min(1).max(80),
  baseUrl: z.string().trim().max(300).optional().nullable(),
  apiKey: z.string().trim().max(400).optional().nullable(),
  model: z.string().trim().min(1).max(120),
  embeddingModel: z.string().trim().max(120).optional().nullable(),
  enabled: z.boolean().default(true),
  /** User consent to send personal profile data to this provider. Required for hosted providers. */
  allowPersonalData: z.boolean().default(false),
  temperature: z.number().min(0).max(2).default(0.3),
  maxTokens: z.number().int().min(64).max(32000).default(1500),
  timeoutMs: z.number().int().min(1000).max(300000).default(60000),
  inputCostPerMTok: z.number().min(0).max(1000).default(0),
  outputCostPerMTok: z.number().min(0).max(1000).default(0),
});
export type LlmProviderInput = z.infer<typeof llmProviderSchema>;

export const aiSettingsSchema = z.object({
  defaultProviderId: z.string().max(40).nullable().optional(),
  fallbackProviderIds: z.array(z.string().max(40)).max(5).optional(),
  taskRouting: z.record(z.string(), z.string().max(40)).optional(),
  matchWeights: z
    .object({
      skills: z.number().min(0).max(100),
      experience: z.number().min(0).max(100),
      projects: z.number().min(0).max(100),
      responsibilities: z.number().min(0).max(100),
      seniority: z.number().min(0).max(100),
      location: z.number().min(0).max(100),
      compensation: z.number().min(0).max(100).default(5),
      other: z.number().min(0).max(100),
    })
    .optional(),
});

export const jobSourceConfigSchema = z.object({
  enabled: z.boolean().optional(),
  credentials: z.record(z.string(), z.string().max(400)).optional(),
  options: z.record(z.string(), z.unknown()).optional(),
});

export const automationRuleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  /** cron on the clock of `timezone` */
  cron: z.string().trim().min(9).max(100),
  /** Left out: the person's own time zone. */
  timezone: timeZoneSchema.optional(),
  task: z.enum(['full_scan', 'incremental_scan', 'daily_report', 'daily_research', 'match_refresh', 'expiry_check', 'follow_up_reminders', 'growth_reminders', 'journal_weekly', 'weekly_report', 'monthly_report', 'email_digest', 'portfolio_review', 'research_full', 'research_new']),
  params: z
    .object({
      sources: z.array(z.string()).optional(),
      titles: z.array(z.string()).optional(),
      tiers: z.array(z.number().int()).optional(),
      minMatchScore: z.number().min(0).max(100).optional(),
      /** The weekly summary also asks people who do not keep a journal. */
      ask: z.boolean().optional(),
      includeFreelance: z.boolean().optional(),
      employmentTypes: z.array(z.string()).optional(),
      remoteOnly: z.boolean().optional(),
      minSalary: z.number().optional(),
      /** The hour from and until which short scans may run. */
      from: z.string().max(5).optional(),
      until: z.string().max(5).optional(),
    })
    .optional(),
});

export const notificationPrefsSchema = z.object({
  inApp: z.boolean(),
  browser: z.boolean(),
  highMatchThreshold: z.number().int().min(0).max(100),
  types: z.record(z.string().max(40), z.boolean()),
  channels: z.record(z.string().max(40), z.enum(ALERT_CHANNELS)).optional(),
});

/** Your own safety rules. Reviewing every message before it goes out is not one of them: that cannot be switched off. */
export const safetySchema = z
  .object({ emailPerDay: z.number().int().min(1).max(DAILY_LIMITS.email.max), linkedinPerDay: z.number().int().min(1).max(DAILY_LIMITS.linkedin.max), stopOnBlock: z.boolean(), localOnly: z.boolean(), hidePrivate: z.boolean(), aiOff: z.boolean() })
  .partial();

export const chatSchema = z.object({
  conversationId: z.string().max(40).optional().nullable(),
  message: z.string().trim().min(1).max(8000),
});

/** `warm` is the name of `personal` from before. */
export const letterToneSchema = z.enum(['formal', 'professional', 'concise', 'personal', 'warm']).default('professional');
export const generateDocSchema = z.object({
  jobId: z.string().max(40),
  baseResumeVersionId: z.string().max(40).optional().nullable(),
  tone: letterToneSchema,
});

const ids = (max: number) => z.array(z.string().max(40)).max(max).optional();
export const resumeVersionSchema = z.object({
  name: z.string().trim().min(1).max(160),
  headline: optStr(200),
  summary: optStr(4000),
  skills: z.array(z.string().trim().max(80)).max(80),
  experienceIds: z.array(z.string().max(40)).max(30),
  projectIds: z.array(z.string().max(40)).max(30),
  educationIds: z.array(z.string().max(40)).max(10),
  certificationIds: z.array(z.string().max(40)).max(20).optional(),
  bulletOverrides: z.record(z.string(), z.array(z.string().max(1000)).max(20)).optional(),
  jobId: z.string().max(40).optional().nullable(),
  notes: optStr(4000),
  extraIds: ids(60),
  type: z.enum(keysOf(RESUME_TYPES)).nullable().optional(),
  targetTitle: optStr(160),
  company: optStr(160),
  industry: optStr(120),
  country: optStr(80),
  language: z.enum(keysOf(RESUME_LANGUAGES)).nullable().optional(),
  objective: z.boolean().nullable().optional(),
  skillGroups: z.array(z.object({ name: z.string().trim().min(1).max(80), items: z.array(z.string().trim().min(1).max(80)).max(80) })).max(20).nullable().optional(),
  intros: z.record(objectId, z.string().max(2000)).optional(),
  details: z.record(objectId, z.array(z.enum(DETAIL_KEYS)).max(12)).optional(),
  links: z.record(objectId, z.array(z.enum(['url', 'repoUrl', 'demoUrl'])).max(3)).optional(),
  hideContact: z.array(z.enum(['email', 'phone', 'location', 'linkedin', 'github', 'portfolio', 'website', 'other'])).max(8).optional(),
  order: z.array(z.enum(RESUME_SECTIONS as [string, ...string[]])).max(30).nullable().optional(),
  hidden: z.array(z.enum(RESUME_SECTIONS as [string, ...string[]])).max(30).optional(),
  template: z.string().max(40).regex(/^[a-z-]+$/).nullable().optional(),
  design: resumeDesignSchema.nullable().optional(),
});
export type ResumeVersionInput = z.infer<typeof resumeVersionSchema>;
/** An autosave: only what changed. `rev` is the state it was made on. */
export const resumePatchSchema = updateOf(resumeVersionSchema).and(z.object({ rev: z.number().int().min(0).optional(), step: z.number().int().min(1).max(10).optional(), note: z.string().trim().max(120).optional() }));
export type ResumePatch = Partial<ResumeVersionInput> & { rev?: number; step?: number; note?: string };
export const resumeCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  /** `profile`: every confirmed entry. `empty`: you choose in the steps. */
  from: z.enum(['profile', 'empty']).default('profile'),
  type: z.enum(keysOf(RESUME_TYPES)).default('general'),
  targetTitle: optStr(160),
  company: optStr(160),
  industry: optStr(120),
  country: optStr(80),
  language: z.enum(keysOf(RESUME_LANGUAGES)).nullable().optional(),
  template: z.string().max(40).regex(/^[a-z-]+$/).nullable().optional(),
  design: resumeDesignSchema.nullable().optional(),
  jobId: objectId.nullable().optional(),
});
export type ResumeCreate = z.infer<typeof resumeCreateSchema>;

export const mockAnswerSchema = z.object({
  questionIndex: z.number().int().min(0).max(200),
  answer: z.string().trim().min(1).max(10000),
  seconds: z.number().int().min(0).max(7200).optional().nullable(),
});

export const interviewPrepSchema = z.object({
  jobId: z.string().max(40).optional().nullable(),
  interviewId: objectId.optional().nullable(),
  topics: z.array(z.string().max(60)).max(20).optional(),
  count: z.number().int().min(3).max(40).default(12),
  /** `mock` asks one question at a time and keeps the key points back until you have answered. */
  mode: z.enum(['practice', 'mock']).default('practice'),
  difficulty: z.enum(keysOf(MOCK_LEVELS)).default('mixed'),
  /** Practise one part of the prep pack of an interview: exactly the questions it shows. */
  part: z.enum(['technical', 'exercise', 'stories']).optional().nullable(),
});

export const knowledgeSettingsSchema = z.object({ sources: z.partialRecord(z.enum(Object.keys(KNOWLEDGE_SOURCES) as [KnowledgeSource, ...KnowledgeSource[]]), z.boolean()) });

/** What the user decided about facts found by company research. `apply` also fills the matching field of the company record. */
export const companyFindingsSchema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(40), action: z.enum(['keep', 'dismiss']), apply: z.boolean().default(false) });

// ---------- Growth (v3 M6) ----------

const criterionSchema = z
  .object({
    /** Kept from the saved goal, so an edit does not lose its progress. */
    id: objectId.optional(),
    kind: z.enum(['check', 'number', 'skill']),
    text: z.string().trim().min(2).max(300),
    done: z.boolean().optional(),
    start: z.number().finite().optional().nullable(),
    target: z.number().finite().optional().nullable(),
    current: z.number().finite().optional().nullable(),
    unit: optStr(40),
    skill: optStr(80),
  })
  .refine((c) => c.kind !== 'number' || (c.target != null && c.target !== (c.start ?? 0)), { message: 'A number needs a target that differs from its start', path: ['target'] })
  .refine((c) => c.kind !== 'skill' || !!c.skill, { message: 'Name the skill', path: ['skill'] });
const taskSchema = z.object({ id: objectId.optional(), text: z.string().trim().min(2).max(300), dueAt: isoDate, done: z.boolean().optional() });

export const goalSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: optStr(4000),
  kind: z.enum(keysOf(GOAL_KIND_LABELS)).default('role'),
  horizon: z.enum(keysOf(GOAL_HORIZONS)).default('90d'),
  startDate: isoDate,
  /** Needed for a custom period; otherwise worked out from the period. */
  targetDate: isoDate,
  targetRole: optStr(120),
  criteria: z.array(criterionSchema).max(15).default([]),
  tasks: z.array(taskSchema).max(40).default([]),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  /** Projects in your profile that belong to this goal. */
  projectIds: z.array(objectId).max(20).default([]),
});
export const goalUpdateSchema = updateOf(goalSchema);
export type GoalInput = z.infer<typeof goalSchema>;
export const goalStatusSchema = z.object({ status: z.enum(keysOf(GOAL_STATUS_LABELS)), note: optStr(1000) });
export const goalReviewSchema = z.object({ note: z.string().trim().min(3, 'Write a sentence about how it is going').max(3000), targetDate: isoDate });
export const goalTickSchema = z.object({ criterionId: objectId.optional(), taskId: objectId.optional(), done: z.boolean().optional(), current: z.number().finite().optional() }).refine((t) => !!t.criterionId !== !!t.taskId, 'Name one criterion or one task').refine((t) => t.done !== undefined || (!!t.criterionId && t.current !== undefined), 'Say what changed');
export const planQuerySchema = z.object({ role: z.string().trim().min(2, 'Name a role').max(80), horizon: z.enum(keysOf(GOAL_HORIZONS)).default('90d') });
export const planExportSchema = planQuerySchema.extend({ format: z.enum(['docx', 'pdf', 'md']).default('docx') });

export const learningSchema = z.object({
  type: z.enum(keysOf(LEARNING_TYPE_LABELS)).default('course'),
  title: z.string().trim().min(2).max(200),
  provider: optStr(200),
  url: url,
  status: z.enum(keysOf(LEARNING_STATUS_LABELS)).default('planned'),
  skills: z.array(z.string().trim().min(1).max(80)).max(15).default([]),
  goalId: objectId.optional().nullable(),
  /** The project where you use it. */
  projectId: objectId.optional().nullable(),
  total: z.number().int().min(1).max(100000).optional().nullable(),
  done: z.number().int().min(0).max(100000).optional().nullable(),
  unit: optStr(30),
  weeklyMinutes: z.number().int().min(0).max(6000).optional().nullable(),
  targetDate: isoDate,
  notes: optStr(20000),
  /** What shows that you learned it: a certificate, a document, a project. */
  evidenceRefs: z.array(evidenceRefSchema).max(10).default([]),
  /** Ask again after 7, 21, 60 and 120 days once it is finished. */
  revise: z.boolean().default(false),
  /** How long the whole thing takes, as you guess it. */
  estimateMinutes: z.number().int().min(1).max(100000).optional().nullable(),
  /** On which days you want to work on it. They then decide the minutes a week. */
  days: z
    .array(z.object({ weekday: z.number().int().min(1).max(7), minutes: z.number().int().min(5).max(720) }))
    .max(7)
    .refine((ds) => new Set(ds.map((d) => d.weekday)).size === ds.length, 'Each day only once')
    .default([]),
});
export const learningUpdateSchema = updateOf(learningSchema);
/** Steps made from skill gaps, as the user left them after looking through. */
export const learningPlanSchema = z.object({
  role: z.string().trim().min(2).max(80),
  horizon: z.enum(keysOf(GOAL_HORIZONS)).default('90d'),
  /** Add the steps to this goal. A new goal is made when it is left out. */
  goalId: objectId.optional().nullable(),
  steps: z
    .array(z.object({ type: z.enum(keysOf(LEARNING_TYPE_LABELS)), title: z.string().trim().min(2).max(200), url, skills: z.array(z.string().trim().min(1).max(80)).max(15).default([]), projectId: objectId.optional().nullable(), estimateMinutes: z.number().int().min(1).max(100000).optional().nullable() }))
    .min(1, 'Choose at least one step')
    .max(20),
});
export const learningOrderSchema = z.object({ ids: z.array(objectId).min(1).max(300) });
export type LearningInput = z.infer<typeof learningSchema>;
export const learningSessionSchema = z.object({ minutes: z.number().int().min(1).max(1440), done: z.number().int().min(0).max(100000).optional().nullable(), note: optStr(2000), at: isoDate });
export const revisionSchema = z.object({ remembered: z.boolean() });
export const learnedSkillSchema = z.object({ skill: z.string().trim().min(1).max(80), proficiency: z.number().int().min(1).max(5).optional().nullable() });

// ---------- Work journal (v3 M7) ----------

const names = z.array(z.string().trim().min(1).max(120)).max(40).default([]);

export const journalEntrySchema = z.object({
  kind: z.enum(keysOf(JOURNAL_KIND_LABELS)).default('accomplishment'),
  /** Today when left out. */
  date: day.optional(),
  text: z.string().trim().min(3, 'Write a few words').max(4000),
  /** What changed because of it. */
  result: optStr(2000),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  people: names,
  projectId: objectId.optional().nullable(),
  goalId: objectId.optional().nullable(),
  evidenceRefs: z.array(evidenceRefSchema).max(10).default([]),
  /** Never indexed, never sent to an AI provider, and left out of drafts. */
  sensitive: z.boolean().default(false),
});
export const journalEntryUpdateSchema = updateOf(journalEntrySchema);
/** One form for a day. Each filled part becomes an entry of its own kind. */
const dayText = z.string().max(4000).default('');
export const journalDraftSchema = z.object({
  date: day.optional(),
  did: dayText,
  result: z.string().max(2000).default(''),
  decisions: dayText,
  learned: dayText,
  blockers: dayText,
  projectId: objectId.optional().nullable(),
  goalId: objectId.optional().nullable(),
  sensitive: z.boolean().default(false),
});
export const journalDaySchema = journalDraftSchema.refine((d) => [d.did, d.decisions, d.learned, d.blockers].some((x) => x.trim().length >= 3), 'Write a few words');
export type JournalDayInput = z.infer<typeof journalDraftSchema>;
export type JournalEntryInput = z.infer<typeof journalEntrySchema>;
export const journalQuerySchema = z.object({ kind: z.enum(keysOf(JOURNAL_KIND_LABELS)).optional(), q: z.string().trim().max(100).optional(), from: day.optional(), to: day.optional(), limit: z.coerce.number().int().min(1).max(1000).default(60) });

export const meetingSchema = z.object({
  title: z.string().trim().min(2).max(200),
  date: day.optional(),
  participants: names,
  notes: optStr(40000),
  decisions: z.array(z.string().trim().min(2).max(1000)).max(50).default([]),
  /** `owner` is empty for the user's own actions. */
  actions: z.array(z.object({ id: objectId.optional(), text: z.string().trim().min(2).max(500), owner: optStr(120), dueAt: day.optional().nullable(), done: z.boolean().optional() })).max(50).default([]),
  followUpAt: day.optional().nullable(),
  projectId: objectId.optional().nullable(),
  goalId: objectId.optional().nullable(),
  sensitive: z.boolean().default(false),
});
export const meetingUpdateSchema = updateOf(meetingSchema);
export type MeetingInput = z.infer<typeof meetingSchema>;
export const meetingTextSchema = z.object({ text: z.string().trim().min(10, 'Paste the notes').max(60000) });

export const reviewDraftSchema = z.object({ type: z.enum(keysOf(REVIEW_TYPES)), from: day, to: day, useAi: z.boolean().default(false) }).refine((r) => r.from < r.to, 'The period must end after it starts');
export const reviewTextSchema = z.object({ title: z.string().trim().min(2).max(200).optional(), text: z.string().max(60000).optional(), /** Keep the text as it was before as a version. */ version: z.boolean().optional() });
export const reviewWordingSchema = z.object({ mode: z.enum(['shorter', 'specific']), text: z.string().trim().min(3).max(60000), useAi: z.boolean().default(false) });

export const promotionSchema = z.object({
  target: optStr(200),
  expectations: z.array(z.object({ id: objectId.optional(), text: z.string().trim().min(3).max(500), refs: z.array(z.object({ kind: z.string().max(20), id: objectId })).max(10).default([]) })).max(30).default([]),
});
export type PromotionInput = z.infer<typeof promotionSchema>;

// ---------- Texts about you, client work (v3 M8) ----------

export const presenceDraftSchema = z
  .object({ type: z.enum(keysOf(PRESENCE_TYPES)), subjectId: objectId.optional(), voice: z.enum(['first', 'third']).optional(), useAi: z.boolean().default(false) })
  .refine((v) => !['case_study', 'readme'].includes(v.type) || v.subjectId, { message: 'Choose the project or repository', path: ['subjectId'] });
export type PresenceDraftInput = z.infer<typeof presenceDraftSchema>;
export const presenceTypeSchema = z.enum(keysOf(PRESENCE_TYPES));
/** The text that is public today, as the user pasted it. */
export const presenceCurrentSchema = z.object({ text: z.string().trim().max(20000) });
export const presenceUpdateSchema = z.object({ text: z.string().max(20000).optional(), original: z.string().trim().max(20000).optional().nullable() });

const money = z.number().min(0).max(1e12);
const lines = (max: number) => z.array(z.string().trim().min(2).max(500)).max(max).default([]);
export const scopeSchema = z.object({ summary: optStr(2000), inScope: lines(60), deliverables: lines(40), outOfScope: lines(40), assumptions: lines(40), acceptance: optStr(1000), revisions: z.number().int().min(0).max(50).optional().nullable() });
export type ScopeFields = z.infer<typeof scopeSchema>;

/** The structured part of a freelance proposal. The price is what the user asks for; nothing fills it in. */
export const proposalPlanSchema = z.object({
  scope: scopeSchema,
  milestones: z.array(z.object({ title: z.string().trim().min(2).max(300), week: z.number().int().min(1).max(260).optional().nullable(), sharePct: z.number().min(0).max(100).optional().nullable() })).max(40).default([]),
  currency: z.enum(CURRENCIES).optional().nullable(),
  total: money.optional().nullable(),
});
export type ProposalPlanInput = z.infer<typeof proposalPlanSchema>;

export const clientProjectSchema = z.object({
  title: z.string().trim().min(2).max(300),
  clientName: optStr(200),
  contactId: objectId.optional().nullable(),
  leadId: objectId.optional().nullable(),
  status: z.enum(keysOf(CLIENT_PROJECT_STATUSES)).default('planned'),
  pricing: z.enum(keysOf(PRICING_LABELS)).default('fixed'),
  currency: z.enum(CURRENCIES),
  price: money.optional().nullable(),
  hourlyRate: money.optional().nullable(),
  startDate: day.optional().nullable(),
  deadline: day.optional().nullable(),
  brief: optStr(40000),
  scope: scopeSchema.optional(),
  estimate: z.array(z.object({ task: z.string().trim().min(2).max(300), lowHours: z.number().min(0).max(10000), highHours: z.number().min(0).max(10000) })).max(60).default([]),
  milestones: z.array(z.object({ id: objectId.optional(), title: z.string().trim().min(2).max(300), dueDate: day.optional().nullable(), amount: money.optional().nullable(), doneAt: day.optional().nullable() })).max(60).default([]),
  contract: z.object({ signedOn: day.optional().nullable(), documentId: objectId.optional().nullable(), note: optStr(1000) }).optional(),
  notes: optStr(10000),
});
export const clientProjectUpdateSchema = updateOf(clientProjectSchema);
export type ClientProjectInput = z.infer<typeof clientProjectSchema>;

export const projectLogSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('time'), date: day, hours: z.number().positive().max(200), note: optStr(500) }),
  z.object({ kind: z.literal('cost'), date: day, label: z.string().trim().min(2).max(200), amount: money.positive() }),
  z.object({ kind: z.literal('feedback'), date: day, text: z.string().trim().min(3).max(4000), mayQuote: z.boolean().default(false) }),
]);
export type ProjectLogInput = z.infer<typeof projectLogSchema>;

export const invoiceSchema = z.object({
  projectId: objectId,
  /** The next free number when left out. */
  number: z.string().trim().min(1).max(40).optional(),
  issueDate: day.optional(),
  dueDate: day.optional().nullable(),
  from: optStr(1000),
  billTo: optStr(1000),
  lines: z.array(z.object({ label: z.string().trim().min(1).max(300), qty: z.number().positive().max(1e6), unitPrice: money })).min(1, 'Add at least one line').max(60),
  taxLabel: optStr(40),
  taxPct: z.number().min(0).max(100).optional().nullable(),
  notes: optStr(2000),
});
export const invoiceUpdateSchema = updateOf(invoiceSchema.omit({ projectId: true }));
export type InvoiceFields = z.infer<typeof invoiceSchema>;
export const paymentSchema = z.object({ date: day, amount: money.positive(), note: optStr(300) });

export const exportSchema = z.object({
  format: z.enum(['pdf', 'docx', 'txt', 'png', 'jpg', 'zip'] satisfies ExportFormat[]),
  /** A fixed version. Without it: the approved one, or the draft as it is now. */
  number: z.number().int().min(1).max(100_000).optional(),
  /** For a picture. */
  page: z.number().int().min(1).max(30).default(1),
  /** For a ZIP. */
  of: z.enum(['png', 'jpg', 'all'] satisfies ZipContents[]).default('all'),
});
export type ExportRequest = z.infer<typeof exportSchema>;
