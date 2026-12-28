import { Schema, Types } from 'mongoose';
import {
  APPLICATION_STATUSES,
  EMPLOYMENT_TYPES,
  INTERVIEW_TYPES,
  JOB_STATUSES,
  NOTIFICATION_TYPES,
  OPPORTUNITY_KINDS,
  JOB_ORIGINS,
  POST_CHANNELS,
  RECORD_STATES,
  RISK_LEVELS,
  OUTREACH_CHANNELS,
  OUTREACH_STATUSES,
  PROFILE_ITEM_TYPES,
  RECRUITER_STATUSES,
  VERIFICATION_STATES,
  WORK_MODES, PRESENCE_TYPES, FREELANCE_STATUSES, CLIENT_PROJECT_STATUSES, PRICING_LABELS, CURRENCIES, DOCUMENT_CATEGORIES, EVIDENCE_KINDS, COMPANY_STAGES, CONTACT_CATEGORIES, RESEARCH_TOPICS, KNOWLEDGE_SOURCES, JOURNAL_KIND_LABELS, REVIEW_TYPES, GOAL_HORIZONS, ACHIEVEMENT_CATEGORIES, GOAL_KIND_LABELS, GOAL_STATUS_LABELS, LEARNING_STATUS_LABELS, LEARNING_TYPE_LABELS } from '@careeros/shared';

const { ObjectId, Mixed } = Schema.Types;
const opts = { timestamps: true, versionKey: false } as const;
const uid = { type: ObjectId, ref: 'User', required: true, index: true };

export const UserSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['owner', 'user'], default: 'owner' },
    lastLoginAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockedUntil: Date,
    deletedAt: Date,
    /** Lock the app after this long without a click or a key. Not set: never. */
    lockAfterMinutes: Number,
    /** A backup or restore that runs now. `at` is renewed while it does; an old one was cut off. */
    dataTask: new Schema({ what: { type: String, enum: ['backup', 'restore'] }, step: String, at: Date, safety: String, keptEnc: { type: String, select: false } }, { _id: false }),
    lastDataTask: new Schema({ what: String, ok: Boolean, at: Date, detail: String, file: String }, { _id: false }),
  },
  { ...opts, collection: 'users' },
);
UserSchema.index({ email: 1 }, { unique: true });

export const SessionSchema = new Schema(
  {
    userId: uid,
    tokenHash: { type: String, required: true },
    csrfToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    userAgent: String,
    ip: String,
    lastSeenAt: Date,
    /** The last click or key, unlike `lastSeenAt`, which pages renew on their own. */
    activeAt: Date,
    lockedAt: Date,
  },
  { ...opts, collection: 'sessions' },
);
SessionSchema.index({ tokenHash: 1 }, { unique: true });

/**
 * v2 M10: MCP access tokens. Let CareerOS's own MCP servers (or another MCP client) call an explicit
 * allowlist of API endpoints on the user's behalf. Only a hash is stored; the token is shown once.
 */
export const API_TOKEN_SCOPES = ['read', 'prepare', 'send_approved', 'capture'] as const;
export const ApiTokenSchema = new Schema(
  {
    userId: uid,
    name: { type: String, required: true },
    prefix: String,
    tokenHash: { type: String, required: true, select: false },
    scopes: [{ type: String, enum: API_TOKEN_SCOPES }],
    expiresAt: { type: Date, required: true },
    lastUsedAt: Date,
    revokedAt: Date,
  },
  { ...opts, collection: 'api_tokens' },
);
ApiTokenSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CareerProfileSchema = new Schema(
  {
    userId: { ...uid, index: false }, // unique index declared below
    fullName: String,
    headline: String,
    summary: String,
    email: String,
    phone: String,
    location: String,
    city: String,
    state: String,
    country: String,
    links: { github: String, linkedin: String, portfolio: String, website: String, naukri: String },
    otherLinks: { type: [new Schema({ label: String, url: String }, { _id: false })], default: undefined },
    /** For templates that show a photo. The file lies under STORAGE_DIR/photos. */
    photo: { type: new Schema({ key: String, size: Number, at: Date }, { _id: false }) },
    naukriUpdatedAt: Date,
    softSkills: [String],
    totalYearsExperience: Number,
    preferences: {
      locationTiers: { type: [Number], default: [1, 2, 3, 4, 5, 6, 7] },
      /** Home country and priority areas; unset means the editable defaults. */
      locations: Mixed,
      careerFields: { type: [String], default: undefined },
      locationModelVersion: Number,
      includeInternationalOnsite: { type: Boolean, default: false },
      countries: [String],
      radiusKm: Number,
      remoteTimezones: [String],
      jobTitles: [String],
      employmentTypes: { type: [String], default: ['full_time', 'contract', 'freelance'] },
      workModes: { type: [String], default: ['onsite', 'hybrid', 'remote'] },
      expectedSalaryMin: Number,
      expectedSalaryMax: Number,
      currentSalary: Number,
      salaryCurrency: { type: String, default: 'INR' },
      noticePeriodDays: Number,
      freelanceRate: Number,
      freelanceCurrency: String,
      openToRelocation: { type: Boolean, default: false },
      minMatchScore: { type: Number, default: 60 },
      /** What a new resume begins with: template, language, look. */
      resume: Mixed,
    },
    /** field name -> verification state for the scalar fields above */
    fieldVerification: { type: Mixed, default: {} },
    /** field name -> where its value came from and when: { source, at } */
    fieldSource: Mixed,
    profileVersion: { type: Number, default: 1 },
  },
  { ...opts, collection: 'career_profiles' },
);
CareerProfileSchema.index({ userId: 1 }, { unique: true });

/**
 * One collection for experiences, skills, education, certifications, projects and achievements
 * (discriminated by `type`). The API exposes them as separate resources.
 */
export const ProfileItemSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: PROFILE_ITEM_TYPES, required: true },
    title: { type: String, required: true },
    organization: String,
    location: String,
    startDate: String,
    endDate: String,
    current: Boolean,
    description: String,
    bullets: [String],
    skills: [String],
    url: String,
    level: String,
    category: String,
    verification: { type: String, enum: VERIFICATION_STATES, default: 'user' },
    evidence: [String],
    verifiedAt: Date,
    proficiency: Number,
    expiresAt: String,
    credentialId: String,
    /** Projects: false keeps it out of resumes and messages. Not set means it may be used. */
    inApplications: Boolean,
    /** Roles only. */
    employmentType: { type: String, enum: [...EMPLOYMENT_TYPES, null] },
    /** What shows that this entry is true: a certificate, a letter, a page. */
    evidenceRefs: { type: [new Schema({ kind: { type: String, enum: EVIDENCE_KINDS, required: true }, id: String, url: String, label: String }, { _id: false, id: false })], default: undefined },
    source: { type: String, enum: ['resume', 'github', 'manual', 'seed', 'ai'], default: 'manual' },
    sourceRef: String,
    /** Further facts: team size, role in a project, field of study. See itemDetailsSchema. */
    details: Mixed,
    /** field name -> { source, state, at }. A field that is not named has the source and state of the entry. */
    fields: Mixed,
    order: { type: Number, default: 0 },
    deletedAt: Date,
  },
  { ...opts, collection: 'profile_items' },
);
ProfileItemSchema.index({ userId: 1, type: 1, order: 1 });
ProfileItemSchema.index({ userId: 1, type: 1, title: 1 });

/** Evidence Vault: STAR records. Only "ready" and "shareable" ones may be used in applications. */
export const AchievementSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    situation: String,
    task: String,
    action: String,
    result: String,
    date: String,
    skills: [String],
    evidenceRefs: [new Schema({ kind: { type: String, enum: EVIDENCE_KINDS, required: true }, id: String, url: String, label: String }, { _id: false, id: false })],
    metrics: [new Schema({ claim: { type: String, required: true }, evidenceIndex: Number, basis: String }, { _id: false })],
    visibility: { type: String, enum: ['private', 'shareable', 'public'], default: 'private' },
    status: { type: String, enum: ['draft', 'ready'], default: 'draft' },
    category: { type: String, enum: [...Object.keys(ACHIEVEMENT_CATEGORIES), null] },
    employerId: { type: ObjectId, ref: 'ProfileItem' },
    projectId: { type: ObjectId, ref: 'ProfileItem' },
    /** The line for a resume that the user chose. */
    line: String,
    deletedAt: Date,
  },
  { ...opts, collection: 'achievements' },
);
AchievementSchema.index({ userId: 1, status: 1, updatedAt: -1 });

export const ResumeSchema = new Schema(
  {
    userId: uid,
    kind: { type: String, enum: ['upload', 'version'], required: true },
    name: { type: String, required: true },
    fileName: String,
    mime: String,
    size: Number,
    storagePath: { type: String, select: false },
    sha256: String,
    extractedText: { type: String, select: false },
    parsed: Mixed,
    parseMethod: { type: String, enum: ['heuristic', 'llm', 'llm+heuristic', 'json_resume', null] },
    status: { type: String, enum: ['uploaded', 'parsed', 'reviewed', 'failed', 'draft', 'approved'], default: 'uploaded' },
    parentId: { type: ObjectId, ref: 'Resume' },
    /** The uploaded file this resume was made from. */
    importedFrom: { type: ObjectId, ref: 'Resume' },
    version: { type: Number, default: 1 },
    jobId: { type: ObjectId, ref: 'Job' },
    content: Mixed,
    groundingIssues: [Mixed],
    generatedBy: String,
    isDefault: { type: Boolean, default: false },
    history: [{ at: Date, note: String, content: Mixed, facts: Mixed }],
    /** Facts copied from the profile when they were taken over: { takenAt, person, items: { id: facts } }. */
    facts: Mixed,
    /** Made for a job: when, which job and what it asks for, from which resume, and how that one read then. */
    tailoring: Mixed,
    /** Counts every save, so that two open windows cannot overwrite each other. */
    rev: { type: Number, default: 0 },
    /** The step of the form you were at. */
    step: Number,
    archivedAt: Date,
    deletedAt: Date,
  },
  { ...opts, collection: 'resumes', minimize: false },
);
ResumeSchema.index({ userId: 1, kind: 1, createdAt: -1 });
ResumeSchema.index({ userId: 1, sha256: 1 });

/**
 * A resume as it was approved or sent: complete text, template and settings. Append-only. Nothing in it points to the profile,
 * so no later edit can change what it says.
 */
