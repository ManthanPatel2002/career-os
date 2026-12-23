export const APPLICATION_STATUSES = [
  'discovered',
  'researching',
  'shortlisted',
  'preparing',
  'ready_for_review',
  'applied',
  'assessment',
  'interview',
  'rejected',
  'offer',
  'withdrawn',
  'archived',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  discovered: 'Discovered',
  researching: 'Researching',
  shortlisted: 'Shortlisted',
  preparing: 'Preparing',
  ready_for_review: 'Ready for review',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  rejected: 'Rejected',
  offer: 'Offer',
  withdrawn: 'Withdrawn',
  archived: 'Archived',
};

/** How an application went out, as the user or the send confirmed it. */
export const APPLY_METHOD_LABELS = { company_site: 'Company site', job_board: 'Job board', email: 'Email', linkedin: 'LinkedIn', referral: 'Referral', in_person: 'In person', other: 'Other' } as const;

export const JOB_STATUSES = ['active', 'possibly_active', 'expired', 'closed', 'unverified'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const OPPORTUNITY_KINDS = ['job', 'freelance', 'contract', 'hiring_post'] as const;
/** Where an opening was announced, apart from the kind of work: a formal listing, or a post by a person. */
export const JOB_ORIGINS = ['listing', 'post'] as const;
export type JobOrigin = (typeof JOB_ORIGINS)[number];
/** How a post came in. */
export const POST_CHANNELS = ['paste', 'link', 'file', 'picture', 'email', 'button', 'source'] as const;
export type PostChannel = (typeof POST_CHANNELS)[number];
export const RECORD_STATES = ['check', 'listed', 'dismissed', 'filed'] as const;
export type RecordState = (typeof RECORD_STATES)[number];
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number];

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'freelance',
  'internship',
  'temporary',
  'unknown',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const WORK_MODES = ['onsite', 'hybrid', 'remote', 'unknown'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

/**
 * Location priority: 1-3 the user's priority areas (Career Profile → Locations), 4 remote in the home country,
 * 5 elsewhere in the home country, 6 international remote, 7 freelance/contract (no local tier),
 * 8 international onsite (opt-in, off by default), 0 unknown.
 * A job is remote only when the source flags it or the text says so; a missing location is 0.
 */
export const LOCATION_TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 0] as const;
export type LocationTier = (typeof LOCATION_TIERS)[number];
/** 2: v2 tier order. 3: EMEA no longer counts as India-eligible (re-classify only). */
export const LOCATION_MODEL_VERSION = 3;
export const DEFAULT_LOCATION_TIERS: LocationTier[] = [1, 2, 3, 4, 5, 6, 7];

/** Labels for the default location preferences only; per-user labels come from tierLabels(prefs). */
export const LOCATION_TIER_LABELS: Record<LocationTier, string> = {
  1: 'Ahmedabad',
  2: 'Gandhinagar',
  3: 'Gujarat',
  4: 'Remote India',
  5: 'Other India',
  6: 'International Remote',
  7: 'Freelance / Contract',
  8: 'International Onsite',
  0: 'Unknown location',
};

export const LOCATION_TIER_SLUGS: Record<string, LocationTier> = {
  ahmedabad: 1,
  gandhinagar: 2,
  gujarat: 3,
  'remote-india': 4,
  'other-india': 5,
  'remote-international': 6,
  freelance: 7,
  'international-onsite': 8,
};

export const VERIFICATION_STATES = ['verified', 'extracted', 'user', 'missing'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const PROFILE_ITEM_TYPES = [
  'experience',
  'skill',
  'education',
  'certification',
  'project',
  'achievement',
  /** A promotion, a change of field or another turning point, with its own date. */
  'milestone',
  /** Languages, awards, publications and similar. The kind stands in `category`, see EXTRA_KINDS. */
  'extra',
] as const;
export type ProfileItemType = (typeof PROFILE_ITEM_TYPES)[number];

export const SENIORITY_LEVELS = ['intern', 'junior', 'mid', 'senior', 'lead', 'principal'] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];

