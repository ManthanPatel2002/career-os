import { Schema, Types } from 'mongoose';
import {
  APPLICATION_STATUSES,
  EMPLOYMENT_TYPES,
  INTERVIEW_TYPES,
  JOB_STATUSES,
  NOTIFICATION_TYPES,
  OPPORTUNITY_KINDS,
  OUTREACH_CHANNELS,
  OUTREACH_STATUSES,
  PROFILE_ITEM_TYPES,
  RECRUITER_STATUSES,
  VERIFICATION_STATES,
  WORK_MODES,
} from '@careeros/shared';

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
  },
  { ...opts, collection: 'sessions' },
);
SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CareerProfileSchema = new Schema(
  {
    userId: uid,
    fullName: String,
    headline: String,
    summary: String,
    email: String,
    phone: String,
    location: String,
    links: { github: String, linkedin: String, portfolio: String, website: String },
    softSkills: [String],
    totalYearsExperience: Number,
    preferences: {
      locationTiers: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
      jobTitles: [String],
      employmentTypes: { type: [String], default: ['full_time', 'contract', 'freelance'] },
      workModes: { type: [String], default: ['onsite', 'hybrid', 'remote'] },
      expectedSalaryMin: Number,
      expectedSalaryMax: Number,
      currentSalary: Number,
      salaryCurrency: { type: String, default: 'INR' },
      noticePeriodDays: Number,
      openToRelocation: { type: Boolean, default: false },
      minMatchScore: { type: Number, default: 60 },
    },
    /** field name -> verification state for the scalar fields above */
    fieldVerification: { type: Mixed, default: {} },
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
    source: { type: String, enum: ['resume', 'github', 'manual', 'seed', 'ai'], default: 'manual' },
    sourceRef: String,
    order: { type: Number, default: 0 },
    deletedAt: Date,
  },
  { ...opts, collection: 'profile_items' },
);
ProfileItemSchema.index({ userId: 1, type: 1, order: 1 });
ProfileItemSchema.index({ userId: 1, type: 1, title: 1 });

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
    parseMethod: { type: String, enum: ['heuristic', 'llm', 'llm+heuristic', null] },
    status: { type: String, enum: ['uploaded', 'parsed', 'reviewed', 'failed', 'draft', 'approved'], default: 'uploaded' },
    parentId: { type: ObjectId, ref: 'Resume' },
    version: { type: Number, default: 1 },
    jobId: { type: ObjectId, ref: 'Job' },
    content: Mixed,
    groundingIssues: [Mixed],
    generatedBy: String,
    isDefault: { type: Boolean, default: false },
    history: [{ at: Date, note: String, content: Mixed }],
    deletedAt: Date,
  },
  { ...opts, collection: 'resumes' },
);
ResumeSchema.index({ userId: 1, kind: 1, createdAt: -1 });
ResumeSchema.index({ userId: 1, sha256: 1 });

export const CareerDocumentSchema = new Schema(
  {
    userId: uid,
    title: { type: String, required: true },
    category: { type: String, enum: ['certificate', 'portfolio', 'reference', 'interview_material', 'other'], default: 'other' },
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
  },
  { ...opts, collection: 'job_sources' },
);
JobSourceSchema.index({ userId: 1, key: 1 }, { unique: true });