export const ResumeVersionSchema = new Schema(
  {
    userId: uid,
    resumeId: { type: ObjectId, ref: 'Resume', required: true },
    number: { type: Number, required: true },
    parentNumber: Number,
    name: String,
    reason: { type: String, enum: ['approved', 'sent', 'attached', 'upgrade'], required: true },
    /** Something the reader has to know, for example that it was made from an older record. */
    note: String,
    content: Mixed,
    facts: Mixed,
    document: { type: Mixed, required: true },
    /** Template and settings with every value filled in. */
    look: Mixed,
    changes: [Mixed],
    summary: String,
    jobId: { type: ObjectId, ref: 'Job' },
    target: { type: new Schema({ title: String, company: String }, { _id: false }) },
    contentHash: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { ...opts, collection: 'resume_versions', minimize: false },
);
ResumeVersionSchema.index({ resumeId: 1, number: 1 }, { unique: true });
ResumeVersionSchema.index({ userId: 1, at: -1 });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'] as const) {
  ResumeVersionSchema.pre(op, function () {
    throw new Error('resume_versions is append-only');
  });
}

/** Every file made from a resume or letter: what, from which version, when. The file itself can be made again; one that was sent is kept. */
export const ResumeExportSchema = new Schema(
  {
    userId: uid,
    resumeId: { type: ObjectId, ref: 'Resume' },
    documentId: { type: ObjectId, ref: 'ApplicationDocument' },
    /** The fixed version it was made from. Missing: from a draft. */
    versionId: { type: ObjectId, ref: 'ResumeVersion' },
    number: Number,
    format: { type: String, enum: ['pdf', 'docx', 'txt', 'png', 'jpg', 'zip'], required: true },
    fileName: String,
    size: Number,
    sha256: String,
    /** `gone`: made and handed out, the file itself was cleaned up since. */
    state: { type: String, enum: ['waiting', 'making', 'done', 'failed', 'gone'], default: 'done' },
    /** Text, look and options it was made from. */
    hash: String,
    error: String,
    /** Name of the kept file under STORAGE_DIR/exports. */
    storageKey: { type: String, select: false },
    options: Mixed,
    /** Attached to something: never cleaned up. */
    keep: { type: Boolean, default: false },
    usedFor: { type: String, enum: ['download', 'application', 'email'], default: 'download' },
    downloads: { type: Number, default: 0 },
    downloadedAt: Date,
    at: { type: Date, required: true },
  },
  { ...opts, collection: 'resume_exports' },
);
ResumeExportSchema.index({ userId: 1, resumeId: 1, at: -1 });
ResumeExportSchema.index({ userId: 1, at: -1 });
ResumeExportSchema.index({ userId: 1, hash: 1 });

/** Results of the check: four parts, each a list with places. Findings you left on purpose keep your reason. */
export const ResumeCheckSchema = new Schema(
  {
    userId: uid,
    kind: { type: String, enum: ['resume', 'file'], required: true },
    resumeId: { type: ObjectId, ref: 'Resume' },
    /** The uploaded file that was checked. Missing for a file that was only checked and not kept. */
    uploadId: { type: ObjectId, ref: 'Resume' },
    name: String,
    number: Number,
    /** What text and look were checked. Another hash means: changed since. */
    hash: { type: String, required: true },
    jobId: { type: ObjectId, ref: 'Job' },
    job: Mixed,
    items: [Mixed],
    skills: [Mixed],
    tasks: [Mixed],
    parts: Mixed,
    total: Number,
    ignored: [{ _id: false, key: String, reason: String, at: Date }],
    before: Mixed,
    at: { type: Date, required: true },
  },
  { ...opts, collection: 'resume_checks', minimize: false },
);
ResumeCheckSchema.index({ userId: 1, resumeId: 1, at: -1 });
ResumeCheckSchema.index({ userId: 1, at: -1 });

/** New wording that waits for the person's decision, and what was decided. Nothing here is part of a resume until it is accepted. */
export const ResumeSuggestionSchema = new Schema(
  {
    userId: uid,
    resumeId: { type: ObjectId, ref: 'Resume', required: true },
    action: { type: String, required: true },
    target: { type: Mixed, required: true },
    old: Mixed,
    now: Mixed,
    reason: { type: String, required: true },
    /** `rules`, or the provider that wrote it. */
    by: { type: String, default: 'rules' },
    state: { type: String, enum: ['open', 'accepted', 'refused', 'gone'], default: 'open' },
    /** The person changed the text before taking it over. */
    edited: Boolean,
    taken: Mixed,
    at: { type: Date, required: true },
    decidedAt: Date,
  },
  { ...opts, collection: 'resume_suggestions', minimize: false },
);
ResumeSuggestionSchema.index({ userId: 1, resumeId: 1, state: 1, at: -1 });

export const CareerDocumentSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    category: { type: String, enum: DOCUMENT_CATEGORIES, default: 'other' },
    tags: [String],
    version: { type: Number, default: 1 },
    previousVersions: [new Schema({ version: Number, fileName: String, mime: String, size: Number, sha256: String, storagePath: { type: String, select: false }, at: Date }, { _id: false })],
    fileName: String,
    mime: String,
    size: Number,
    storagePath: { type: String, select: false },
    sha256: String,
    text: { type: String, select: false },
    indexInKnowledgeBase: { type: Boolean, default: true },
    deletedAt: Date,
  },
  { ...opts, collection: 'career_documents' },
);

export const GithubRepoSchema = new Schema(
  {
    userId: uid,
    repoId: { type: Number, required: true },
    fullName: String,
    name: String,
    description: String,
    htmlUrl: String,
    homepage: String,
    private: Boolean,
    fork: Boolean,
    archived: Boolean,
    languages: Mixed,
    topics: [String],
    stars: Number,
    pushedAt: Date,
    readmeExcerpt: String,
    manifestDeps: [String],
    detectedSkills: [String],
    /** What the file list and README show (see RepoChecks). Missing until the first sync that read them. */
    checks: Mixed,
    /** Commits on the default branch by the user's GitHub account. Activity, not proof of employment. */
    contributions: { mine: Number, total: Number, contributors: Number },
    summary: String,
    included: { type: Boolean, default: false },
    projectItemId: { type: ObjectId, ref: 'ProfileItem' },
    lastSyncedAt: Date,
  },
  { ...opts, collection: 'github_repositories' },
);
GithubRepoSchema.index({ userId: 1, repoId: 1 }, { unique: true });

export const JobSourceSchema = new Schema(
  {
    userId: uid,
    key: { type: String, required: true },
    enabled: { type: Boolean, default: false },
    credentialsEnc: { type: String, select: false },
    options: { type: Mixed, default: {} },
    lastRunAt: Date,
    lastStatus: { type: String, enum: ['ok', 'error', 'blocked', 'never'], default: 'never' },
    lastError: String,
    lastCount: Number,
    health: { ok: Boolean, detail: String, checkedAt: Date },
    /** v2: user-defined source (feed, JSON feed, careers page, MCP tool). Built-ins have no definition. */
    custom: { type: Mixed, default: null },
    label: String,
    /** v2: per-source pacing and circuit breaker. */
    minIntervalMinutes: Number,
    consecutiveFailures: { type: Number, default: 0 },
    circuitOpenUntil: Date,
    lastFetchAt: Date,
    /** The last time it answered. */
    lastOkAt: Date,
    discoveredFrom: String,
  },
  { ...opts, collection: 'job_sources' },
);
JobSourceSchema.index({ userId: 1, key: 1 }, { unique: true });

export const JobSearchSchema = new Schema(
  {
    userId: uid,
    trigger: { type: String, enum: ['manual', 'automation'], default: 'manual' },
    mode: { type: String, enum: ['full', 'incremental'], default: 'full' },
    params: Mixed,
    status: { type: String, enum: ['running', 'completed', 'partial', 'failed', 'skipped', 'interrupted'], default: 'running' },
    startedAt: Date,
    /** Written again and again while it runs. An old time means that the program stopped. */
    aliveAt: Date,
    finishedAt: Date,
    perSource: [{ source: String, fetched: Number, created: Number, updated: Number, duplicates: Number, skipped: Number, error: String, durationMs: Number, attempts: Number, skippedReason: String, olderThanCursor: Number, unchanged: Number, rematched: Number, filtered: Number }],
    totals: { fetched: Number, created: Number, updated: Number, duplicates: Number, filtered: Number },
    automationRunId: ObjectId,
    /** The research this scan belongs to. */
    researchRunId: ObjectId,
  },
  { ...opts, collection: 'job_searches' },
);
JobSearchSchema.index({ userId: 1, startedAt: -1 });