export const DEFAULT_MATCH_WEIGHTS = {
  skills: 25,
  experience: 20,
  projects: 15,
  responsibilities: 15,
  seniority: 10,
  location: 5,
  compensation: 5,
  other: 5,
} as const;
/** The defaults before v3 M2. Settings still holding exactly these were never customised. */
export const LEGACY_MATCH_WEIGHTS = { skills: 30, experience: 20, projects: 15, responsibilities: 15, seniority: 10, location: 5, other: 5 } as const;
export type MatchWeights = { -readonly [K in keyof typeof DEFAULT_MATCH_WEIGHTS]: number };

export const DEFAULT_JOB_TITLES = [
  'MERN Stack Developer',
  'Full Stack Developer',
  'Full Stack Engineer',
  'React.js Developer',
  'React Developer',
  'Node.js Developer',
  'Backend Developer',
  'Backend Engineer',
  'NestJS Developer',
  'JavaScript Developer',
  'TypeScript Developer',
  'Software Engineer',
  'Software Developer',
  'AI Full Stack Developer',
  'AI Application Developer',
  'RAG Developer',
  'AI Agent Developer',
  'SaaS Developer',
  'API Developer',
];

/** Roles somebody chose. The ones every new account starts with do not count, because nobody chose them. */
export const chosenTitles = (titles: string[] | null | undefined): string[] => ((titles ?? []).join('|') === DEFAULT_JOB_TITLES.join('|') ? [] : (titles ?? []));