export const JobSearchSchema = new Schema(
  {
    userId: uid,
    trigger: { type: String, enum: ['manual', 'automation'], default: 'manual' },
    params: Mixed,
    status: { type: String, enum: ['running', 'completed', 'partial', 'failed'], default: 'running' },
    startedAt: Date,
    finishedAt: Date,
    perSource: [{ source: String, fetched: Number, created: Number, updated: Number, duplicates: Number, skipped: Number, error: String, durationMs: Number }],
    totals: { fetched: Number, created: Number, updated: Number, duplicates: Number },
    automationRunId: ObjectId,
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
    notifiedAt: Date,
    notifiedScore: Number,
    importedManually: { type: Boolean, default: false },
  },
  { ...opts, collection: 'jobs' },
);
JobSchema.index({ userId: 1, source: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });
JobSchema.index({ userId: 1, canonicalUrl: 1 }, { unique: true, partialFilterExpression: { canonicalUrl: { $type: 'string' } } });
JobSchema.index({ userId: 1, fingerprint: 1 });
JobSchema.index({ userId: 1, locationTier: 1, postedAt: -1 });
JobSchema.index({ userId: 1, kind: 1, status: 1, firstSeenAt: -1 });
JobSchema.index({ title: 'text', company: 'text', description: 'text', tags: 'text' }, { weights: { title: 10, company: 5, tags: 3, description: 1 }, name: 'job_text' });

export const JobMatchSchema = new Schema(
  {
    userId: uid,
    jobId: { type: ObjectId, ref: 'Job', required: true },
    score: { type: Number, required: true },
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
    coverLetterId: { type: ObjectId, ref: 'ApplicationDocument' },
    recruiterIds: [{ type: ObjectId, ref: 'Recruiter' }],
    notes: String,
    salary: String,
    location: String,
    mode: { type: String, enum: ['assisted', 'api', 'external'], default: 'assisted' },
    submittedConfirmedByUser: { type: Boolean, default: false },
    activity: [ActivitySchema],
    order: { type: Number, default: 0 },
    deletedAt: Date,
  },
  { ...opts, collection: 'applications' },
);
ApplicationSchema.index({ userId: 1, status: 1, order: 1 });
ApplicationSchema.index({ userId: 1, followUpAt: 1 });
ApplicationSchema.index({ userId: 1, companyNorm: 1, titleNorm: 1 });
ApplicationSchema.index({ userId: 1, jobId: 1 });

export const ApplicationDocumentSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: ['cover_letter', 'application_answers', 'intro', 'other'], required: true },
    jobId: { type: ObjectId, ref: 'Job' },
    applicationId: { type: ObjectId, ref: 'Application' },
    title: String,
    content: Mixed,
    version: { type: Number, default: 1 },
    previousVersions: [{ content: Mixed, at: Date }],
    groundingIssues: [Mixed],
    generatedBy: String,
    status: { type: String, enum: ['draft', 'approved'], default: 'draft' },
    deletedAt: Date,
  },
  { ...opts, collection: 'application_documents' },
);
ApplicationDocumentSchema.index({ userId: 1, jobId: 1, type: 1 });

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
    email: String,
    phone: String,
    publicInfo: String,
    sourceUrl: String,
    status: { type: String, enum: RECRUITER_STATUSES, default: 'new' },
    lastContactedAt: Date,
    nextFollowUpAt: Date,
    notes: String,
    jobIds: [{ type: ObjectId, ref: 'Job' }],
    communications: [{ channel: String, direction: String, summary: String, occurredAt: Date }],
    deletedAt: Date,
  },
  { ...opts, collection: 'recruiters' },
);
RecruiterSchema.index({ userId: 1, nameNorm: 1, companyNorm: 1 });
RecruiterSchema.index({ userId: 1, email: 1 });
RecruiterSchema.index({ userId: 1, linkedinNorm: 1 });
RecruiterSchema.index({ userId: 1, nextFollowUpAt: 1 });