export const JobSchema = new Schema(
  {
    userId: uid,
    kind: { type: String, enum: OPPORTUNITY_KINDS, default: 'job' },
    source: { type: String, required: true },
    sourceLabel: String,
    externalId: String,
    sources: [{ source: String, externalId: String, url: String, firstSeenAt: Date, lastSeenAt: Date }],
    url: String,
    applyUrl: String,
    canonicalUrl: String,
    title: { type: String, required: true },
    company: String,
    companyNorm: String,
    location: String,
    locationTier: { type: Number, default: 0 },
    city: String,
    country: String,
    workMode: { type: String, enum: WORK_MODES, default: 'unknown' },
    indiaEligible: Boolean,
    relocation: Boolean,
    startup: { type: Boolean, default: false },
    description: String,
    descriptionHash: String,
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'unknown' },
    experienceText: String,
    salaryText: String,
    salary: { min: Number, max: Number, currency: String, period: String },
    tags: [String],
    postedAt: Date,
    firstSeenAt: Date,
    lastSeenAt: Date,
    lastVerifiedAt: Date,
    /** The source allows a copy for some hours only, and did not confirm it since. Title and link stay, because a record of yours uses them. */
    textRemovedAt: Date,
    expiresAt: Date,
    status: { type: String, enum: JOB_STATUSES, default: 'unverified' },
    fingerprint: String,
    requirements: Mixed,
    saved: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
    authorName: String,
    contact: String,
    budget: String,
    paymentType: String,
    duration: String,
    deadline: Date,
    injectionWarnings: [String],
    /** Kinds of request in the post that are worth checking (see wordingFlags). */
    wordingWarnings: { type: [String], default: undefined },
    notifiedAt: Date,
    notifiedScore: Number,
    importedManually: { type: Boolean, default: false },
    /** A formal job listing, or an opening read from a post. What kind of work it is stands in `kind`. */
    origin: { type: String, enum: JOB_ORIGINS, default: 'listing' },
    /** The kind before the upgrade that split origin and kind. */
    wasKind: String,
    platform: String,
    /** Details of a post, each with its quote (OpeningFacts). */
    facts: Mixed,
    /** Details a model added, each with its words from this very listing: { at, model, facts: [{ field, value, quote }], refused }. */
    aiRead: Mixed,
    /** Details you corrected: [{ field, skill, value, was, before, at }]. Later scans keep them. */
    corrections: { type: [Mixed], default: undefined },
    /** Risk level with reasons, and what you found out yourself. It never touches the match. */
    trust: Mixed,
    riskLevel: { type: String, enum: RISK_LEVELS },
    authorUrl: String,
    authorType: String,
    contactEmail: String,
    contactPhone: String,
    contactLink: String,
    contactWays: { type: [String], default: undefined },
    /** Seen again as a new post by the same person. */
    timesPosted: Number,
    repostedAt: Date,
    /** Openings that may be the same one. You decide. */
    maybeSame: { type: [{ _id: false, jobId: ObjectId, relation: String, why: [String], ai: Mixed }], default: undefined },
    /** Openings you said are another one. */
    apartFrom: { type: [ObjectId], default: undefined },
    /** Set on an opening that was joined with another one. It stays here, so the join can be undone. */
    mergedInto: ObjectId,
  },
  { ...opts, collection: 'jobs' },
);
JobSchema.index({ userId: 1, origin: 1, status: 1, firstSeenAt: -1 });
JobSchema.index({ userId: 1, source: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });
JobSchema.index({ userId: 1, canonicalUrl: 1 }, { unique: true, partialFilterExpression: { canonicalUrl: { $type: 'string' } } });
JobSchema.index({ userId: 1, fingerprint: 1 });
JobSchema.index({ userId: 1, companyNorm: 1 });
JobSchema.index({ userId: 1, locationTier: 1, postedAt: -1 });
JobSchema.index({ userId: 1, kind: 1, status: 1, firstSeenAt: -1 });
JobSchema.index({ userId: 1, createdAt: -1 }); // found since a date: dashboard, analytics, reports
JobSchema.index({ title: 'text', company: 'text', description: 'text', tags: 'text' }, { weights: { title: 10, company: 5, tags: 3, description: 1 }, name: 'job_text' });

/**
 * One place where an opening was seen: a pasted post, an alert email, a feed entry. `text` is the original and is never changed.
 * One post can lead to several openings, and one opening can have several records.
 */
export const SourceRecordSchema = new Schema(
  {
    userId: uid,
    platform: String,
    channel: { type: String, enum: POST_CHANNELS, required: true },
    /** The job source it came from, for posts that were fetched. */
    source: String,
    sourceLabel: String,
    url: String,
    canonicalUrl: String,
    externalId: String,
    text: { type: String, default: '' },
    /** Same words, whatever the spacing and the contact details. */
    textHash: String,
    authorName: String,
    authorUrl: String,
    authorHeadline: String,
    postedAt: Date,
    capturedAt: Date,
    reading: Mixed,
    readBy: String,
    /** What a sorting model makes of an unclear post. A hint: it changes nothing. */
    ai: Mixed,
    /** Your corrections. They win over the reading, and the reading stays as it was. */
    edits: Mixed,
    /** check: waits for you · listed: led to an opening · dismissed: by you · filed: read as something else than an opening. */
    state: { type: String, enum: RECORD_STATES, default: 'check' },
    reason: String,
    /** Per opening: the saved one it seems to be. */
    found: Mixed,
    jobIds: [{ type: ObjectId, ref: 'Job' }],
    contactId: ObjectId,
    warnings: [String],
    emailId: String,
    fileName: String,
    decidedAt: Date,
    decidedBy: { type: String, enum: ['you', 'rule'] },
    textRemovedAt: Date,
  },
  { ...opts, collection: 'source_records' },
);
SourceRecordSchema.index({ userId: 1, state: 1, capturedAt: -1 });
SourceRecordSchema.index({ userId: 1, jobIds: 1 });
SourceRecordSchema.index({ userId: 1, textHash: 1 });
SourceRecordSchema.index({ userId: 1, canonicalUrl: 1 });
SourceRecordSchema.index({ userId: 1, source: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });

/** What joining two openings changed, so that it can be taken back exactly. */
export const OpportunityMergeSchema = new Schema(
  {
    userId: uid,
    keptId: { type: ObjectId, required: true },
    /** The other opening, or, when a new post was joined before it became one, the post and its place in it. */
    otherId: ObjectId,
    recordId: ObjectId,
    opening: Number,
    otherTitle: String,
    relation: String,
    why: [String],
    by: { type: String, enum: ['you', 'rule'], default: 'you' },
    before: Mixed,
    after: Mixed,
    sources: Mixed,
    moved: Mixed,
    undoneAt: Date,
  },
  { ...opts, collection: 'opportunity_merges' },
);
OpportunityMergeSchema.index({ userId: 1, keptId: 1, createdAt: -1 });

/** A search on the Discover page under a name of your own. */
export const SavedSearchSchema = new Schema(
  {
    userId: uid, name: { type: String, required: true }, params: Mixed, openedAt: Date,
    /** A saved research: your sentence, the rules made from it, and when it was last run. Not set for a saved filter of the job list. */
    research: { type: new Schema({ sentence: String, input: Mixed, plan: Mixed, sources: [String], mode: String, minScore: Number, scheduled: Boolean, lastRunId: ObjectId, lastRunAt: Date }, { _id: false }), default: undefined },
  },
  { ...opts, collection: 'saved_searches' },
);
SavedSearchSchema.index({ userId: 1, name: 1 }, { unique: true });

export const JobMatchSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, ref: 'Job', required: true },
    /** Null: the post says too little to score. */
    score: { type: Number, default: null },
    result: Mixed,
    profileVersion: Number,
    weightsHash: String,
    narrative: String,
    narrativeProviderId: String,
    computedAt: Date,
  },
  { ...opts, collection: 'job_matches' },
);
JobMatchSchema.index({ userId: 1, jobId: 1 }, { unique: true });
JobMatchSchema.index({ userId: 1, score: -1 });
/** Job lists join their match by job id alone. */
JobMatchSchema.index({ jobId: 1 });

const ActivitySchema = new Schema({ at: { type: Date, default: Date.now }, type: String, from: String, to: String, note: String }, { _id: false });

export const ApplicationSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, ref: 'Job' },
    title: { type: String, required: true },
    company: { type: String, required: true },
    companyNorm: String,
    titleNorm: String,
    url: String,
    source: String,
    status: { type: String, enum: APPLICATION_STATUSES, default: 'discovered' },
    appliedAt: Date,
    followUpAt: Date,
    resumeVersionId: { type: ObjectId, ref: 'Resume' },
    /** The fixed version that belongs to this application. */
    resumeFixedId: { type: ObjectId, ref: 'ResumeVersion' },
    coverLetterId: { type: ObjectId, ref: 'ApplicationDocument' },
    recruiterIds: [{ type: ObjectId, ref: 'Recruiter' }],
    notes: String,
    salary: String,
    location: String,
    mode: { type: String, enum: ['assisted', 'api', 'external'], default: 'assisted' },
    submittedConfirmedByUser: { type: Boolean, default: false },
    /** Who confirmed the submission and the evidence given. */
    confirmation: { type: new Schema({ by: { type: String, enum: ['user', 'gmail_api'] }, method: String, reference: String, confirmedAt: Date }, { _id: false }) },
    /** Set when the application ends; `stage` is the status it ended from. */
    outcome: { type: new Schema({ result: { type: String, enum: ['rejected', 'offer', 'withdrawn'] }, stage: String, reason: String, at: Date }, { _id: false }) },
    /** Checklist items the user ticked, with the text they saw. */
    qualityChecks: [new Schema({ key: String, detail: String, at: Date }, { _id: false })],
    activity: [ActivitySchema],
    order: { type: Number, default: 0 },
    deletedAt: Date,
  },
  { ...opts, collection: 'applications' },
);
ApplicationSchema.index({ userId: 1, status: 1, order: 1 });
ApplicationSchema.index({ userId: 1, followUpAt: 1 });
ApplicationSchema.index({ userId: 1, companyNorm: 1, titleNorm: 1 });
ApplicationSchema.index({ userId: 1, appliedAt: -1 });
ApplicationSchema.index({ userId: 1, jobId: 1 });

/**
 * What was sent, frozen at the moment the submission was confirmed: job text, resume, cover letter, answers and score.
 * Append-only: later edits to the resume or the job never change it.
 */
export const ApplicationVersionSchema = new Schema(
  {
    userId: uid,
    applicationId: { type: ObjectId, ref: 'Application', required: true },
    version: { type: Number, required: true },
    capturedAt: { type: Date, required: true },
    confirmation: Mixed,
    job: Mixed,
    resume: Mixed,
    coverLetter: Mixed,
    answers: Mixed,
    match: Mixed,
    /** The quality checklist as it stood at submission. Not part of contentHash. */
    quality: Mixed,
    contentHash: { type: String, required: true },
  },
  { ...opts, collection: 'application_versions' },
);
ApplicationVersionSchema.index({ applicationId: 1, version: 1 }, { unique: true });
ApplicationVersionSchema.index({ userId: 1, capturedAt: -1 });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'] as const) {
  ApplicationVersionSchema.pre(op, function () {
    throw new Error('application_versions is append-only');
  });
}

export const ApplicationDocumentSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: ['cover_letter', 'application_answers', 'intro', 'other'], required: true },
    jobId: { type: ObjectId, ref: 'Job' },
    applicationId: { type: ObjectId, ref: 'Application' },
    title: String,
    content: Mixed,
    version: { type: Number, default: 1 },
    previousVersions: [{ content: Mixed, tone: String, at: Date }],
    groundingIssues: [Mixed],
    generatedBy: String,
    /** Tone of a letter, and the resume it was written from. */
    tone: String,
    resumeId: { type: ObjectId, ref: 'Resume' },
    notice: String,
    status: { type: String, enum: ['draft', 'approved'], default: 'draft' },
    deletedAt: Date,
  },
  { ...opts, collection: 'application_documents' },
);
ApplicationDocumentSchema.index({ userId: 1, jobId: 1, type: 1 });

