# Database schema

MongoDB 7, accessed through Mongoose 8. Every user-owned document has `userId` (ObjectId) and every query is scoped by it; `createdAt`/`updatedAt` are added by Mongoose timestamps. Fields with `select: false` (password hashes, encrypted secrets, file paths, raw text, embeddings) are never returned unless explicitly requested by server code.

Conventions:

- **Verification state** on profile data: `verified` (you confirmed it), `extracted` (parsed by a heuristic or LLM, unconfirmed), `user` (typed by you), `missing`.
- **Soft delete** with `deletedAt` on applications, recruiters and documents.
- **Encrypted** fields end in `Enc` (AES-256-GCM, key derived from `CAREEROS_MASTER_KEY`).
- **Location tiers**: 1–3 the user's priority areas, 4 remote in the home country, 5 elsewhere in the home country, 6 international remote, 7 freelance/contract, 8 international onsite, 0 unknown. Areas and home country are in `career_profiles.preferences.locations`; unset means the defaults (India; Ahmedabad, Gandhinagar, Gujarat).
- **`application_versions`** (v3): what was sent, frozen when a submission is confirmed: job text, resume, cover letter, answers, match score, confirmation, the quality checklist (`quality`, outside the hash) and a SHA-256 `contentHash`. Append-only (updates throw); unique on `applicationId + version`. A document you did not link is marked `latest_approved_for_job`.
- **`applications`** (v3) adds `confirmation {by, method, reference, confirmedAt}` and `outcome {result, stage, reason, at}`, and the status `researching`. All additive: no migration is needed.
- **`achievements`** (v3): STAR text, `date`, `skills`, `evidenceRefs [{kind, id, url, label}]`, `metrics [{claim, evidenceIndex, basis}]`, `visibility` (`private` by default), `status` (`draft` or `ready`), `deletedAt`. Index `{userId, status, updatedAt}`.
- **`profile_items`** (v3) adds `verifiedAt`, `proficiency` (1–5), `expiresAt` and `credentialId`; **`career_documents`** adds `version`, `previousVersions` (their file paths are never returned) and `tags`. All additive: no migration is needed.

- **`agent_runs`** (v3-M4): one entry per chat or draft: agents, tools, model, prompt version, result. No question or answer text. Deleted after 180 days. Also new: `findings`, `dismissedFindings`, `researchRun` and `brief` on **`companies`**; `prompt` on **`ai_usage`**; `warnings` on conversation messages; `knowledge` on **`settings`**; source types `application`, `company` and `contact` in **`knowledge_chunks`**. On start, saved posts with broken characters are repaired.
- **`companies`** (v3), and `category`, `tags`, `goal` on **`recruiters`**; `qualityChecks` on **`applications`**. On start, contacts without a category become `recruiter`, and match weights still equal to the old defaults move to the new ones; customised weights stay. Nothing is deleted.
- **`jobs`** (v3) adds `wordingWarnings` (kinds of request worth checking) and `requirements.version`. Older jobs are read again when they are next scored; requirements refined by AI are kept. Skill gaps, listing quality and rates are worked out on read and not stored.

This file lists each collection's top-level fields and indexes, generated from `apps/api/src/database/schemas.ts` (the source of truth).

## `users` (User)

Fields: `email` { type: String, required: true, lowercase: true, trim: true }; `name` { type: String, required: true }; `passwordHash` { type: String, required: true, select: false }; `role` { type: String, enum: ['owner', 'user'], default: 'owner' }; `lastLoginAt` Date; `failedLogins` { type: Number, default: 0 }; `lockedUntil` Date; `deletedAt` Date

Indexes: `{ email: 1 }, { unique: true }`

## `sessions` (Session)

Fields: `userId` uid; `tokenHash` { type: String, required: true }; `csrfToken` { type: String, required: true }; `expiresAt` { type: Date, required: true }; `userAgent` String; `ip` String; `lastSeenAt` Date

Indexes: `{ tokenHash: 1 }, { unique: true }`; `{ expiresAt: 1 }, { expireAfterSeconds: 0 }`

## `career_profiles` (CareerProfile)