export const OutreachSchema = new Schema(
  {
    userId: uid,
    channel: { type: String, enum: OUTREACH_CHANNELS, required: true },
    purpose: String,
    recruiterId: { type: ObjectId, ref: 'Recruiter' },
    jobId: { type: ObjectId, ref: 'Job' },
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
  },
  { ...opts, collection: 'outreach_messages' },
);
OutreachSchema.index({ userId: 1, recruiterId: 1, createdAt: -1 });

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
    status: { type: String, enum: ['pending_approval', 'sending', 'sent', 'failed', 'draft_saved', 'received'], default: 'pending_approval' },
    approvalTokenHash: { type: String, select: false },
    payloadHash: String,
    approvalExpiresAt: Date,
    gmailId: String,
    threadId: String,
    applicationId: { type: ObjectId, ref: 'Application' },
    recruiterId: { type: ObjectId, ref: 'Recruiter' },
    outreachId: { type: ObjectId, ref: 'Outreach' },
    sentAt: Date,
    error: String,
  },
  { ...opts, collection: 'email_messages' },
);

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
    questions: [{ topic: String, category: String, question: String, keyPoints: [String], difficulty: String, source: String }],
    answers: [{ questionIndex: Number, answer: String, score: Number, strengths: [String], improvements: [String], improvedAnswer: String, feedbackBy: String, answeredAt: Date }],
    notes: String,
  },
  { ...opts, collection: 'interview_preps' },
);

export const ConversationSchema = new Schema(
  {
    userId: uid,
    title: String,
    messages: [{ role: String, content: String, sources: [Mixed], agents: [String], providerId: String, at: Date }],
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
  },
  { ...opts, collection: 'ai_usage' },
);
AiUsageSchema.index({ userId: 1, createdAt: -1 });

export const KnowledgeChunkSchema = new Schema(
  {
    userId: uid,
    sourceType: { type: String, enum: ['profile', 'profile_item', 'resume', 'github', 'document', 'application_document', 'interview'], required: true },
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
    timezone: { type: String, default: 'Asia/Kolkata' },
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
  },
  { ...opts, collection: 'notifications' },
);
NotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
NotificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

export const ReportSchema = new Schema(
  {
    userId: uid,
    type: { type: String, enum: ['daily', 'weekly'], required: true },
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
    userId: uid,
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
    },
    matchWeights: Mixed,
    notifications: { type: Mixed, default: { inApp: true, browser: false, highMatchThreshold: 75, types: {} } },
    githubTokenEnc: { type: String, select: false },
    githubUsername: String,
  },
  { ...opts, collection: 'settings' },
);
SettingsSchema.index({ userId: 1 }, { unique: true });

export const MODELS = [
  { name: 'User', schema: UserSchema },
  { name: 'Session', schema: SessionSchema },
  { name: 'CareerProfile', schema: CareerProfileSchema },
  { name: 'ProfileItem', schema: ProfileItemSchema },
  { name: 'Resume', schema: ResumeSchema },
  { name: 'CareerDocument', schema: CareerDocumentSchema },
  { name: 'GithubRepo', schema: GithubRepoSchema },
  { name: 'JobSource', schema: JobSourceSchema },
  { name: 'JobSearch', schema: JobSearchSchema },
  { name: 'Job', schema: JobSchema },
  { name: 'JobMatch', schema: JobMatchSchema },
  { name: 'Application', schema: ApplicationSchema },
  { name: 'ApplicationDocument', schema: ApplicationDocumentSchema },
  { name: 'Recruiter', schema: RecruiterSchema },
  { name: 'Outreach', schema: OutreachSchema },
  { name: 'EmailAccount', schema: EmailAccountSchema },
  { name: 'EmailMessage', schema: EmailMessageSchema },
  { name: 'Interview', schema: InterviewSchema },
  { name: 'InterviewPrep', schema: InterviewPrepSchema },
  { name: 'Conversation', schema: ConversationSchema },
  { name: 'AiUsage', schema: AiUsageSchema },
  { name: 'KnowledgeChunk', schema: KnowledgeChunkSchema },
  { name: 'AutomationRule', schema: AutomationRuleSchema },
  { name: 'AutomationRun', schema: AutomationRunSchema },
  { name: 'Notification', schema: NotificationSchema },
  { name: 'Report', schema: ReportSchema },
  { name: 'AuditLog', schema: AuditLogSchema },
  { name: 'Settings', schema: SettingsSchema },
] as const;

export type ModelName = (typeof MODELS)[number]['name'];
export { Types };