/** Target companies the user chose. Figures about them are counted from other collections on read. */
export const CompanySchema = new Schema(
  {
    userId: uid,
    name: { type: String, required: true },
    companyNorm: { type: String, required: true },
    aliases: [String],
    aliasNorms: [String],
    website: String,
    careersUrl: String,
    industry: String,
    headquarters: String,
    locations: [String],
    size: String,
    products: [String],
    tags: [String],
    notes: String,
    stage: { type: String, enum: COMPANY_STAGES, default: 'interested' },
    stageHistory: [new Schema({ from: String, to: String, at: Date }, { _id: false })],
    research: [new Schema({ topic: { type: String, enum: RESEARCH_TOPICS, required: true }, text: { type: String, required: true }, sourceUrl: String, recordedAt: Date })],
    researchedAt: Date,
    /** Public facts found by company research that the user has not decided on yet. Kept ones become research notes. */
    findings: [new Schema({ key: String, source: String, topic: { type: String, enum: RESEARCH_TOPICS }, text: String, sourceUrl: String, field: String, value: String, foundAt: Date })],
    /** Hashes of findings the user turned down, so the same text is not offered again. */
    dismissedFindings: { type: [String], select: false },
    researchRun: { type: new Schema({ at: Date, skipped: [new Schema({ source: String, reason: String }, { _id: false })] }, { _id: false }) },
    /** A summary of the sourced notes. Each point names the notes it rests on. */
    brief: { type: new Schema({ at: Date, providerId: String, dropped: Number, points: [new Schema({ text: String, refs: [Number] }, { _id: false })], sources: [new Schema({ n: Number, topic: String, text: String, url: String }, { _id: false })] }, { _id: false }) },
  },
  { ...opts, collection: 'companies' },
);
CompanySchema.index({ userId: 1, companyNorm: 1 }, { unique: true });

/** Professional contacts of every category. The collection keeps its first name, so older data and backups stay valid. */
export const RecruiterSchema = new Schema(
  {
    userId: uid,
    name: { type: String, required: true },
    nameNorm: String,
    company: String,
    companyNorm: String,
    role: String,
    linkedinUrl: String,
    linkedinNorm: String,
    profileUrl: String,
    profileNorm: String,
    platform: String,
    email: String,
    phone: String,
    publicInfo: String,
    sourceUrl: String,
    status: { type: String, enum: RECRUITER_STATUSES, default: 'new' },
    category: { type: String, enum: CONTACT_CATEGORIES, default: 'recruiter' },
    tags: [String],
    goal: String,
    lastContactedAt: Date,
    nextFollowUpAt: Date,
    notes: String,
    jobIds: [{ type: ObjectId, ref: 'Job' }],
    /** emailId / outreachId: set when the entry was written by a send, so one message is never listed twice. */
    communications: [{ channel: String, direction: String, summary: String, occurredAt: Date, emailId: ObjectId, outreachId: ObjectId }],
    /** Contacts the user said are someone else, so the pair is not offered again. */
    apartFrom: { type: [ObjectId], default: undefined },
    /** Set on a record that was merged into another one. It stays here, so the merge can be undone. */
    mergedInto: ObjectId,
    deletedAt: Date,
  },
  { ...opts, collection: 'recruiters' },
);
RecruiterSchema.index({ userId: 1, nameNorm: 1, companyNorm: 1 });
RecruiterSchema.index({ userId: 1, email: 1 });
RecruiterSchema.index({ userId: 1, linkedinNorm: 1 });
RecruiterSchema.index({ userId: 1, nextFollowUpAt: 1 });
RecruiterSchema.index({ userId: 1, companyNorm: 1 });

/** What a merge of two contacts changed, so that it can be taken back exactly. */
export const ContactMergeSchema = new Schema(
  {
    userId: uid,
    keptId: { type: ObjectId, required: true },
    otherId: { type: ObjectId, required: true },
    keptName: String,
    otherName: String,
    /** Fields of the kept record before and after. */
    before: Mixed,
    after: Mixed,
    added: { tags: [String], jobIds: [ObjectId], communications: [ObjectId] },
    /** Records that pointed at the other contact. `shared`: applications that already had both. */
    moved: { applications: [ObjectId], shared: [ObjectId], outreach: [ObjectId], emails: [ObjectId], leads: [ObjectId], projects: [ObjectId] },
    undoneAt: Date,
  },
  { ...opts, collection: 'contact_merges' },
);
ContactMergeSchema.index({ userId: 1, keptId: 1, createdAt: -1 });

export const OutreachSchema = new Schema(
  {
    userId: uid,
    channel: { type: String, enum: OUTREACH_CHANNELS, required: true },
    purpose: String,
    /** Message type key (packages/ai messages.ts) and version (recommended / formal / concise / detailed). */
    messageType: String,
    variant: String,
    /** What the message is for, in one sentence, as shown when it was written. */
    purposeText: String,
    issues: [{ _id: false, level: String, code: String, message: String }],
    recruiterId: { type: ObjectId, ref: 'Recruiter' },
    jobId: { type: ObjectId, ref: 'Job' },
    applicationId: { type: ObjectId, ref: 'Application' },
    interviewId: { type: ObjectId, ref: 'Interview' },
    /** The freelance lead a proposal belongs to. */
    leadId: { type: ObjectId, ref: 'FreelanceProposal' },
    recipient: String,
    recipientName: String,
    subject: String,
    body: String,
    status: { type: String, enum: OUTREACH_STATUSES, default: 'draft' },
    generatedBy: String,
    approvedAt: Date,
    sentAt: Date,
    sentVia: String,
    emailMessageId: { type: ObjectId, ref: 'EmailMessage' },
    /** The message template it was written from: a built-in key or the id of the user's own. */
    templateId: String,
    /** For an answer written in the inbox: the conversation it belongs to. */
    threadKey: String,
    /** Documents chosen for this email: resume:<id> or document:<id>. Not set until the user chose. */
    attachmentIds: { type: [String], default: undefined },
    /** Answers the user wrote down for a message without a saved contact. */
    replies: [new Schema({ at: Date, body: String, channel: String }, { _id: false })],
    repliedAt: Date,
    /** Earlier wordings of an edited draft, newest last (20 kept). */
    revisions: [new Schema({ at: Date, subject: String, body: String }, { _id: false })],
  },
  { ...opts, collection: 'outreach_messages' },
);
OutreachSchema.index({ userId: 1, recruiterId: 1, createdAt: -1 });
OutreachSchema.index({ userId: 1, applicationId: 1 });
OutreachSchema.index({ userId: 1, interviewId: 1 });
OutreachSchema.index({ userId: 1, leadId: 1 }, { partialFilterExpression: { leadId: { $type: 'objectId' } } });

/** The user's own message templates. The built-in ones live in packages/ai/src/templates.ts. */
export const MessageTemplateSchema = new Schema(
  {
    userId: uid,
    name: { type: String, required: true },
    channel: { type: String, enum: OUTREACH_CHANNELS, required: true },
    whenToUse: String,
    subject: String,
    body: { type: String, required: true },
    /** Built-in template or own template it was copied from. */
    copiedFrom: String,
    deletedAt: Date,
  },
  { ...opts, collection: 'message_templates' },
);
MessageTemplateSchema.index({ userId: 1, name: 1 });

/** One email the user approved for a set time: exactly this text, address, attachments, account and time, or nothing. */
export const ScheduledMessageSchema = new Schema(
  {
    userId: uid,
    emailId: { type: ObjectId, ref: 'EmailMessage', required: true },
    approvalId: { type: ObjectId, required: true },
    outreachId: { type: ObjectId, ref: 'Outreach' },
    sendAt: { type: Date, required: true },
    /** missed: CareerOS was off at that time. changed: something the user approved is different now. Neither is ever sent. */
    status: { type: String, enum: ['scheduled', 'sending', 'sent', 'missed', 'changed', 'cancelled', 'failed'], default: 'scheduled' },
    reason: String,
    finishedAt: Date,
  },
  { ...opts, collection: 'scheduled_messages' },
);
ScheduledMessageSchema.index({ status: 1, sendAt: 1 });
ScheduledMessageSchema.index({ userId: 1, sendAt: -1 });
ScheduledMessageSchema.index({ approvalId: 1 }, { unique: true });

/** "No answer needed" for one conversation of the outreach inbox, up to that moment. */
export const InboxMarkSchema = new Schema({ userId: uid, key: { type: String, required: true }, handledAt: { type: Date, required: true } }, { ...opts, collection: 'inbox_marks' });
InboxMarkSchema.index({ userId: 1, key: 1 }, { unique: true });

export const EmailAccountSchema = new Schema(
  {
    userId: uid,
    provider: { type: String, enum: ['gmail'], default: 'gmail' },
    email: String,
    scopes: [String],
    tokenEnc: { type: String, select: false },
    status: { type: String, enum: ['connected', 'error', 'revoked'], default: 'connected' },
    connectedAt: Date,
    lastError: String,
    oauthState: { type: String, select: false },
    /** Where in CareerOS the user started connecting. */
    oauthFrom: String,
    /** Reading answers from Gmail. Off until the user switches it on. */
    reading: { enabled: { type: Boolean, default: false }, enabledAt: Date, /** The last good check. */ lastCheckedAt: Date, /** The last check that failed. */ triedAt: Date, lastError: String },
    /** Job alerts from the Gmail labels the user chose. Of an email that is not about jobs only its number is kept, so it is not read twice. */
    alerts: { enabled: { type: Boolean, default: false }, enabledAt: Date, labels: [{ _id: false, id: String, name: String }], lastCheckedAt: Date, triedAt: Date, lastError: String, fails: { type: Number, default: 0 }, last: Mixed, seen: { type: [String], default: undefined } },
    /** What the reading permission was asked for: answers or alerts. */
    oauthFor: String,
  },
  { ...opts, collection: 'email_accounts' },
);
EmailAccountSchema.index({ userId: 1, provider: 1 }, { unique: true });