Fields: `userId` uid; `fullName` String; `headline` String; `summary` String; `email` String; `phone` String; `location` String; `links` { github: String, linkedin: String, portfolio: String, website: String; `softSkills` [String]; `totalYearsExperience` Number; `preferences` {; `fieldVerification` { type: Mixed, default: {} }; `profileVersion` { type: Number, default: 1 }

Indexes: `{ userId: 1 }, { unique: true }`

## `profile_items` (ProfileItem)

Fields: `userId` uid; `type` { type: String, enum: PROFILE_ITEM_TYPES, required: true }; `title` { type: String, required: true }; `organization` String; `location` String; `startDate` String; `endDate` String; `current` Boolean; `description` String; `bullets` [String]; `skills` [String]; `url` String; `level` String; `category` String; `verification` { type: String, enum: VERIFICATION_STATES, default: 'user' }; `evidence` [String]; `source` { type: String, enum: ['resume', 'github', 'manual', 'seed', 'ai'], de; `sourceRef` String; `order` { type: Number, default: 0 }; `deletedAt` Date

Indexes: `{ userId: 1, type: 1, order: 1 }`; `{ userId: 1, type: 1, title: 1 }`

## `resumes` (Resume)

Fields: `userId` uid; `kind` { type: String, enum: ['upload', 'version'], required: true }; `name` { type: String, required: true }; `fileName` String; `mime` String; `size` Number; `storagePath` { type: String, select: false }; `sha256` String; `extractedText` { type: String, select: false }; `parsed` Mixed; `parseMethod` { type: String, enum: ['heuristic', 'llm', 'llm+heuristic', null] }; `status` { type: String, enum: ['uploaded', 'parsed', 'reviewed', 'failed', 'dr; `parentId` { type: ObjectId, ref: 'Resume' }; `version` { type: Number, default: 1 }; `jobId` { type: ObjectId, ref: 'Job' }; `content` Mixed; `groundingIssues` [Mixed]; `generatedBy` String; `isDefault` { type: Boolean, default: false }; `history` [{ at: Date, note: String, content: Mixed }]; `deletedAt` Date

Indexes: `{ userId: 1, kind: 1, createdAt: -1 }`; `{ userId: 1, sha256: 1 }`

## `career_documents` (CareerDocument)

Fields: `userId` uid; `title` { type: String, required: true }; `category` { type: String, enum: ['certificate', 'portfolio', 'reference', 'inter; `fileName` String; `mime` String; `size` Number; `storagePath` { type: String, select: false }; `sha256` String; `text` { type: String, select: false }; `indexInKnowledgeBase` { type: Boolean, default: true }; `deletedAt` Date

## `github_repositories` (GithubRepo)

Fields: `userId` uid; `repoId` { type: Number, required: true }; `fullName` String; `name` String; `description` String; `htmlUrl` String; `homepage` String; `private` Boolean; `fork` Boolean; `archived` Boolean; `languages` Mixed; `topics` [String]; `stars` Number; `pushedAt` Date; `readmeExcerpt` String; `manifestDeps` [String]; `detectedSkills` [String]; `summary` String; `included` { type: Boolean, default: false }; `projectItemId` { type: ObjectId, ref: 'ProfileItem' }; `lastSyncedAt` Date

Indexes: `{ userId: 1, repoId: 1 }, { unique: true }`

## `job_sources` (JobSource)

Fields: `userId` uid; `key` { type: String, required: true }; `enabled` { type: Boolean, default: false }; `credentialsEnc` { type: String, select: false }; `options` { type: Mixed, default: {} }; `lastRunAt` Date; `lastStatus` { type: String, enum: ['ok', 'error', 'blocked', 'never'], default: 'n; `lastError` String; `lastCount` Number; `health` { ok: Boolean, detail: String, checkedAt: Date }

Indexes: `{ userId: 1, key: 1 }, { unique: true }`

## `job_searches` (JobSearch)

Fields: `userId` uid; `trigger` { type: String, enum: ['manual', 'automation'], default: 'manual' }; `params` Mixed; `status` { type: String, enum: ['running', 'completed', 'partial', 'failed'], d; `startedAt` Date; `finishedAt` Date; `perSource` [{ source: String, fetched: Number, created: Number, updated: Number, ; `totals` { fetched: Number, created: Number, updated: Number, duplicates: Numbe; `automationRunId` ObjectId

Indexes: `{ userId: 1, startedAt: -1 }`

## `jobs` (Job)

Fields: `userId` uid; `kind` { type: String, enum: OPPORTUNITY_KINDS, default: 'job' }; `source` { type: String, required: true }; `sourceLabel` String; `externalId` String; `sources` [{ source: String, externalId: String, url: String, firstSeenAt: Date,; `url` String; `applyUrl` String; `canonicalUrl` String; `title` { type: String, required: true }; `company` String; `companyNorm` String; `location` String; `locationTier` { type: Number, default: 0 }; `city` String; `country` String; `workMode` { type: String, enum: WORK_MODES, default: 'unknown' }; `indiaEligible` Boolean; `description` String; `descriptionHash` String; `employmentType` { type: String, enum: EMPLOYMENT_TYPES, default: 'unknown' }; `experienceText` String; `salaryText` String; `salary` { min: Number, max: Number, currency: String, period: String }; `tags` [String]; `postedAt` Date; `firstSeenAt` Date; `lastSeenAt` Date; `lastVerifiedAt` Date; `expiresAt` Date; `status` { type: String, enum: JOB_STATUSES, default: 'unverified' }; `fingerprint` String; `requirements` Mixed; `saved` { type: Boolean, default: false }; `hidden` { type: Boolean, default: false }; `authorName` String; `contact` String; `budget` String; `paymentType` String; `duration` String; `deadline` Date; `injectionWarnings` [String]; `wordingWarnings` { type: [String], default: undefined }; `notifiedAt` Date; `notifiedScore` Number; `importedManually` { type: Boolean, default: false }

Indexes: `{ userId: 1, source: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }`; `{ userId: 1, canonicalUrl: 1 }, { unique: true, partialFilterExpression: { canonicalUrl: { $type: 'string' } } }`; `{ userId: 1, fingerprint: 1 }`; `{ userId: 1, locationTier: 1, postedAt: -1 }`; `{ userId: 1, kind: 1, status: 1, firstSeenAt: -1 }`; `{ title: 'text', company: 'text', description: 'text', tags: 'text' }, { weights: { title: 10, company: 5, tags: 3, description: 1 }, name: 'job_text' }`

## `job_matches` (JobMatch)

Fields: `userId` uid; `jobId` { type: ObjectId, ref: 'Job', required: true }; `score` { type: Number, required: true }; `result` Mixed; `profileVersion` Number; `weightsHash` String; `narrative` String; `narrativeProviderId` String; `computedAt` Date

Indexes: `{ userId: 1, jobId: 1 }, { unique: true }`; `{ userId: 1, score: -1 }`; `{ jobId: 1 }`

## `applications` (Application)

Fields: `userId` uid; `jobId` { type: ObjectId, ref: 'Job' }; `title` { type: String, required: true }; `company` { type: String, required: true }; `companyNorm` String; `titleNorm` String; `url` String; `source` String; `status` { type: String, enum: APPLICATION_STATUSES, default: 'discovered' }; `appliedAt` Date; `followUpAt` Date; `resumeVersionId` { type: ObjectId, ref: 'Resume' }; `coverLetterId` { type: ObjectId, ref: 'ApplicationDocument' }; `recruiterIds` [{ type: ObjectId, ref: 'Recruiter' }]; `notes` String; `salary` String; `location` String; `mode` { type: String, enum: ['assisted', 'api', 'external'], default: 'assis; `submittedConfirmedByUser` { type: Boolean, default: false }; `qualityChecks` [{ key, detail, at }]; `activity` [ActivitySchema]; `order` { type: Number, default: 0 }; `deletedAt` Date

Indexes: `{ userId: 1, status: 1, order: 1 }`; `{ userId: 1, followUpAt: 1 }`; `{ userId: 1, companyNorm: 1, titleNorm: 1 }`; `{ userId: 1, jobId: 1 }`

## `application_documents` (ApplicationDocument)

Fields: `userId` uid; `type` { type: String, enum: ['cover_letter', 'application_answers', 'intro',; `jobId` { type: ObjectId, ref: 'Job' }; `applicationId` { type: ObjectId, ref: 'Application' }; `title` String; `content` Mixed; `version` { type: Number, default: 1 }; `previousVersions` [{ content: Mixed, at: Date }]; `groundingIssues` [Mixed]; `generatedBy` String; `status` { type: String, enum: ['draft', 'approved'], default: 'draft' }; `deletedAt` Date

Indexes: `{ userId: 1, jobId: 1, type: 1 }`

## `companies` (Company)

Target companies you chose. Figures are counted from other collections on read.

Fields: `userId` uid; `name` { type: String, required: true }; `companyNorm` { type: String, required: true }; `aliases` [String]; `aliasNorms` [String]; `website`, `careersUrl`, `industry`, `headquarters`, `size`, `notes` String; `locations`, `products`, `tags` [String]; `stage` { type: String, enum: COMPANY_STAGES, default: 'interested' }; `stageHistory` [{ from, to, at }]; `research` [{ topic, text, sourceUrl, recordedAt }]; `researchedAt` Date

Indexes: `{ userId: 1, companyNorm: 1 }, { unique: true }`

## `recruiters` (Recruiter)

All professional contacts. The collection keeps its first name.

Fields: `userId` uid; `name` { type: String, required: true }; `nameNorm` String; `company` String; `companyNorm` String; `role` String; `linkedinUrl` String; `linkedinNorm` String; `email` String; `phone` String; `publicInfo` String; `sourceUrl` String; `status` { type: String, enum: RECRUITER_STATUSES, default: 'new' }; `category` { type: String, enum: CONTACT_CATEGORIES, default: 'recruiter' }; `tags` [String]; `goal` String; `lastContactedAt` Date; `nextFollowUpAt` Date; `notes` String; `jobIds` [{ type: ObjectId, ref: 'Job' }]; `communications` [{ channel: String, direction: String, summary: String, occurredAt: Da; `deletedAt` Date

Indexes: `{ userId: 1, nameNorm: 1, companyNorm: 1 }`; `{ userId: 1, email: 1 }`; `{ userId: 1, linkedinNorm: 1 }`; `{ userId: 1, nextFollowUpAt: 1 }`; `{ userId: 1, companyNorm: 1 }`

## `outreach_messages` (Outreach)

Fields: `userId` uid; `channel` { type: String, enum: OUTREACH_CHANNELS, required: true }; `purpose` String; `recruiterId` { type: ObjectId, ref: 'Recruiter' }; `jobId` { type: ObjectId, ref: 'Job' }; `recipient` String; `recipientName` String; `subject` String; `body` String; `status` { type: String, enum: OUTREACH_STATUSES, default: 'draft' }; `generatedBy` String; `approvedAt` Date; `sentAt` Date; `sentVia` String; `emailMessageId` { type: ObjectId, ref: 'EmailMessage' }

Indexes: `{ userId: 1, recruiterId: 1, createdAt: -1 }`

## `email_accounts` (EmailAccount)

Fields: `userId` uid; `provider` { type: String, enum: ['gmail'], default: 'gmail' }; `email` String; `scopes` [String]; `tokenEnc` { type: String, select: false }; `status` { type: String, enum: ['connected', 'error', 'revoked'], default: 'con; `connectedAt` Date; `lastError` String; `oauthState` { type: String, select: false }

Indexes: `{ userId: 1, provider: 1 }, { unique: true }`

## `email_messages` (EmailMessage)

Fields: `userId` uid; `direction` { type: String, enum: ['outbound', 'inbound'], default: 'outbound' }; `to` String; `from` String; `subject` String; `body` String; `attachmentIds` [String]; `status` { type: String, enum: ['pending_approval', 'sending', 'sent', 'failed'; `approvalTokenHash` { type: String, select: false }; `payloadHash` String; `approvalExpiresAt` Date; `gmailId` String; `threadId` String; `applicationId` { type: ObjectId, ref: 'Application' }; `recruiterId` { type: ObjectId, ref: 'Recruiter' }; `outreachId` { type: ObjectId, ref: 'Outreach' }; `sentAt` Date; `error` String

## `interviews` (Interview)

Fields: `userId` uid; `applicationId` { type: ObjectId, ref: 'Application' }; `jobId` { type: ObjectId, ref: 'Job' }; `company` String; `title` String; `type` { type: String, enum: INTERVIEW_TYPES, default: 'technical' }; `scheduledAt` Date; `durationMinutes` Number; `location` String; `meetingUrl` String; `interviewers` String; `notes` String; `outcome` { type: String, enum: ['pending', 'passed', 'failed', 'cancelled'], de; `reminderSentAt` Date

Indexes: `{ userId: 1, scheduledAt: 1 }`

## `interview_preps` (InterviewPrep)

Fields: `userId` uid; `jobId` { type: ObjectId, ref: 'Job' }; `title` String; `generatedBy` String; `questions` [{ topic: String, category: String, question: String, keyPoints: [Stri; `answers` [{ questionIndex: Number, answer: String, score: Number, strengths: [S; `notes` String

## `ai_conversations` (Conversation)

Fields: `userId` uid; `title` String; `messages` [{ role: String, content: String, sources: [Mixed], agents: [String], 

## `ai_usage` (AiUsage)

Fields: `userId` uid; `task` String; `providerId` String; `model` String; `inputTokens` Number; `outputTokens` Number; `costUsd` Number; `latencyMs` Number; `ok` Boolean; `error` String

Indexes: `{ userId: 1, createdAt: -1 }`

## `agent_runs` (AgentRun)

Audit of agent work.

Fields: `userId`; `trigger` chat, page; `task` String; `agents` [String]; `routedBy` rules, model, page; `status` ok, partial, failed; `steps` [{agent, tool, level, ok, attempts, ms, items, error}]; `models` [{task, prompt, providerId, model, ok, ms, tokens}]; `warnings` [String]; `entityId`; `ms`; `error`.

Indexes: `{userId, createdAt: -1}`; `{createdAt: 1}` with expiry after 180 days.

## `knowledge_chunks` (KnowledgeChunk)

Fields: `userId` uid; `sourceType` { type: String, enum: ['profile', 'profile_item', 'resume', 'github', ; `sourceId` String; `sourceVersion` String; `title` String; `text` String; `embedding` { type: [Number], select: false }; `embeddingModel` String; `metadata` Mixed; `chunkIndex` Number

Indexes: `{ userId: 1, sourceType: 1, sourceId: 1 }`; `{ text: 'text', title: 'text' }, { name: 'kb_text' }`

## `automation_rules` (AutomationRule)

Fields: `userId` uid; `name` String; `enabled` { type: Boolean, default: true }; `cron` String; `timezone` { type: String, default: 'Asia/Kolkata' }; `task` String; `params` Mixed; `lastRunAt` Date; `lastScheduledFor` Date

## `automation_runs` (AutomationRun)

Fields: `userId` uid; `ruleId` { type: ObjectId, ref: 'AutomationRule' }; `task` String; `trigger` { type: String, enum: ['schedule', 'manual', 'catch_up'], default: 'sc; `scheduledFor` Date; `startedAt` Date; `finishedAt` Date; `status` { type: String, enum: ['queued', 'running', 'succeeded', 'failed', 'mi; `attempts` { type: Number, default: 0 }; `error` String; `result` Mixed

Indexes: `{ userId: 1, createdAt: -1 }`; `{ ruleId: 1, scheduledFor: 1 }`

## `notifications` (Notification)

Fields: `userId` uid; `type` { type: String, enum: NOTIFICATION_TYPES, required: true }; `title` String; `body` String; `link` String; `dedupeKey` String; `data` Mixed; `readAt` Date

Indexes: `{ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }`; `{ userId: 1, readAt: 1, createdAt: -1 }`

## `reports` (Report)

Fields: `userId` uid; `type` { type: String, enum: ['daily', 'weekly'], required: true }; `periodStart` Date; `periodEnd` Date; `data` Mixed

Indexes: `{ userId: 1, type: 1, periodStart: -1 }`

## `audit_logs` (AuditLog)

Fields: `userId` { type: ObjectId, ref: 'User', index: true }; `action` { type: String, required: true }; `entity` String; `entityId` String; `ip` String; `userAgent` String; `meta` Mixed

Indexes: `{ userId: 1, createdAt: -1 }`

## `settings` (Settings)

Fields: `userId` uid; `ai` {; `matchWeights` Mixed; `notifications` { type: Mixed, default: { inApp: true, browser: false, highMatchThresh; `githubTokenEnc` { type: String, select: false }; `githubUsername` String

Indexes: `{ userId: 1 }, { unique: true }`