/** Titles to suggest in the setup: your latest role and what your headline says. Nothing known means nothing suggested. */
export function titlesFromProfile(headline: string | null | undefined, roles: { title: string; current?: boolean | null; startDate?: string | null; endDate?: string | null }[]): string[] {
  const latest = [...roles].sort((a, b) => Number(!!b.current) - Number(!!a.current) || (b.endDate ?? b.startDate ?? '').localeCompare(a.endDate ?? a.startDate ?? ''))[0];
  // "Ward Nurse | 8 years | Leeds" and "Ward Nurse at FIXTURE Clinic": the title comes first. A whole sentence is not a title.
  const said = (headline ?? '').split(/\s*[|•·,;:]\s*|\s+[-–—@]\s+|\s+at\s+/i)[0].trim();
  const out: string[] = [];
  for (const t of [latest?.title.trim(), said.split(/\s+/).length <= 5 ? said : ''])
    if (t && t.length >= 2 && !/\d/.test(t) && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  return out;
}

export const INTERVIEW_TYPES = ['phone', 'technical', 'hr', 'managerial', 'assignment', 'onsite', 'other'] as const;
/** 'hr' → 'HR', 'phone' → 'Phone': how an interview type is written everywhere. */
export const interviewLabel = (type?: string | null) => (type === 'hr' ? 'HR' : type ? type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ') : 'Other');
/** 'HR interview', or just 'Interview' when no type was given. */
export const interviewName = (type?: string | null) => (!type || type === 'other' ? 'Interview' : `${interviewLabel(type)} interview`);
export const RECRUITER_STATUSES = ['new', 'connection_requested', 'connected', 'contacted', 'replied', 'interested', 'engaged', 'rejected', 'cold', 'archived', 'do_not_contact'] as const;
export type RecruiterStatus = (typeof RECRUITER_STATUSES)[number];
export const RECRUITER_STATUS_LABELS: Record<RecruiterStatus, string> = {
  new: 'New',
  connection_requested: 'Connection requested',
  connected: 'Connected',
  contacted: 'Message sent',
  replied: 'Replied',
  interested: 'Interested',
  engaged: 'In conversation',
  rejected: 'Rejected',
  cold: 'Gone cold',
  archived: 'Archived',
  do_not_contact: 'Do not contact',
};
/** Nobody waits for a follow-up here. */
export const RESTING_STATUSES: RecruiterStatus[] = ['do_not_contact', 'cold', 'rejected', 'archived'];
/** How you know a contact. */
export const CONTACT_CATEGORIES = ['recruiter', 'hiring_manager', 'colleague', 'mentor', 'founder', 'client', 'professional', 'community', 'collaborator'] as const;
export type ContactCategory = (typeof CONTACT_CATEGORIES)[number];
export const CONTACT_CATEGORY_LABELS: Record<ContactCategory, string> = {
  recruiter: 'Recruiter',
  hiring_manager: 'Hiring manager',
  colleague: 'Former colleague',
  mentor: 'Mentor',
  founder: 'Founder',
  client: 'Client',
  professional: 'Professional contact',
  community: 'Community connection',
  collaborator: 'Potential collaborator',
};
export const OUTREACH_CHANNELS = ['email', 'linkedin_message', 'linkedin_connection', 'whatsapp', 'other'] as const;
/** Ways to log an interaction; only OUTREACH_CHANNELS can be drafted for. */
export const INTERACTION_CHANNELS = [...OUTREACH_CHANNELS, 'call', 'meeting', 'event'] as const;
export const OUTREACH_STATUSES = ['draft', 'approved', 'sent', 'replied', 'discarded'] as const;
export const NOTIFICATION_TYPES = [
  'high_match',
  'target_company',
  'freelance',
  'daily_report',
  'follow_up',
  'interview',
  'recruiter',
  'certification',
  'growth',
  'integration_failure',
  'system',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Categories for uploaded career documents. */
export const DOCUMENT_CATEGORIES = ['certificate', 'education', 'portfolio', 'reference', 'performance_review', 'case_study', 'proposal', 'biography', 'interview_material', 'other'] as const;
export const DOCUMENT_CATEGORY_LABELS: Record<(typeof DOCUMENT_CATEGORIES)[number], string> = {
  certificate: 'Certificate',
  education: 'Education',
  portfolio: 'Portfolio',
  reference: 'Reference',
  performance_review: 'Performance review',
  case_study: 'Case study',
  proposal: 'Proposal',
  biography: 'Biography',
  interview_material: 'Interview material',
  other: 'Other',
};

/** The groups of the Documents page: uploaded files and the files CareerOS made, together. */
export const LIBRARY_GROUPS = {
  resume: 'Resumes & CVs',
  letter: 'Cover letters',
  certificate: 'Certifications',
  education: 'Education',
  sample: 'Case studies & samples',
  review: 'Performance reviews',
  proposal: 'Proposals',
  interview: 'Interview prep',
  other: 'Other',
} as const;
export type LibraryGroup = keyof typeof LIBRARY_GROUPS;
export const LIBRARY_GROUP_OF: Record<(typeof DOCUMENT_CATEGORIES)[number], LibraryGroup> = {
  certificate: 'certificate', education: 'education', portfolio: 'sample', reference: 'other', performance_review: 'review', case_study: 'sample', proposal: 'proposal', biography: 'other', interview_material: 'interview', other: 'other',
};

/** A person's own rating of a skill. */
export const PROFICIENCY_LABELS: Record<number, string> = { 1: 'Learning', 2: 'Basic', 3: 'Working', 4: 'Advanced', 5: 'Expert' };

/** What kind of achievement it is. The words fit any profession. */
export const ACHIEVEMENT_CATEGORIES = {
  improvement: 'Performance improvement',
  delivery: 'Delivered work',
  leadership: 'Leadership',
  impact: 'Business impact',
  cost: 'Cost saving',
  open_source: 'Open source',
  award: 'Awards & talks',
} as const;
export type AchievementCategory = keyof typeof ACHIEVEMENT_CATEGORIES;
export const MILESTONE_LABELS = { promotion: 'Promotion', transition: 'Change of role or field', award: 'Award', other: 'Milestone' } as const;
export type MilestoneKind = keyof typeof MILESTONE_LABELS;

/** Pipeline for target companies. */
export const COMPANY_STAGES = ['interested', 'researching', 'following', 'networking', 'job_found', 'applied', 'interviewing', 'offer', 'not_interested'] as const;
export type CompanyStage = (typeof COMPANY_STAGES)[number];
export const COMPANY_STAGE_LABELS: Record<CompanyStage, string> = {
  interested: 'Interested',
  researching: 'Researching',
  following: 'Following',
  networking: 'Networking',
  job_found: 'Job found',
  applied: 'Applied',
  interviewing: 'Interviewing',
  offer: 'Offer',
  not_interested: 'Not interested',
};
export const RESEARCH_TOPICS = ['overview', 'product', 'technology', 'team', 'culture', 'size', 'funding', 'news', 'interview_process', 'other'] as const;
export type ResearchTopic = (typeof RESEARCH_TOPICS)[number];

/** How a skill a role asks for stands in your profile. */
export const GAP_LABELS = { backed: 'Shown in your work', refresh: 'Not used in the last 12 months', claimed: 'No work shows it yet', unconfirmed: 'Imported, not confirmed', missing: 'Not in your profile' } as const;

/** Below this many records, counts are shown without a percentage. */
export const MIN_SAMPLE = 10;

/** What the assistant can look things up in. The user can switch each one off; a source that is off is not indexed at all. */
export const KNOWLEDGE_SOURCES = {
  profile: { label: 'Headline and summary', note: '', on: true },
  profile_item: { label: 'Experience, projects and other profile items', note: 'Confirmed items only', on: true },
  achievement: { label: 'Achievements', note: 'Only records marked ready and shareable', on: true },
  github: { label: 'GitHub repositories', note: 'Only the ones you included', on: true },
  document: { label: 'Career documents', note: 'Only files you chose to index', on: true },
  application_document: { label: 'Letters and answers', note: 'Approved ones only', on: true },
  application: { label: 'Applications', note: 'Status, dates, your notes', on: true },
  interview: { label: 'Interviews', note: 'Practice answers and your interview notes', on: true },
  goal: { label: 'Goals and learning', note: 'Goals with their reviews, and your learning notes', on: true },
  company: { label: 'Target companies', note: 'Research you saved and your notes', on: true },
  journal: { label: 'Work journal', note: 'Journal entries and meeting notes, without the ones you marked sensitive. They may contain your employer’s information', on: false },
  contact: { label: 'Contacts', note: 'Names, roles and your notes about other people. Email addresses and phone numbers are never included', on: false },
} as const;
export type KnowledgeSource = keyof typeof KNOWLEDGE_SOURCES;

/** What an agent may do with a tool. */
export const TOOL_LEVEL_LABELS = { read: 'Looks up', prepare: 'Drafts', external: 'Needs your approval' } as const;

// ---------- Growth (v3 M6) ----------

export const GOAL_KIND_LABELS = { role: 'New role', skill: 'Skill or specialisation', leadership: 'Leadership', networking: 'Networking', income: 'Pay or conditions', freelance: 'Freelance', business: 'Own business', work: 'Objective at work', other: 'Other' } as const;
export type GoalKind = keyof typeof GOAL_KIND_LABELS;
/** How long a goal runs, and how often to look at it again. */
export const GOAL_HORIZONS = {
  '30d': { label: '30 days', days: 30, reviewEvery: 7 },
  '90d': { label: '90 days', days: 90, reviewEvery: 14 },
  '6m': { label: '6 months', days: 182, reviewEvery: 30 },
  '1y': { label: '1 year', days: 365, reviewEvery: 30 },
  custom: { label: 'Custom date', days: null, reviewEvery: 30 },
} as const;
export type GoalHorizon = keyof typeof GOAL_HORIZONS;
export const GOAL_STATUS_LABELS = { active: 'Active', paused: 'Paused', achieved: 'Achieved', dropped: 'Dropped' } as const;
export type GoalStatus = keyof typeof GOAL_STATUS_LABELS;
export const PACE_LABELS = { on_track: 'On track', behind: 'Behind', overdue: 'Past its date', not_measured: 'Not measured yet', closed: 'Closed' } as const;

export const LEARNING_TYPE_LABELS = { course: 'Course', book: 'Book', documentation: 'Documentation', tutorial: 'Tutorial', certification: 'Certification', experiment: 'Practice project', other: 'Other' } as const;
export type LearningType = keyof typeof LEARNING_TYPE_LABELS;
export const LEARNING_STATUS_LABELS = { planned: 'Planned', in_progress: 'In progress', done: 'Finished', dropped: 'Dropped' } as const;
export type LearningStatus = keyof typeof LEARNING_STATUS_LABELS;

export const INTERVIEW_STAGE_LABELS = { screening: 'Screening', first: 'First round', second: 'Second round', later: 'Later round', final: 'Final round', offer: 'Offer talk' } as const;
export const MOCK_LEVELS = { easy: 'Warm-up', medium: 'Realistic', hard: 'Hard', mixed: 'Mixed' } as const;
export type MockLevel = keyof typeof MOCK_LEVELS;

// ---------- Work journal (v3 M7) ----------

export const JOURNAL_KIND_LABELS = {
  accomplishment: 'Accomplishment',
  project: 'Project work',
  outcome: 'Outcome',
  problem: 'Problem solved',
  decision: 'Decision',
  collaboration: 'Working with others',
  learning: 'Something learned',
  challenge: 'Challenge',
} as const;
export type JournalKind = keyof typeof JOURNAL_KIND_LABELS;

/** Drafts made from recorded work, and the period each usually covers. */
export const REVIEW_TYPES = {
  self_assessment: { label: 'Self-assessment', days: 182 },
  quarterly: { label: 'Quarterly review', days: 91 },
  annual: { label: 'Annual review', days: 365 },
  achievements: { label: 'Achievement summary', days: 365 },
  promotion: { label: 'Promotion packet', days: 365 },
  growth_plan: { label: 'Growth plan', days: 182 },
} as const;
export type ReviewType = keyof typeof REVIEW_TYPES;
/** A review draft without its source numbers, ready to paste. */
export const withoutMarks = (text: string) => text.replace(/ ?\[\d+\]/g, '');

/** What a case for promotion usually has to show. `ask` helps to find examples. */
export const PROMOTION_AREAS = {
  scope: { label: 'Scope of responsibility', ask: 'What are you responsible for today, and how has that grown?' },
  impact: { label: 'Demonstrated impact', ask: 'What changed because of your work?' },
  leadership: { label: 'Leadership', ask: 'Whom did you guide, train or lead?' },
  depth: { label: 'Depth in your field', ask: 'Which hard decision or problem did you handle, and why that way?' },
  cross_team: { label: 'Work across teams', ask: 'Who outside your team relied on you?' },
  next_level: { label: 'Next-level expectations', ask: 'What does your employer expect at the next level, and where have you already done it?' },
} as const;
export type PromotionArea = keyof typeof PROMOTION_AREAS;

// ---------- independent work ----------

export const FREELANCE_STATUSES = ['discovered', 'interested', 'contacted', 'proposal_preparing', 'proposal_ready', 'proposal_sent', 'discussion', 'negotiation', 'won', 'in_progress', 'completed', 'lost', 'archived'] as const;
export type FreelanceStatus = (typeof FREELANCE_STATUSES)[number];
export const FREELANCE_STATUS_LABELS: Record<FreelanceStatus, string> = {
  discovered: 'New lead',
  interested: 'Researching',
  contacted: 'Contacted',
  proposal_preparing: 'Writing proposal',
  proposal_ready: 'Proposal ready',
  proposal_sent: 'Proposal sent',
  discussion: 'In discussion',
  negotiation: 'Negotiating',
  won: 'Won',
  in_progress: 'In progress',
  completed: 'Completed',
  lost: 'Lost',
  archived: 'Archived',
};

/** The columns of the freelance board. Every status belongs to one of them; lost and archived leads stand below it. */
export const LEAD_STAGES = [
  { key: 'lead', label: 'Lead', statuses: ['discovered', 'interested'] },
  { key: 'contacted', label: 'Contacted', statuses: ['contacted'] },
  { key: 'discussion', label: 'Discussion', statuses: ['discussion'] },
  { key: 'proposal', label: 'Proposal', statuses: ['proposal_preparing', 'proposal_ready', 'proposal_sent'] },
  { key: 'negotiation', label: 'Negotiation', statuses: ['negotiation'] },
  { key: 'won', label: 'Won / in progress', statuses: ['won', 'in_progress'] },
  { key: 'completed', label: 'Completed', statuses: ['completed'] },
] as const satisfies ReadonlyArray<{ key: string; label: string; statuses: readonly FreelanceStatus[] }>;
export const CLOSED_LEADS: readonly FreelanceStatus[] = ['lost', 'archived'];

export const CLIENT_PROJECT_STATUSES = { planned: 'Planned', active: 'Active', on_hold: 'On hold', completed: 'Completed', cancelled: 'Cancelled' } as const;
export type ClientProjectStatus = keyof typeof CLIENT_PROJECT_STATUSES;
export const PRICING_LABELS = { fixed: 'Fixed price', hourly: 'By the hour' } as const;
export type Pricing = keyof typeof PRICING_LABELS;

export const NOT_ADVICE = 'A working draft from your own records. It is not legal, tax or accounting advice. Have a professional check it before you rely on it.';
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'SGD', 'AED', 'CHF', 'JPY', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR', 'BRL', 'MXN'] as const;
const DECIMALS: Record<string, number> = { JPY: 0 };
const factor = (currency: string) => 10 ** (DECIMALS[currency] ?? 2);
/** Rounds to the smallest unit of the currency, so that sums do not drift. */
export const roundMoney = (n: number, currency: string) => Math.round((n + Number.EPSILON * Math.sign(n)) * factor(currency)) / factor(currency);
export const formatAmount = (n: number, currency: string) => `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: DECIMALS[currency] ?? 2, maximumFractionDigits: DECIMALS[currency] ?? 2 })}`;
export type BriefPart = 'requirement' | 'deliverable' | 'deadline' | 'budget' | 'terms';
export const BRIEF_PARTS: Record<BriefPart, string> = { requirement: 'What they ask for', deliverable: 'What you hand over', deadline: 'Dates', budget: 'Budget', terms: 'Working terms' };
export type InvoiceState = 'draft' | 'sent' | 'part_paid' | 'paid' | 'overdue' | 'cancelled';
export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = { draft: 'Draft', sent: 'Sent', part_paid: 'Part paid', paid: 'Paid', overdue: 'Overdue', cancelled: 'Cancelled' };

// ---------- public texts about you ----------

/** Texts you paste somewhere yourself. `max` is what the place accepts, or a sensible length where there is no limit. */
export const PRESENCE_TYPES = {
  linkedin_headline: { label: 'LinkedIn headline', max: 220, hint: 'LinkedIn accepts up to 220 characters.' },
  linkedin_about: { label: 'LinkedIn About', max: 2600, hint: 'LinkedIn accepts up to 2,600 characters and shows only the first lines until someone opens the rest.' },
  biography_short: { label: 'Short biography', max: 600, hint: 'For a speaker page or a guest post.' },
  biography: { label: 'Biography', max: 2000, hint: 'For a website or a proposal.' },
  freelance_profile: { label: 'Freelance profile', max: 5000, hint: 'For a freelance platform or your own site.' },
  portfolio_profile: { label: 'Portfolio introduction', max: 800, hint: 'For the top of your portfolio.' },
  github_profile: { label: 'GitHub profile README', max: 12000, hint: 'GitHub shows it on your profile when it is the README of a public repository named like your user name.' },
  case_study: { label: 'Project case study', max: 8000, hint: 'One project, told from the problem to the result.' },
  readme: { label: 'README improvements', max: 12000, hint: 'Sections your repository’s README does not have yet.' },
} as const;
export type PresenceType = keyof typeof PRESENCE_TYPES;
/** The texts of the Personal brand page, in the order of its tabs. */
export const BRAND_TABS = ['linkedin_headline', 'linkedin_about', 'biography', 'freelance_profile', 'portfolio_profile', 'github_profile'] as const satisfies readonly PresenceType[];
/** Types about one project or repository, not about the person. */
export const SUBJECT_TYPES: readonly PresenceType[] = ['case_study', 'readme'];

export const HEALTH_CHECKS = {
  description: 'Project description',
  documentation: 'Documentation',
  demo: 'Something to try or look at',
  organisation: 'Repository organisation',
  relevance: 'Relevance to your target roles',
  functionality: 'Evidence that it works',
  completeness: 'Your part and the result',
} as const;
export type HealthCheckKey = keyof typeof HEALTH_CHECKS;