export const EmailMessageSchema = new Schema(
  {
    userId: uid,
    direction: { type: String, enum: ['outbound', 'inbound'], default: 'outbound' },
    to: String,
    from: String,
    subject: String,
    body: String,
    attachmentIds: [String],
    /** Names of the attachments as shown in the approval. */
    attachmentNames: [String],
    /** The attached files themselves, made when the email was shown for approval: {ref, exportId, sha256, name, fixedId, number}. */
    files: { type: [Mixed], default: undefined },
    status: { type: String, enum: ['pending_approval', 'scheduled', 'sending', 'sent', 'failed', 'cancelled', 'draft_saved', 'received'], default: 'pending_approval' },
    approvalTokenHash: { type: String, select: false },
    /** v2: the central approval (integration_permissions) for this email. */
    approvalId: ObjectId,
    payloadHash: String,
    approvalExpiresAt: Date,
    gmailId: String,
    threadId: String,
    /** The Message-ID header of a received email, so an answer lands in the same conversation. */
    messageIdHeader: String,
    /** Set on an answer: the Message-ID it replies to. */
    inReplyTo: String,
    /** The account and the rendered attachments a scheduled email was approved for. */
    approvedFrom: String,
    attachmentHash: String,
    /** The time the user chose for a scheduled email. */
    sendAt: Date,
    applicationId: { type: ObjectId, ref: 'Application' },
    recruiterId: { type: ObjectId, ref: 'Recruiter' },
    outreachId: { type: ObjectId, ref: 'Outreach' },
    sentAt: Date,
    error: String,
  },
  { ...opts, collection: 'email_messages' },
);
EmailMessageSchema.index({ userId: 1, createdAt: -1 });
EmailMessageSchema.index({ userId: 1, gmailId: 1 }, { partialFilterExpression: { gmailId: { $type: 'string' } } });
EmailMessageSchema.index({ userId: 1, applicationId: 1 });
EmailMessageSchema.index({ userId: 1, recruiterId: 1 });

export const InterviewSchema = new Schema(
  {
    userId: uid,
    applicationId: { type: ObjectId, ref: 'Application' },
    jobId: { type: ObjectId, ref: 'Job' },
    company: String,
    title: String,
    type: { type: String, enum: INTERVIEW_TYPES, default: 'technical' },
    scheduledAt: Date,
    durationMinutes: Number,
    location: String,
    meetingUrl: String,
    interviewers: String,
    notes: String,
    outcome: { type: String, enum: ['pending', 'passed', 'failed', 'cancelled'], default: 'pending' },
    stage: String,
    questions: [{ _id: false, question: String, answer: String, went: String }],
    feedback: String,
    nextSteps: String,
    followUpAt: Date,
    /** How many rounds the employer said there are. */
    rounds: Number,
    /** Questions the user wants to ask them. */
    askThem: { type: [String], default: undefined },
    reminderSentAt: Date,
  },
  { ...opts, collection: 'interviews' },
);
InterviewSchema.index({ userId: 1, scheduledAt: 1 });

export const InterviewPrepSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, ref: 'Job' },
    title: String,
    generatedBy: String,
    interviewId: { type: ObjectId, ref: 'Interview' },
    mode: { type: String, enum: ['practice', 'mock'], default: 'practice' },
    difficulty: String,
    finishedAt: Date,
    questions: [{ topic: String, category: String, question: String, keyPoints: [String], difficulty: String, source: String }],
    /** Every try is kept; the last one per question counts. */
    answers: [{ questionIndex: Number, answer: String, score: Number, rubric: [{ _id: false, key: String, score: Number, why: String }], strengths: [String], improvements: [String], improvedAnswer: String, feedbackBy: String, note: String, seconds: Number, answeredAt: Date }],
    notes: String,
  },
  { ...opts, collection: 'interview_preps' },
);

export const ConversationSchema = new Schema(
  {
    userId: uid,
    title: String,
    messages: [{ role: String, content: String, sources: [Mixed], agents: [String], warnings: { type: [String], default: undefined }, providerId: String, /** Lookups, model and time behind an answer. */ used: Mixed, /** Who was due a message then. */ followUps: { type: [Mixed], default: undefined }, at: Date }],
  },
  { ...opts, collection: 'ai_conversations' },
);

export const AiUsageSchema = new Schema(
  {
    userId: uid,
    task: String,
    providerId: String,
    model: String,
    inputTokens: Number,
    outputTokens: Number,
    costUsd: Number,
    latencyMs: Number,
    ok: Boolean,
    error: String,
    /** The CareerOS prompt behind the call and its version, such as `chat@2`. */
    prompt: String,
    /** The kind of work (AI_WORK) that the model was chosen for. */
    work: String,
    /** The part of the daily budget it was taken from: research, other or reserve. */
    budget: String,
    /** How many openings were in the request. */
    items: Number,
    /** Why it failed, as a fixed word (LlmErrorKind). */
    why: String,
    /** Was it a request to a free model? Those count against the daily quota. */
    free: Boolean,
    /** Tried again after a first failure. */
    second: Boolean,
    researchRunId: ObjectId,
  },
  { ...opts, collection: 'ai_usage' },
);
AiUsageSchema.index({ userId: 1, createdAt: -1 });

/**
 * One piece of agent work: which agent, which tools, how long, which model and prompt version, and how it ended.
 * It never holds the question, the answer or a document. Entries are removed after 180 days.
 */
export const AgentRunSchema = new Schema(
  {
    userId: uid,
    trigger: { type: String, enum: ['chat', 'page'], required: true },
    task: { type: String, required: true },
    agents: [String],
    routedBy: { type: String, enum: ['rules', 'model', 'page'] },
    status: { type: String, enum: ['ok', 'partial', 'failed'], required: true },
    steps: [new Schema({ agent: String, tool: String, level: { type: String, enum: ['read', 'prepare', 'external'] }, ok: Boolean, attempts: Number, ms: Number, items: Number, error: String }, { _id: false })],
    models: [new Schema({ task: String, prompt: String, providerId: String, model: String, ok: Boolean, ms: Number, tokens: Number }, { _id: false })],
    warnings: [String],
    entityId: String,
    ms: Number,
    error: String,
  },
  { ...opts, collection: 'agent_runs' },
);
AgentRunSchema.index({ userId: 1, createdAt: -1 });
AgentRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });

export const KnowledgeChunkSchema = new Schema(
  {
    userId: uid,
    sourceType: { type: String, enum: ['resume', ...Object.keys(KNOWLEDGE_SOURCES)], required: true },
    sourceId: String,
    sourceVersion: String,
    title: String,
    text: String,
    embedding: { type: [Number], select: false },
    embeddingModel: String,
    metadata: Mixed,
    chunkIndex: Number,
  },
  { ...opts, collection: 'knowledge_chunks' },
);
KnowledgeChunkSchema.index({ userId: 1, sourceType: 1, sourceId: 1 });
KnowledgeChunkSchema.index({ text: 'text', title: 'text' }, { name: 'kb_text' });

export const AutomationRuleSchema = new Schema(
  {
    userId: uid,
    name: String,
    enabled: { type: Boolean, default: true },
    cron: String,
    timezone: String,
    task: String,
    params: Mixed,
    lastRunAt: Date,
    lastScheduledFor: Date,
  },
  { ...opts, collection: 'automation_rules' },
);

export const AutomationRunSchema = new Schema(
  {
    userId: uid,
    ruleId: { type: ObjectId, ref: 'AutomationRule' },
    task: String,
    trigger: { type: String, enum: ['schedule', 'manual', 'catch_up'], default: 'schedule' },
    scheduledFor: Date,
    startedAt: Date,
    finishedAt: Date,
    status: { type: String, enum: ['queued', 'running', 'succeeded', 'failed', 'missed', 'dead_letter'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    error: String,
    result: Mixed,
  },
  { ...opts, collection: 'automation_runs' },
);
AutomationRunSchema.index({ userId: 1, createdAt: -1 });
AutomationRunSchema.index({ ruleId: 1, scheduledFor: 1 });

export const NotificationSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: String,
    body: String,
    link: String,
    dedupeKey: String,
    data: Mixed,
    readAt: Date,
    /** How the user wanted to be told at that moment. */
    channel: String,
    /** When it went out in the daily email. */
    digestedAt: Date,
  },
  { ...opts, collection: 'notifications' },
);
NotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
NotificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

export const ReportSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: ['daily', 'weekly', 'monthly'], required: true },
    periodStart: Date,
    periodEnd: Date,
    data: Mixed,
  },
  { ...opts, collection: 'reports' },
);
ReportSchema.index({ userId: 1, type: 1, periodStart: -1 });

export const AuditLogSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', index: true },
    action: { type: String, required: true },
    entity: String,
    entityId: String,
    ip: String,
    userAgent: String,
    meta: Mixed,
  },
  { ...opts, collection: 'audit_logs' },
);
AuditLogSchema.index({ userId: 1, createdAt: -1 });

export const SettingsSchema = new Schema(
  {
    userId: { ...uid, index: false }, // unique index declared below
    /** Automation schedule version applied to this user (2 = scheduler v2 rules added once). */
    scheduleVersion: { type: Number, default: 0 },
    /** IANA name, such as Europe/Berlin. Empty: the server's TZ_DEFAULT. */
    timeZone: String,
    ai: {
      providers: [
        {
          _id: false,
          id: String,
          kind: String,
          label: String,
          baseUrl: String,
          apiKeyEnc: String,
          model: String,
          embeddingModel: String,
          enabled: Boolean,
          allowPersonalData: Boolean,
          temperature: Number,
          maxTokens: Number,
          timeoutMs: Number,
          inputCostPerMTok: Number,
          outputCostPerMTok: Number,
        },
      ],
      defaultProviderId: String,
      fallbackProviderIds: [String],
      taskRouting: Mixed,
      /** The only service in use. Everything above is from before and stays stored, switched off. */
      openrouter: {
        keyEnc: String,
        keyAt: Date,
        /** The last test of the connection. */
        test: { at: Date, ok: Boolean, kind: { type: String }, detail: String },
        freeOnly: { type: Boolean, default: undefined },
        monthlyLimitUsd: Number,
        /** Your permission to send private texts to services that keep nothing. */
        allowPrivate: Boolean,
        allowPrivateAt: Date,
        budget: { research: Number, other: Number, reserve: Number },
        order: Mixed,
        off: { type: [String], default: undefined },
        checks: { type: [new Schema({ model: String, at: Date, ok: Boolean, mode: String, ms: Number, kind: { type: String }, detail: String, lastOkAt: Date, lastErrorAt: Date, lastError: String }, { _id: false })], default: undefined },
        /** What OpenRouter itself said about today's free requests, and until when it refuses. */
        quota: { used: Number, limit: Number, at: Date, until: Date },
        /** Set when a cost was reported although only free models are allowed. Only you can end it. */
        paused: { at: Date, model: String, costUsd: Number },
      },
    },
    matchWeights: Mixed,
    notifications: { type: Mixed, default: { inApp: true, browser: false, highMatchThreshold: 75, types: {} } },
    /** What a scan leaves out (ScanRules). */
    scan: { type: Mixed },
    /** The daily email to your own connected address. `approvedAt`: when you switched it on, for `to` only. */
    digest: { enabled: Boolean, approvedAt: Date, to: String },
    /** The user's own daily limits and data rules (SafetySettings). */
    safety: { emailPerDay: Number, linkedinPerDay: Number, stopOnBlock: Boolean, localOnly: Boolean, hidePrivate: Boolean, aiOff: Boolean },
    /** The nightly backup. `keyEnc`: the key made from the backup password, never the password. */
    backup: { enabled: Boolean, time: String, keep: Number, since: Date, lastAt: Date, lastError: String, lastErrorAt: Date, salt: { type: String, select: false }, keyEnc: { type: String, select: false } },
    /** Automatic deletion. Empty: nothing is deleted. */
    retention: { closedJobDays: Number, logDays: Number, lastAt: Date, lastJobs: Number, lastLogs: Number },
    /** Setup of a new account. Not set for accounts from before there was one. */
    onboarding: { step: Number, startedAt: Date, finishedAt: Date },
    /** Contributions of the last twelve months, as GitHub counts them. */
    githubActivity: { at: Date, login: String, total: Number, months: [{ _id: false, month: String, n: Number }] },
    githubTokenEnc: { type: String, select: false },
    githubUsername: String,
    /** Which records the assistant may look things up in, and the state of the records when they were last indexed. */
    knowledge: { sources: Mixed, signature: String, indexedAt: Date },
    /** Where approved portfolio entries are proposed (as a pull request). */
    portfolio: { repo: String, branch: String, path: String, format: { type: String, enum: ['json', 'markdown'] } },
  },
  { ...opts, collection: 'settings' },
);
SettingsSchema.index({ userId: 1 }, { unique: true });

// ------------------------------------------------------------------------------------------
// v2 collections
// ------------------------------------------------------------------------------------------

export const SourceCursorSchema = new Schema(
  {
    userId: uid,
    key: { type: String, required: true },
    /** Newest postedAt seen, for information. */
    lastPostedAt: Date,
    etag: String,
    lastModified: String,
    /** Hashes of recently seen listings (bounded) so unchanged jobs are skipped. */
    seen: { type: [String], default: [] },
    lastFullScanAt: Date,
    lastIncrementalAt: Date,
  },
  { ...opts, collection: 'source_cursors' },
);
SourceCursorSchema.index({ userId: 1, key: 1 }, { unique: true });

export const McpServerSchema = new Schema(
  {
    userId: uid,
    name: { type: String, required: true },
    catalogKey: String,
    transport: { type: String, enum: ['streamable_http', 'stdio'], required: true },
    url: String,
    command: String,
    args: [String],
    trust: { type: String, enum: ['official', 'verified', 'untrusted'], default: 'untrusted' },
    auth: { type: String, enum: ['none', 'oauth', 'api_key'], default: 'none' },
    status: { type: String, enum: ['registered', 'connected', 'needs_auth', 'error', 'disconnected'], default: 'registered' },
    /** Encrypted OAuth state and tokens / API-key headers. Never returned to clients. */
    authEnc: { type: String, select: false },
    headersEnc: { type: String, select: false },
    oauthState: { type: String, select: false },
    serverInfo: Mixed,
    instructions: String,
    capabilities: Mixed,
    resources: Mixed,
    prompts: Mixed,
    toolsCount: { type: Number, default: 0 },
    lastConnectedAt: Date,
    lastSuccessAt: Date,
    lastError: String,
    lastErrorAt: Date,
    /** The last check the user asked for. */
    test: { at: Date, ok: Boolean, detail: String },
    approvedByUserAt: Date,
  },
  { ...opts, collection: 'mcp_servers' },
);
McpServerSchema.index({ userId: 1, name: 1 }, { unique: true });

export const McpToolSchema = new Schema(
  {
    userId: uid,
    serverId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    title: String,
    description: String,
    inputSchema: Mixed,
    outputSchema: Mixed,
    annotations: Mixed,
    tier: { type: String, enum: ['read', 'prepare', 'external'], required: true },
    enabled: { type: Boolean, default: false },
    lastCalledAt: Date,
    lastOutcome: String,
  },
  { ...opts, collection: 'mcp_tools' },
);
McpToolSchema.index({ userId: 1, serverId: 1, name: 1 }, { unique: true });

export const McpExecutionLogSchema = new Schema(
  {
    userId: uid,
    serverId: ObjectId,
    serverName: String,
    tool: String,
    tier: String,
    caller: { type: String, enum: ['user', 'source', 'agent', 'automation'], default: 'user' },
    args: Mixed,
    outcome: { type: String, enum: ['ok', 'error', 'denied', 'needs_approval'], required: true },
    error: String,
    durationMs: Number,
    resultBytes: Number,
    flags: [String],
    approvalId: ObjectId,
    at: { type: Date, default: () => new Date() },
  },
  { ...opts, collection: 'mcp_execution_logs' },
);
McpExecutionLogSchema.index({ userId: 1, at: -1 });

export const ConnectedAccountSchema = new Schema(
  {
    userId: uid,
    platform: { type: String, required: true },
    mode: { type: String, enum: ['oauth', 'api_key', 'mcp', 'assisted'], required: true },
    identifier: String,
    scopes: [String],
    status: { type: String, enum: ['connected', 'expired', 'error', 'revoked', 'assisted'], default: 'connected' },
    tokenExpiresAt: Date,
    lastSyncAt: Date,
    meta: Mixed,
    /** The last real check the user asked for. */
    test: { at: Date, ok: Boolean, detail: String },
  },
  { ...opts, collection: 'connected_accounts' },
);
ConnectedAccountSchema.index({ userId: 1, platform: 1 }, { unique: true });

/** Approval requests for external actions (three tiers; only `external` needs a decision). */
export const IntegrationPermissionSchema = new Schema(
  {
    userId: uid,
    action: { type: String, required: true },
    tier: { type: String, enum: ['read', 'prepare', 'external'], required: true },
    platform: String,
    target: String,
    summary: String,
    /** Exactly what will be shared/sent. Shown on the confirmation screen. */
    payload: Mixed,
    payloadHash: String,
    requestedBy: { type: String, enum: ['user', 'ai', 'automation'], default: 'user' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'expired', 'executed', 'failed', 'replaced', 'cancelled'], default: 'pending' },
    tokenHash: { type: String, select: false },
    decidedAt: Date,
    expiresAt: Date,
    executedAt: Date,
    result: Mixed,
  },
  { ...opts, collection: 'integration_permissions' },
);
IntegrationPermissionSchema.index({ userId: 1, createdAt: -1 });

/** Application Assistant session (v2 M7): one job, ten steps, nothing submitted by CareerOS on its own. */
export const ApplySessionSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, ref: 'Job', required: true },
    applicationId: { type: ObjectId, ref: 'Application' },
    status: { type: String, enum: ['in_progress', 'awaiting_approval', 'submitted', 'abandoned'], default: 'in_progress' },
    refresh: { state: String, detail: String, via: String, checkedAt: Date },
    recommendation: Mixed,
    resumeVersionId: { type: ObjectId, ref: 'Resume' },
    baseResumeVersionId: { type: ObjectId, ref: 'Resume' },
    coverLetterId: { type: ObjectId, ref: 'ApplicationDocument' },
    answersDocId: { type: ObjectId, ref: 'ApplicationDocument' },
    outreachId: { type: ObjectId, ref: 'Outreach' },
    /** How the user chose to apply on this page, and the checklist items they ticked before an application exists. */
    channel: { type: String, enum: ['email', 'linkedin', 'portal'] },
    /** False for a message that is not the application itself: a lead, or a job already applied to. */
    countsAsApplication: Boolean,
    qualityChecks: [new Schema({ key: String, detail: String, at: Date }, { _id: false })],
    questionsSource: String,
    questions: Mixed,
    answers: Mixed,
    validation: Mixed,
    method: Mixed,
    applyEmail: { email: String, from: String },
    emailApprovalId: ObjectId,
    acknowledgedDuplicate: { type: Boolean, default: false },
    record: { confirmedAt: Date, via: String, reference: String, confirmedBy: String },
  },
  { ...opts, collection: 'apply_sessions' },
);
ApplySessionSchema.index({ userId: 1, jobId: 1, status: 1 });
ApplySessionSchema.index({ userId: 1, updatedAt: -1 });

export const PortfolioItemSchema = new Schema(
  {
    userId: uid,
    repoFullName: String,
    /** The synced repository or verified profile project this entry was built from. */
    sourceType: { type: String, enum: ['github', 'profile'], default: 'github' },
    sourceId: ObjectId,
    slug: String,
    title: { type: String, required: true },
    summary: String,
    highlights: [String],
    techStack: [String],
    links: [{ label: String, url: String }],
    /** Facts the text is based on (repo fields, README lines). Nothing outside these is claimed. */
    evidence: [String],
    status: { type: String, enum: ['draft', 'reviewed', 'pr_requested', 'pr_open', 'published', 'archived'], default: 'draft' },
    prUrl: String,
    prNumber: Number,
    prRepo: String,
    approvalId: ObjectId,
    issues: Mixed,
    reviewedAt: Date,
    publishedAt: Date,
    note: String,
  },
  { ...opts, collection: 'portfolio_items' },
);
PortfolioItemSchema.index({ userId: 1, updatedAt: -1 });

const ScopeFieldsSchema = new Schema({ summary: String, inScope: [String], deliverables: [String], outOfScope: [String], assumptions: [String], acceptance: String, revisions: Number }, { _id: false });
export const FreelanceProposalSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, index: true },
    title: { type: String, required: true },
    client: String,
    /** The client in Contacts, when known. */
    contactId: ObjectId,
    /** What the client wrote, as pasted. Quoted in the analysis, never rewritten. */
    brief: String,
    platform: String,
    url: String,
    budget: String,
    duration: String,
    deadline: Date,
    status: { type: String, enum: FREELANCE_STATUSES, default: 'discovered' },
    proposal: String,
    /** Scope, milestones and price of the proposal, as the user wrote them. */
    plan: { type: new Schema({ scope: ScopeFieldsSchema, milestones: [{ _id: false, title: String, week: Number, sharePct: Number }], currency: { type: String, enum: [...CURRENCIES, null] }, total: Number }, { _id: false }) },
    /** Counts up with every saved change of the text or the plan. The last 30 stay readable. */
    version: { type: Number, default: 0 },
    versions: [{ _id: false, v: Number, at: Date, text: String, plan: Mixed }],
    /** The version that went to the client. */
    sentVersion: Number,
    /** What the user planned next, for example a call. */
    nextStep: { type: new Schema({ text: String, at: Date }, { _id: false }) },
    rate: String,
    notes: String,
    sentAt: Date,
    /** Proposals sent in earlier rounds, when a lost lead was opened again. */
    pastProposals: [{ _id: false, text: String, sentAt: Date, outcome: String }],
    history: [{ status: String, at: Date, note: String }],
  },
  { ...opts, collection: 'freelance_proposals' },
);
FreelanceProposalSchema.index({ userId: 1, status: 1, updatedAt: -1 });

/** Texts about the person or a project (v3 M8). CareerOS never posts them; the user copies them. */
export const PresenceTextSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: Object.keys(PRESENCE_TYPES), required: true },
    /** The project or repository a case study or README is about. */
    subject: { kind: { type: String, enum: ['project', 'github'] }, id: ObjectId, title: String },
    voice: { type: String, enum: ['first', 'third'], default: 'first' },
    /** What is published today, pasted by the user, to compare with. */
    original: String,
    originalAt: Date,
    /** Where that text came from: pasted, read from GitHub, or a version the user said they published. */
    originalFrom: { type: String, enum: ['pasted', 'github', 'published', null] },
    /** The version the user said is live now. */
    liveVersion: Number,
    text: { type: String, default: '' },
    sources: [{ _id: false, n: Number, kind: { type: String }, id: String, label: String, text: String }],
    trace: [{ _id: false, text: String, refs: [Number] }],
    missing: [String],
    generatedBy: String,
    notice: String,
    version: { type: Number, default: 1 },
    versions: [{ _id: false, version: Number, text: String, at: Date, by: String }],
    status: { type: String, enum: ['draft', 'approved'], default: 'draft' },
    approvedAt: Date,
  },
  { ...opts, collection: 'presence_texts' },
);
PresenceTextSchema.index({ userId: 1, updatedAt: -1 });

/** Work for a client (v3 M8). Totals, profit and risks are worked out on read from what is recorded here and on the invoices. */
export const ClientProjectSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    clientName: String,
    contactId: ObjectId,
    /** The lead this came from. */
    leadId: ObjectId,
    status: { type: String, enum: Object.keys(CLIENT_PROJECT_STATUSES), default: 'planned' },
    pricing: { type: String, enum: Object.keys(PRICING_LABELS), default: 'fixed' },
    currency: { type: String, enum: CURRENCIES, required: true },
    price: Number,
    hourlyRate: Number,
    startDate: String,
    deadline: String,
    completedAt: Date,
    brief: String,
    scope: { summary: String, inScope: [String], deliverables: [String], outOfScope: [String], assumptions: [String], acceptance: String, revisions: Number },
    /** Set when the user records that the client agreed. Any later change to the scope clears it. */
    scopeAgreed: { at: String, note: String },
    scopeVersions: [{ _id: false, at: Date, text: String, agreedAt: String }],
    estimate: [{ _id: false, task: String, lowHours: Number, highHours: Number }],
    milestones: [{ title: String, dueDate: String, amount: Number, doneAt: String }],
    /** A record that terms were agreed. CareerOS writes no contracts. */
    contract: { signedOn: String, documentId: ObjectId, note: String },
    time: [{ date: String, hours: Number, note: String }],
    costs: [{ date: String, label: String, amount: Number }],
    feedback: [{ date: String, text: String, mayQuote: Boolean }],
    notes: String,
  },
  { ...opts, collection: 'client_projects' },
);
ClientProjectSchema.index({ userId: 1, status: 1, updatedAt: -1 });
ClientProjectSchema.index({ userId: 1, leadId: 1 });

export const InvoiceSchema = new Schema(
  {
    userId: uid,
    projectId: { type: ObjectId, ref: 'ClientProject', required: true },
    number: { type: String, required: true },
    currency: { type: String, enum: CURRENCIES, required: true },
    issueDate: { type: String, required: true },
    dueDate: String,
    from: String,
    billTo: String,
    lines: [{ _id: false, label: String, qty: Number, unitPrice: Number }],
    taxLabel: String,
    taxPct: Number,
    notes: String,
    /** `sent` only when the user says that they sent it. Paid and overdue are worked out. */
    status: { type: String, enum: ['draft', 'sent', 'cancelled'], default: 'draft' },
    sentOn: String,
    payments: [{ date: String, amount: Number, note: String }],
  },
  { ...opts, collection: 'invoices' },
);
InvoiceSchema.index({ userId: 1, number: 1 }, { unique: true });
InvoiceSchema.index({ userId: 1, projectId: 1 });
InvoiceSchema.index({ userId: 1, status: 1, dueDate: 1 });

/** Goals (v3 M6). Progress is worked out on read from criteria, tasks and confirmed skills; it is never stored. */
export const GoalSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    description: String,
    kind: { type: String, enum: Object.keys(GOAL_KIND_LABELS), default: 'role' },
    horizon: { type: String, enum: Object.keys(GOAL_HORIZONS), default: '90d' },
    startDate: { type: Date, required: true },
    targetDate: { type: Date, required: true },
    targetRole: String,
    status: { type: String, enum: Object.keys(GOAL_STATUS_LABELS), default: 'active' },
    criteria: [{ kind: { type: String, enum: ['check', 'number', 'skill'] }, text: String, done: Boolean, start: Number, target: Number, current: Number, unit: String, skill: String, updatedAt: Date }],
    tasks: [{ text: String, dueAt: Date, done: Boolean, doneAt: Date }],
    skills: [String],
    projectIds: [{ type: ObjectId, ref: 'ProfileItem' }],
    reviews: [{ at: Date, note: String, pct: Number, movedFrom: Date, movedTo: Date, status: String }],
    closedAt: Date,
    deletedAt: Date,
  },
  { ...opts, collection: 'goals' },
);
GoalSchema.index({ userId: 1, deletedAt: 1, status: 1, targetDate: 1 });

/** Courses, books and practice (v3 M6). Titles and links are the user's own; CareerOS adds none. */
export const LearningItemSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: Object.keys(LEARNING_TYPE_LABELS), default: 'course' },
    title: { type: String, required: true },
    provider: String,
    url: String,
    status: { type: String, enum: Object.keys(LEARNING_STATUS_LABELS), default: 'planned' },
    skills: [String],
    goalId: { type: ObjectId, ref: 'Goal' },
    projectId: { type: ObjectId, ref: 'ProfileItem' },
    total: Number,
    done: Number,
    unit: String,
    weeklyMinutes: Number,
    /** Study days, 1 (Monday) to 7. When set, they decide weeklyMinutes. */
    days: { type: [new Schema({ weekday: Number, minutes: Number }, { _id: false })], default: undefined },
    /** The user's guess for the whole thing. */
    estimateMinutes: Number,
    /** Place in the plan of its goal. */
    order: Number,
    /** The target role whose skill gaps this step came from. */
    gapRole: String,
    targetDate: Date,
    startedAt: Date,
    completedAt: Date,
    notes: String,
    evidenceRefs: [{ _id: false, kind: { type: String, enum: EVIDENCE_KINDS }, id: String, url: String, label: String }],
    sessions: [{ _id: false, at: Date, minutes: Number, done: Number, note: String }],
    revise: Boolean,
    revision: { step: Number, dueAt: Date, lastAt: Date, remembered: Boolean },
    deletedAt: Date,
  },
  { ...opts, collection: 'learning_items' },
);
LearningItemSchema.index({ userId: 1, deletedAt: 1, status: 1 });
LearningItemSchema.index({ userId: 1, 'revision.dueAt': 1 });

/**
 * Work journal (v3 M7). Private: not indexed unless the user turns the source on, and `sensitive` entries never leave this
 * collection. Dates are calendar days (YYYY-MM-DD). Deleting is final.
 */
export const JournalEntrySchema = new Schema(
  {
    userId: uid,
    kind: { type: String, enum: Object.keys(JOURNAL_KIND_LABELS), default: 'accomplishment' },
    date: { type: String, required: true },
    text: { type: String, required: true },
    result: String,
    skills: [String],
    people: [String],
    projectId: { type: ObjectId, ref: 'ProfileItem' },
    goalId: { type: ObjectId, ref: 'Goal' },
    evidenceRefs: [{ _id: false, kind: { type: String, enum: EVIDENCE_KINDS }, id: String, url: String, label: String }],
    sensitive: { type: Boolean, default: false },
    /** The Evidence Vault record made from this entry. */
    achievementId: { type: ObjectId, ref: 'Achievement' },
  },
  { ...opts, collection: 'journal_entries' },
);
JournalEntrySchema.index({ userId: 1, date: -1, _id: -1 });

/** What stands in the day form and is not saved as an entry yet. One per user, replaced as the user types. */
export const JournalDraftSchema = new Schema(
  { userId: { ...uid, unique: true }, date: String, did: String, result: String, decisions: String, learned: String, blockers: String, projectId: { type: ObjectId, ref: 'ProfileItem' }, goalId: { type: ObjectId, ref: 'Goal' }, sensitive: Boolean },
  { ...opts, collection: 'journal_drafts' },
);

export const MeetingSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    date: { type: String, required: true },
    participants: [String],
    notes: String,
    decisions: [String],
    /** `owner` is empty for the user's own actions. */
    actions: [{ text: String, owner: String, dueAt: String, done: { type: Boolean, default: false }, doneAt: Date }],
    followUpAt: String,
    projectId: { type: ObjectId, ref: 'ProfileItem' },
    goalId: { type: ObjectId, ref: 'Goal' },
    sensitive: { type: Boolean, default: false },
  },
  { ...opts, collection: 'meeting_notes' },
);
MeetingSchema.index({ userId: 1, date: -1 });

/** A review draft with a copy of the records it was made from. */
export const ReviewDraftSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: Object.keys(REVIEW_TYPES), required: true },
    from: String,
    to: String,
    title: { type: String, required: true },
    text: { type: String, default: '' },
    sources: [{ n: Number, kind: { type: String }, id: String, date: String, text: String, _id: false }],
    missing: [String],
    generatedBy: String,
    notice: String,
    /** Earlier texts, oldest first. */
    versions: [{ _id: false, at: Date, text: String }],
  },
  { ...opts, collection: 'review_drafts' },
);
ReviewDraftSchema.index({ userId: 1, updatedAt: -1 });

/** What the user's employer expects at the next level, with the records the user chose for each. One per user. */
export const PromotionCaseSchema = new Schema(
  { userId: { ...uid, unique: true }, target: String, expectations: [{ text: String, refs: [{ kind: { type: String }, id: String, _id: false }] }] },
  { ...opts, collection: 'promotion_cases' },
);

// ------------------------------------------------------------------------------------------
// AI Job Researcher
// ------------------------------------------------------------------------------------------

const RUN_STATES = ['running', 'completed', 'partial', 'failed', 'cancelled', 'interrupted'];

/** One research, from your sentence to the report. */
export const ResearchRunSchema = new Schema(
  {
    userId: uid,
    savedSearchId: ObjectId,
    trigger: { type: String, enum: ['manual', 'automation'], default: 'manual' },
    automationRunId: ObjectId,
    sentence: String,
    /** What you chose by hand: sources and changes to the rules. */
    input: Mixed,
    /** The rules made from the sentence and your profile (ResearchPlan). */
    plan: Mixed,
    /** The same question has the same value here. Runs with it know what they showed before. */
    search: String,
    mode: { type: String, enum: ['all', 'new', 'day', 'week', 'dates'], default: 'all' },
    from: Date,
    to: Date,
    minScore: Number,
    status: { type: String, enum: RUN_STATES, default: 'running' },
    /** The steps with their times, as they really happened. */
    steps: [new Schema({ key: String, state: { type: String, enum: ['open', 'running', 'done', 'skipped', 'failed', 'waiting'] }, startedAt: Date, finishedAt: Date, note: String }, { _id: false })],
    sources: [new Schema({ key: String, label: String, state: { type: String, enum: ['open', 'running', 'done', 'failed', 'skipped', 'link'] }, found: Number, created: Number, updated: Number, duplicates: Number, unchanged: Number, older: Number, filtered: Number, error: String, note: String, ms: Number, startedAt: Date, finishedAt: Date, reachedBack: Date }, { _id: false })],
    /** Every opening of this run in the order of the page: found by which source, new to this search or not, fits the sentence or not. */
    /** More fitted than one research keeps. The report says so. */
    full: Boolean,
    results: [new Schema({ jobId: { type: ObjectId, required: true }, source: String, isNew: Boolean, updated: Boolean, fit: Number, score: Number, order: Number, group: { type: String, enum: ['fits', 'check', 'other'] }, why: [String], byAi: { type: [String], default: undefined }, words: String }, { _id: false, suppressReservedKeysWarning: true })],
    counts: Mixed,
    /** Requests, tokens and models. `waiting`: work that waits for quota, with the time it goes on. */
    ai: { requests: { type: Number, default: 0 }, inputTokens: { type: Number, default: 0 }, outputTokens: { type: Number, default: 0 }, saved: { type: Number, default: 0 }, models: { type: [String], default: [] }, waiting: Mixed, note: String },
    report: Mixed,
    error: String,
    startedAt: Date,
    aliveAt: Date,
    cancelAt: Date,
    finishedAt: Date,
    seq: { type: Number, default: 0 },
  },
  { ...opts, collection: 'research_runs' },
);
ResearchRunSchema.index({ userId: 1, startedAt: -1 });
ResearchRunSchema.index({ status: 1, aliveAt: 1 });
ResearchRunSchema.index({ userId: 1, search: 1, startedAt: -1 });

/** What happened during a research, one line each. Removed after 90 days; the run itself stays. */
export const ResearchEventSchema = new Schema(
  { userId: uid, runId: { type: ObjectId, required: true }, seq: { type: Number, required: true }, at: { type: Date, required: true }, kind: { type: String, required: true }, text: String, data: Mixed },
  { ...opts, collection: 'research_events' },
);
ResearchEventSchema.index({ runId: 1, seq: 1 }, { unique: true });
ResearchEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 86400 });

/** For each saved search and source: the last good scan and what it showed. */
export const ResearchSyncSchema = new Schema(
  { userId: uid, search: { type: String, required: true }, source: { type: String, required: true }, lastPostedAt: Date, seen: { type: [String], default: [] }, lastFullScanAt: Date, lastIncrementalAt: Date },
  { ...opts, collection: 'research_sync' },
);
ResearchSyncSchema.index({ userId: 1, search: 1, source: 1 }, { unique: true });

/** The words of a source as they came, apart from the cleaned opening. Removed after 180 days. */
export const RawItemSchema = new Schema(
  { userId: uid, source: { type: String, required: true }, key: { type: String, required: true }, url: String, title: String, text: String, textHash: { type: String, required: true }, postedAt: Date, foundAt: { type: Date, required: true }, runId: ObjectId, jobId: ObjectId },
  { ...opts, collection: 'raw_items' },
);
RawItemSchema.index({ userId: 1, source: 1, key: 1, textHash: 1 }, { unique: true });
RawItemSchema.index({ userId: 1, jobId: 1 });
RawItemSchema.index({ foundAt: 1 }, { expireAfterSeconds: 180 * 86400 });

/** The public model list of OpenRouter as it was last read. It holds nothing about any person. */
export const LlmModelSchema = new Schema(
  {
    id: { type: String, required: true },
    name: String,
    free: Boolean,
    prices: { input: Number, output: Number, request: Number, image: Number },
    context: Number,
    maxOutput: Number,
    kind: { type: String, enum: ['chat', 'decision'] },
    input: [String],
    params: [String],
    reasoning: Mixed,
    /** Is there a service for it that keeps nothing? */
    keepsNothing: Boolean,
    endsAt: Date,
    alias: Boolean,
    listedAt: Date,
    goneAt: Date,
  },
  { ...opts, id: false, collection: 'llm_models' },
);
LlmModelSchema.index({ id: 1 }, { unique: true });

/** Answers of a model by what was asked, so the same text is never sent twice. */
export const LlmCacheSchema = new Schema(
  { userId: uid, key: { type: String, required: true }, task: String, model: String, value: Mixed, expiresAt: { type: Date, required: true } },
  { ...opts, collection: 'llm_cache' },
);
LlmCacheSchema.index({ userId: 1, key: 1 }, { unique: true });
LlmCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const MODELS = [
  { name: 'User', schema: UserSchema },
  { name: 'Session', schema: SessionSchema },
  { name: 'CareerProfile', schema: CareerProfileSchema },
  { name: 'ProfileItem', schema: ProfileItemSchema },
  { name: 'Resume', schema: ResumeSchema },
  { name: 'ResumeVersion', schema: ResumeVersionSchema },
  { name: 'ResumeExport', schema: ResumeExportSchema },
  { name: 'ResumeCheck', schema: ResumeCheckSchema },
  { name: 'ResumeSuggestion', schema: ResumeSuggestionSchema },
  { name: 'CareerDocument', schema: CareerDocumentSchema },
  { name: 'GithubRepo', schema: GithubRepoSchema },
  { name: 'JobSource', schema: JobSourceSchema },
  { name: 'JobSearch', schema: JobSearchSchema },
  { name: 'Job', schema: JobSchema },
  { name: 'JobMatch', schema: JobMatchSchema },
  { name: 'SourceRecord', schema: SourceRecordSchema },
  { name: 'OpportunityMerge', schema: OpportunityMergeSchema },
  { name: 'Application', schema: ApplicationSchema },
  { name: 'Company', schema: CompanySchema },
  { name: 'Achievement', schema: AchievementSchema },
  { name: 'ApplicationVersion', schema: ApplicationVersionSchema },
  { name: 'ApplicationDocument', schema: ApplicationDocumentSchema },
  { name: 'Recruiter', schema: RecruiterSchema },
  { name: 'ContactMerge', schema: ContactMergeSchema },
  { name: 'Outreach', schema: OutreachSchema },
  { name: 'MessageTemplate', schema: MessageTemplateSchema },
  { name: 'ScheduledMessage', schema: ScheduledMessageSchema },
  { name: 'InboxMark', schema: InboxMarkSchema },
  { name: 'EmailAccount', schema: EmailAccountSchema },
  { name: 'EmailMessage', schema: EmailMessageSchema },
  { name: 'Interview', schema: InterviewSchema },
  { name: 'InterviewPrep', schema: InterviewPrepSchema },
  { name: 'Conversation', schema: ConversationSchema },
  { name: 'AiUsage', schema: AiUsageSchema },
  { name: 'AgentRun', schema: AgentRunSchema },
  { name: 'KnowledgeChunk', schema: KnowledgeChunkSchema },
  { name: 'AutomationRule', schema: AutomationRuleSchema },
  { name: 'AutomationRun', schema: AutomationRunSchema },
  { name: 'Notification', schema: NotificationSchema },
  { name: 'Report', schema: ReportSchema },
  { name: 'AuditLog', schema: AuditLogSchema },
  { name: 'Settings', schema: SettingsSchema },
  { name: 'SourceCursor', schema: SourceCursorSchema },
  { name: 'McpServer', schema: McpServerSchema },
  { name: 'McpTool', schema: McpToolSchema },
  { name: 'McpExecutionLog', schema: McpExecutionLogSchema },
  { name: 'ConnectedAccount', schema: ConnectedAccountSchema },
  { name: 'ApplySession', schema: ApplySessionSchema },
  { name: 'ApiToken', schema: ApiTokenSchema },
  { name: 'IntegrationPermission', schema: IntegrationPermissionSchema },
  { name: 'PortfolioItem', schema: PortfolioItemSchema },
  { name: 'FreelanceProposal', schema: FreelanceProposalSchema },
  { name: 'Goal', schema: GoalSchema },
  { name: 'SavedSearch', schema: SavedSearchSchema },
  { name: 'LearningItem', schema: LearningItemSchema },
  { name: 'JournalEntry', schema: JournalEntrySchema },
  { name: 'JournalDraft', schema: JournalDraftSchema },
  { name: 'Meeting', schema: MeetingSchema },
  { name: 'ReviewDraft', schema: ReviewDraftSchema },
  { name: 'PromotionCase', schema: PromotionCaseSchema },
  { name: 'PresenceText', schema: PresenceTextSchema },
  { name: 'ClientProject', schema: ClientProjectSchema },
  { name: 'Invoice', schema: InvoiceSchema },
  { name: 'ResearchRun', schema: ResearchRunSchema },
  { name: 'ResearchEvent', schema: ResearchEventSchema },
  { name: 'ResearchSync', schema: ResearchSyncSchema },
  { name: 'RawItem', schema: RawItemSchema },
  { name: 'LlmModel', schema: LlmModelSchema },
  { name: 'LlmCache', schema: LlmCacheSchema },
] as const;

export type ModelName = (typeof MODELS)[number]['name'];
export { Types };
