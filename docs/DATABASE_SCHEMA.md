# Database schema

MongoDB 7, accessed through Mongoose 8. Every user-owned document has `userId` (ObjectId) and every query is scoped by it; `createdAt`/`updatedAt` are added by Mongoose timestamps. Fields with `select: false` (password hashes, encrypted secrets, file paths, raw text, embeddings) are never returned unless explicitly requested by server code.

Added with hiring posts (all fields are additive; the upgrade in `database/upgrades.ts` can run twice): the collections `source_records` and `opportunity_merges`, described at the end, and these fields:

- **`jobs`**: `origin` (listing \| post), `wasKind`, `platform`, `facts` (details with quotes), `trust` and `riskLevel`, `authorUrl`, `authorType`, `contactEmail`, `contactPhone`, `contactLink`, `contactWays`, `timesPosted`, `repostedAt`, `maybeSame`, `apartFrom`, `mergedInto`.
- **`job_matches`**: `score` may be `null`: the post says too little.
- **`recruiters`**: `profileUrl`, `profileNorm`, `platform`; new statuses. **`email_accounts`**: `alerts`, `oauthFor`. **`job_sources`**: `lastOkAt`. **`settings`**: `retention.postDays`. **`api_tokens`**: scope `capture`.

Conventions:

- **Verification state** on profile data: `verified` (you confirmed it), `extracted` (parsed by a heuristic or LLM, unconfirmed), `user` (typed by you), `missing`.
- **Soft delete** with `deletedAt` on applications, recruiters and documents.
- **Encrypted** fields end in `Enc` (AES-256-GCM, key derived from `CAREEROS_MASTER_KEY`).
- **Location tiers**: 1–3 the user's priority areas, 4 remote in the home country, 5 elsewhere in the home country, 6 international remote, 7 freelance/contract, 8 international onsite, 0 unknown. Areas and home country are in `career_profiles.preferences.locations`; unset means the defaults (India; Ahmedabad, Gandhinagar, Gujarat).
- **`application_versions`** (v3): what was sent, frozen when a submission is confirmed: job text, resume, cover letter, answers, match score, confirmation, the quality checklist (`quality`, outside the hash) and a SHA-256 `contentHash`. Append-only (updates throw); unique on `applicationId + version`. A document you did not link is marked `latest_approved_for_job`.
- **`applications`** (v3) adds `confirmation {by, method, reference, confirmedAt}` and `outcome {result, stage, reason, at}`, and the status `researching`. All additive: no migration is needed.
- **`achievements`** (v3): STAR text, `date`, `skills`, `evidenceRefs [{kind, id, url, label}]`, `metrics [{claim, evidenceIndex, basis}]`, `visibility` (`private` by default), `status` (`draft` or `ready`), `deletedAt`. Index `{userId, status, updatedAt}`.
- **`profile_items`** (v3) adds `verifiedAt`, `proficiency` (1–5), `expiresAt` and `credentialId`; **`career_documents`** adds `version`, `previousVersions` (their file paths are never returned) and `tags`. All additive: no migration is needed.

- **`outreach_messages`** (v3-M5) adds `purposeText`, `applicationId`, `interviewId` and `revisions`; **`email_messages`** adds `attachmentNames`; a contact's `communications` point to the email or message they came from. No data is moved.
- **`agent_runs`** (v3-M4): one entry per chat or draft: agents, tools, model, prompt version, result. No question or answer text. Deleted after 180 days. Also new: `findings`, `dismissedFindings`, `researchRun` and `brief` on **`companies`**; `prompt` on **`ai_usage`**; `warnings` on conversation messages; `knowledge` on **`settings`**; source types `application`, `company` and `contact` in **`knowledge_chunks`**. On start, saved posts with broken characters are repaired.
- **`companies`** (v3), and `category`, `tags`, `goal` on **`recruiters`**; `qualityChecks` on **`applications`**. On start, contacts without a category become `recruiter`, and match weights still equal to the old defaults move to the new ones; customised weights stay. Nothing is deleted.
- **Redesign step R5:** **`contact_merges`** is new: a full copy of the joined contact, so that joining two records can be undone. **`recruiters`** adds `apartFrom` and `mergedInto`; **`outreach_messages`** adds `leadId`; **`freelance_proposals`** adds `plan`, `version`, `versions`, `sentVersion` and `nextStep`. A proposal written earlier counts as version 1. No data is moved.
- **`jobs`** (v3) adds `wordingWarnings` (kinds of request worth checking) and `requirements.version`. Older jobs are read again when they are next scored; requirements refined by AI are kept. Skill gaps, listing quality and rates are worked out on read and not stored.

- **`goals`** and **`learning_items`** (v3-M6) are new. **`interviews`** adds `stage`, `questions`, `feedback`, `nextSteps` and `followUpAt`; **`interview_preps`** adds `interviewId`, `mode`, `difficulty`, `finishedAt`, and `rubric`, `note` and `seconds` per answer. Progress and skill states are never stored. No data is moved.
- **`journal_entries`**, **`meeting_notes`**, **`review_drafts`** and **`promotion_cases`** (v3-M7) are new. Dates are calendar days (`YYYY-MM-DD`). Deleting removes the document at once; there is no `deletedAt`. A review draft keeps a copy of the records it was made from.

The part below lists each collection's fields and indexes, generated from `apps/api/src/database/schemas.ts` (the source of truth).

<!-- generated by docs/generate.mjs: do not edit below -->

## `users` (User)

| Field | Type |
| --- | --- |
| `email` | String, required |
| `name` | String, required |
| `passwordHash` | String, required, never returned |
| `role` | String (owner \| user) |
| `lastLoginAt` | Date |
| `failedLogins` | Number |
| `lockedUntil` | Date |
| `deletedAt` | Date |
| `lockAfterMinutes` | Number |
| `dataTask` | Embedded |
| `lastDataTask` | Embedded |

Indexes: `{"email":1}` unique

## `sessions` (Session)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `tokenHash` | String, required |
| `csrfToken` | String, required |
| `expiresAt` | Date, required |
| `userAgent` | String |
| `ip` | String |
| `lastSeenAt` | Date |
| `activeAt` | Date |
| `lockedAt` | Date |

Indexes: `{"userId":1}`; `{"tokenHash":1}` unique; `{"expiresAt":1}` expires after 0 s

## `career_profiles` (CareerProfile)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `fullName` | String |
| `headline` | String |
| `summary` | String |
| `email` | String |
| `phone` | String |
| `location` | String |
| `city` | String |
| `state` | String |
| `country` | String |
| `links.github` | String |
| `links.linkedin` | String |
| `links.portfolio` | String |
| `links.website` | String |
| `links.naukri` | String |
| `otherLinks` | [label, url] |
| `photo` | Embedded |
| `naukriUpdatedAt` | Date |
| `softSkills` | [String] |
| `totalYearsExperience` | Number |
| `preferences.locationTiers` | [Number] |
| `preferences.locations` | Mixed |
| `preferences.careerFields` | [String] |
| `preferences.locationModelVersion` | Number |
| `preferences.includeInternationalOnsite` | Boolean |
| `preferences.countries` | [String] |
| `preferences.radiusKm` | Number |
| `preferences.remoteTimezones` | [String] |
| `preferences.jobTitles` | [String] |
| `preferences.employmentTypes` | [String] |
| `preferences.workModes` | [String] |
| `preferences.expectedSalaryMin` | Number |
| `preferences.expectedSalaryMax` | Number |
| `preferences.currentSalary` | Number |
| `preferences.salaryCurrency` | String |
| `preferences.noticePeriodDays` | Number |
| `preferences.freelanceRate` | Number |
| `preferences.freelanceCurrency` | String |
| `preferences.openToRelocation` | Boolean |
| `preferences.minMatchScore` | Number |
| `preferences.resume` | Mixed |
| `fieldVerification` | Mixed |
| `fieldSource` | Mixed |
| `profileVersion` | Number |

Indexes: `{"userId":1}` unique

## `profile_items` (ProfileItem)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (experience \| skill \| education \| certification \| project \| achievement \| milestone \| extra), required |
| `title` | String, required |
| `organization` | String |
| `location` | String |
| `startDate` | String |
| `endDate` | String |
| `current` | Boolean |
| `description` | String |
| `bullets` | [String] |
| `skills` | [String] |
| `url` | String |
| `level` | String |
| `category` | String |
| `verification` | String (verified \| extracted \| user \| missing) |
| `evidence` | [String] |
| `verifiedAt` | Date |
| `proficiency` | Number |
| `expiresAt` | String |
| `credentialId` | String |
| `inApplications` | Boolean |
| `employmentType` | String (full_time \| part_time \| contract \| freelance \| internship \| temporary \| unknown) |
| `evidenceRefs` | [kind, id, url, label] |
| `source` | String (resume \| github \| manual \| seed \| ai) |
| `sourceRef` | String |
| `details` | Mixed |
| `fields` | Mixed |
| `order` | Number |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"type":1,"order":1}`; `{"userId":1,"type":1,"title":1}`

## `resumes` (Resume)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `kind` | String (upload \| version), required |
| `name` | String, required |
| `fileName` | String |
| `mime` | String |
| `size` | Number |
| `storagePath` | String, never returned |
| `sha256` | String |
| `extractedText` | String, never returned |
| `parsed` | Mixed |
| `parseMethod` | String (heuristic \| llm \| llm+heuristic \| json_resume) |
| `status` | String (uploaded \| parsed \| reviewed \| failed \| draft \| approved) |
| `parentId` | ObjectId → Resume |
| `importedFrom` | ObjectId → Resume |
| `version` | Number |
| `jobId` | ObjectId → Job |
| `content` | Mixed |
| `groundingIssues` | [Mixed] |
| `generatedBy` | String |
| `isDefault` | Boolean |
| `history` | [at, note, content, facts] |
| `facts` | Mixed |
| `tailoring` | Mixed |
| `rev` | Number |
| `step` | Number |
| `archivedAt` | Date |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"kind":1,"createdAt":-1}`; `{"userId":1,"sha256":1}`

## `resume_versions` (ResumeVersion)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `resumeId` | ObjectId → Resume, required |
| `number` | Number, required |
| `parentNumber` | Number |
| `name` | String |
| `reason` | String (approved \| sent \| attached \| upgrade), required |
| `note` | String |
| `content` | Mixed |
| `facts` | Mixed |
| `document` | Mixed, required |
| `look` | Mixed |
| `changes` | [Mixed] |
| `summary` | String |
| `jobId` | ObjectId → Job |
| `target` | Embedded |
| `contentHash` | String, required |
| `at` | Date, required |

Indexes: `{"userId":1}`; `{"resumeId":1,"number":1}` unique; `{"userId":1,"at":-1}`

## `resume_exports` (ResumeExport)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `resumeId` | ObjectId → Resume |
| `documentId` | ObjectId → ApplicationDocument |
| `versionId` | ObjectId → ResumeVersion |
| `number` | Number |
| `format` | String (pdf \| docx \| txt \| png \| jpg \| zip), required |
| `fileName` | String |
| `size` | Number |
| `sha256` | String |
| `state` | String (waiting \| making \| done \| failed \| gone) |
| `hash` | String |
| `error` | String |
| `storageKey` | String, never returned |
| `options` | Mixed |
| `keep` | Boolean |
| `usedFor` | String (download \| application \| email) |
| `downloads` | Number |
| `downloadedAt` | Date |
| `at` | Date, required |

Indexes: `{"userId":1}`; `{"userId":1,"resumeId":1,"at":-1}`; `{"userId":1,"at":-1}`; `{"userId":1,"hash":1}`

## `resume_checks` (ResumeCheck)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `kind` | String (resume \| file), required |
| `resumeId` | ObjectId → Resume |
| `uploadId` | ObjectId → Resume |
| `name` | String |
| `number` | Number |
| `hash` | String, required |
| `jobId` | ObjectId → Job |
| `job` | Mixed |
| `items` | [Mixed] |
| `skills` | [Mixed] |
| `tasks` | [Mixed] |
| `parts` | Mixed |
| `total` | Number |
| `ignored` | [key, reason, at] |
| `before` | Mixed |
| `at` | Date, required |

Indexes: `{"userId":1}`; `{"userId":1,"resumeId":1,"at":-1}`; `{"userId":1,"at":-1}`

## `resume_suggestions` (ResumeSuggestion)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `resumeId` | ObjectId → Resume, required |
| `action` | String, required |
| `target` | Mixed, required |
| `old` | Mixed |
| `now` | Mixed |
| `reason` | String, required |
| `by` | String |
| `state` | String (open \| accepted \| refused \| gone) |
| `edited` | Boolean |
| `taken` | Mixed |
| `at` | Date, required |
| `decidedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"resumeId":1,"state":1,"at":-1}`

## `career_documents` (CareerDocument)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String, required |
| `category` | String (certificate \| education \| portfolio \| reference \| performance_review \| case_study \| proposal \| biography \| interview_material \| other) |
| `tags` | [String] |
| `version` | Number |
| `previousVersions` | [version, fileName, mime, size, sha256, storagePath, at] |
| `fileName` | String |
| `mime` | String |
| `size` | Number |
| `storagePath` | String, never returned |
| `sha256` | String |
| `text` | String, never returned |
| `indexInKnowledgeBase` | Boolean |
| `deletedAt` | Date |

Indexes: `{"userId":1}`

## `github_repositories` (GithubRepo)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `repoId` | Number, required |
| `fullName` | String |
| `name` | String |
| `description` | String |
| `htmlUrl` | String |
| `homepage` | String |
| `private` | Boolean |
| `fork` | Boolean |
| `archived` | Boolean |
| `languages` | Mixed |
| `topics` | [String] |
| `stars` | Number |
| `pushedAt` | Date |
| `readmeExcerpt` | String |
| `manifestDeps` | [String] |
| `detectedSkills` | [String] |
| `checks` | Mixed |
| `contributions.mine` | Number |
| `contributions.total` | Number |
| `contributions.contributors` | Number |
| `summary` | String |
| `included` | Boolean |
| `projectItemId` | ObjectId → ProfileItem |
| `lastSyncedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"repoId":1}` unique

## `job_sources` (JobSource)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `key` | String, required |
| `enabled` | Boolean |
| `credentialsEnc` | String, never returned |
| `options` | Mixed |
| `lastRunAt` | Date |
| `lastStatus` | String (ok \| error \| blocked \| never) |
| `lastError` | String |
| `lastCount` | Number |
| `health.ok` | Boolean |
| `health.detail` | String |
| `health.checkedAt` | Date |
| `custom` | Mixed |
| `label` | String |
| `minIntervalMinutes` | Number |
| `consecutiveFailures` | Number |
| `circuitOpenUntil` | Date |
| `lastFetchAt` | Date |
| `lastOkAt` | Date |
| `discoveredFrom` | String |

Indexes: `{"userId":1}`; `{"userId":1,"key":1}` unique

## `job_searches` (JobSearch)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `trigger` | String (manual \| automation) |
| `mode` | String (full \| incremental) |
| `params` | Mixed |
| `status` | String (running \| completed \| partial \| failed \| skipped \| interrupted) |
| `startedAt` | Date |
| `aliveAt` | Date |
| `finishedAt` | Date |
| `perSource` | [source, fetched, created, updated, duplicates, skipped, error, durationMs, attempts, skippedReason, olderThanCursor, unchanged, rematched, filtered] |
| `totals.fetched` | Number |
| `totals.created` | Number |
| `totals.updated` | Number |
| `totals.duplicates` | Number |
| `totals.filtered` | Number |
| `automationRunId` | ObjectId |
| `researchRunId` | ObjectId |

Indexes: `{"userId":1}`; `{"userId":1,"startedAt":-1}`

## `jobs` (Job)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `kind` | String (job \| freelance \| contract \| hiring_post) |
| `source` | String, required |
| `sourceLabel` | String |
| `externalId` | String |
| `sources` | [source, externalId, url, firstSeenAt, lastSeenAt] |
| `url` | String |
| `applyUrl` | String |
| `canonicalUrl` | String |
| `title` | String, required |
| `company` | String |
| `companyNorm` | String |
| `location` | String |
| `locationTier` | Number |
| `city` | String |
| `country` | String |
| `workMode` | String (onsite \| hybrid \| remote \| unknown) |
| `indiaEligible` | Boolean |
| `relocation` | Boolean |
| `startup` | Boolean |
| `description` | String |
| `descriptionHash` | String |
| `employmentType` | String (full_time \| part_time \| contract \| freelance \| internship \| temporary \| unknown) |
| `experienceText` | String |
| `salaryText` | String |
| `salary.min` | Number |
| `salary.max` | Number |
| `salary.currency` | String |
| `salary.period` | String |
| `tags` | [String] |
| `postedAt` | Date |
| `firstSeenAt` | Date |
| `lastSeenAt` | Date |
| `lastVerifiedAt` | Date |
| `expiresAt` | Date |
| `status` | String (active \| possibly_active \| expired \| closed \| unverified) |
| `fingerprint` | String |
| `requirements` | Mixed |
| `saved` | Boolean |
| `hidden` | Boolean |
| `authorName` | String |
| `contact` | String |
| `budget` | String |
| `paymentType` | String |
| `duration` | String |
| `deadline` | Date |
| `injectionWarnings` | [String] |
| `wordingWarnings` | [String] |
| `notifiedAt` | Date |
| `notifiedScore` | Number |
| `importedManually` | Boolean |
| `origin` | String (listing \| post) |
| `wasKind` | String |
| `platform` | String |
| `facts` | Mixed |
| `aiRead` | Mixed |
| `corrections` | [Mixed] |
| `trust` | Mixed |
| `riskLevel` | String (low \| check \| suspicious \| high) |
| `authorUrl` | String |
| `authorType` | String |
| `contactEmail` | String |
| `contactPhone` | String |
| `contactLink` | String |
| `contactWays` | [String] |
| `timesPosted` | Number |
| `repostedAt` | Date |
| `maybeSame` | [jobId, relation, why, ai] |
| `apartFrom` | [ObjectId] |
| `mergedInto` | ObjectId |

Indexes: `{"userId":1}`; `{"userId":1,"origin":1,"status":1,"firstSeenAt":-1}`; `{"userId":1,"source":1,"externalId":1}` unique; `{"userId":1,"canonicalUrl":1}` unique; `{"userId":1,"fingerprint":1}`; `{"userId":1,"companyNorm":1}`; `{"userId":1,"locationTier":1,"postedAt":-1}`; `{"userId":1,"kind":1,"status":1,"firstSeenAt":-1}`; `{"userId":1,"createdAt":-1}`; `{"title":"text","company":"text","description":"text","tags":"text"}`

## `job_matches` (JobMatch)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `jobId` | ObjectId → Job, required |
| `score` | Number |
| `result` | Mixed |
| `profileVersion` | Number |
| `weightsHash` | String |
| `narrative` | String |
| `narrativeProviderId` | String |
| `computedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"jobId":1}` unique; `{"userId":1,"score":-1}`; `{"jobId":1}`

## `source_records` (SourceRecord)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `platform` | String |
| `channel` | String (paste \| link \| file \| picture \| email \| button \| source), required |
| `source` | String |
| `sourceLabel` | String |
| `url` | String |
| `canonicalUrl` | String |
| `externalId` | String |
| `text` | String |
| `textHash` | String |
| `authorName` | String |
| `authorUrl` | String |
| `authorHeadline` | String |
| `postedAt` | Date |
| `capturedAt` | Date |
| `reading` | Mixed |
| `readBy` | String |
| `ai` | Mixed |
| `edits` | Mixed |
| `state` | String (check \| listed \| dismissed \| filed) |
| `reason` | String |
| `found` | Mixed |
| `jobIds` | [ObjectId] |
| `contactId` | ObjectId |
| `warnings` | [String] |
| `emailId` | String |
| `fileName` | String |
| `decidedAt` | Date |
| `decidedBy` | String (you \| rule) |
| `textRemovedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"state":1,"capturedAt":-1}`; `{"userId":1,"jobIds":1}`; `{"userId":1,"textHash":1}`; `{"userId":1,"canonicalUrl":1}`; `{"userId":1,"source":1,"externalId":1}` unique

## `opportunity_merges` (OpportunityMerge)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `keptId` | ObjectId, required |
| `otherId` | ObjectId |
| `recordId` | ObjectId |
| `opening` | Number |
| `otherTitle` | String |
| `relation` | String |
| `why` | [String] |
| `by` | String (you \| rule) |
| `before` | Mixed |
| `after` | Mixed |
| `sources` | Mixed |
| `moved` | Mixed |
| `undoneAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"keptId":1,"createdAt":-1}`

## `applications` (Application)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `jobId` | ObjectId → Job |
| `title` | String, required |
| `company` | String, required |
| `companyNorm` | String |
| `titleNorm` | String |
| `url` | String |
| `source` | String |
| `status` | String (discovered \| researching \| shortlisted \| preparing \| ready_for_review \| applied \| assessment \| interview \| rejected \| offer \| withdrawn \| archived) |
| `appliedAt` | Date |
| `followUpAt` | Date |
| `resumeVersionId` | ObjectId → Resume |
| `resumeFixedId` | ObjectId → ResumeVersion |
| `coverLetterId` | ObjectId → ApplicationDocument |
| `recruiterIds` | [ObjectId] |
| `notes` | String |
| `salary` | String |
| `location` | String |
| `mode` | String (assisted \| api \| external) |
| `submittedConfirmedByUser` | Boolean |
| `confirmation` | Embedded |
| `outcome` | Embedded |
| `qualityChecks` | [key, detail, at] |
| `activity` | [at, type, from, to, note] |
| `order` | Number |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"status":1,"order":1}`; `{"userId":1,"followUpAt":1}`; `{"userId":1,"companyNorm":1,"titleNorm":1}`; `{"userId":1,"appliedAt":-1}`; `{"userId":1,"jobId":1}`

## `companies` (Company)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `companyNorm` | String, required |
| `aliases` | [String] |
| `aliasNorms` | [String] |
| `website` | String |
| `careersUrl` | String |
| `industry` | String |
| `headquarters` | String |
| `locations` | [String] |
| `size` | String |
| `products` | [String] |
| `tags` | [String] |
| `notes` | String |
| `stage` | String (interested \| researching \| following \| networking \| job_found \| applied \| interviewing \| offer \| not_interested) |
| `stageHistory` | [from, to, at] |
| `research` | [topic, text, sourceUrl, recordedAt] |
| `researchedAt` | Date |
| `findings` | [key, source, topic, text, sourceUrl, field, value, foundAt] |
| `dismissedFindings` | [String], never returned |
| `researchRun` | Embedded |
| `brief` | Embedded |

Indexes: `{"userId":1}`; `{"userId":1,"companyNorm":1}` unique

## `achievements` (Achievement)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String, required |
| `situation` | String |
| `task` | String |
| `action` | String |
| `result` | String |
| `date` | String |
| `skills` | [String] |
| `evidenceRefs` | [kind, id, url, label] |
| `metrics` | [claim, evidenceIndex, basis] |
| `visibility` | String (private \| shareable \| public) |
| `status` | String (draft \| ready) |
| `category` | String (improvement \| delivery \| leadership \| impact \| cost \| open_source \| award) |
| `employerId` | ObjectId → ProfileItem |
| `projectId` | ObjectId → ProfileItem |
| `line` | String |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"status":1,"updatedAt":-1}`

## `application_versions` (ApplicationVersion)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `applicationId` | ObjectId → Application, required |
| `version` | Number, required |
| `capturedAt` | Date, required |
| `confirmation` | Mixed |
| `job` | Mixed |
| `resume` | Mixed |
| `coverLetter` | Mixed |
| `answers` | Mixed |
| `match` | Mixed |
| `quality` | Mixed |
| `contentHash` | String, required |

Indexes: `{"userId":1}`; `{"applicationId":1,"version":1}` unique; `{"userId":1,"capturedAt":-1}`

## `application_documents` (ApplicationDocument)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (cover_letter \| application_answers \| intro \| other), required |
| `jobId` | ObjectId → Job |
| `applicationId` | ObjectId → Application |
| `title` | String |
| `content` | Mixed |
| `version` | Number |
| `previousVersions` | [content, tone, at] |
| `groundingIssues` | [Mixed] |
| `generatedBy` | String |
| `tone` | String |
| `resumeId` | ObjectId → Resume |
| `notice` | String |
| `status` | String (draft \| approved) |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"jobId":1,"type":1}`

## `recruiters` (Recruiter)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `nameNorm` | String |
| `company` | String |
| `companyNorm` | String |
| `role` | String |
| `linkedinUrl` | String |
| `linkedinNorm` | String |
| `profileUrl` | String |
| `profileNorm` | String |
| `platform` | String |
| `email` | String |
| `phone` | String |
| `publicInfo` | String |
| `sourceUrl` | String |
| `status` | String (new \| connection_requested \| connected \| contacted \| replied \| interested \| engaged \| rejected \| cold \| archived \| do_not_contact) |
| `category` | String (recruiter \| hiring_manager \| colleague \| mentor \| founder \| client \| professional \| community \| collaborator) |
| `tags` | [String] |
| `goal` | String |
| `lastContactedAt` | Date |
| `nextFollowUpAt` | Date |
| `notes` | String |
| `jobIds` | [ObjectId] |
| `communications` | [channel, direction, summary, occurredAt, emailId, outreachId] |
| `apartFrom` | [ObjectId] |
| `mergedInto` | ObjectId |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"nameNorm":1,"companyNorm":1}`; `{"userId":1,"email":1}`; `{"userId":1,"linkedinNorm":1}`; `{"userId":1,"nextFollowUpAt":1}`; `{"userId":1,"companyNorm":1}`

## `contact_merges` (ContactMerge)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `keptId` | ObjectId, required |
| `otherId` | ObjectId, required |
| `keptName` | String |
| `otherName` | String |
| `before` | Mixed |
| `after` | Mixed |
| `added.tags` | [String] |
| `added.jobIds` | [ObjectId] |
| `added.communications` | [ObjectId] |
| `moved.applications` | [ObjectId] |
| `moved.shared` | [ObjectId] |
| `moved.outreach` | [ObjectId] |
| `moved.emails` | [ObjectId] |
| `moved.leads` | [ObjectId] |
| `moved.projects` | [ObjectId] |
| `undoneAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"keptId":1,"createdAt":-1}`

## `outreach_messages` (Outreach)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `channel` | String (email \| linkedin_message \| linkedin_connection \| whatsapp \| other), required |
| `purpose` | String |
| `messageType` | String |
| `variant` | String |
| `purposeText` | String |
| `issues` | [level, code, message] |
| `recruiterId` | ObjectId → Recruiter |
| `jobId` | ObjectId → Job |
| `applicationId` | ObjectId → Application |
| `interviewId` | ObjectId → Interview |
| `leadId` | ObjectId → FreelanceProposal |
| `recipient` | String |
| `recipientName` | String |
| `subject` | String |
| `body` | String |
| `status` | String (draft \| approved \| sent \| replied \| discarded) |
| `generatedBy` | String |
| `approvedAt` | Date |
| `sentAt` | Date |
| `sentVia` | String |
| `emailMessageId` | ObjectId → EmailMessage |
| `templateId` | String |
| `threadKey` | String |
| `attachmentIds` | [String] |
| `replies` | [at, body, channel] |
| `repliedAt` | Date |
| `revisions` | [at, subject, body] |

Indexes: `{"userId":1}`; `{"userId":1,"recruiterId":1,"createdAt":-1}`; `{"userId":1,"applicationId":1}`; `{"userId":1,"interviewId":1}`; `{"userId":1,"leadId":1}`

## `message_templates` (MessageTemplate)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `channel` | String (email \| linkedin_message \| linkedin_connection \| whatsapp \| other), required |
| `whenToUse` | String |
| `subject` | String |
| `body` | String, required |
| `copiedFrom` | String |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"name":1}`

## `scheduled_messages` (ScheduledMessage)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `emailId` | ObjectId → EmailMessage, required |
| `approvalId` | ObjectId, required |
| `outreachId` | ObjectId → Outreach |
| `sendAt` | Date, required |
| `status` | String (scheduled \| sending \| sent \| missed \| changed \| cancelled \| failed) |
| `reason` | String |
| `finishedAt` | Date |

Indexes: `{"userId":1}`; `{"status":1,"sendAt":1}`; `{"userId":1,"sendAt":-1}`; `{"approvalId":1}` unique

## `inbox_marks` (InboxMark)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `key` | String, required |
| `handledAt` | Date, required |

Indexes: `{"userId":1}`; `{"userId":1,"key":1}` unique

## `email_accounts` (EmailAccount)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `provider` | String (gmail) |
| `email` | String |
| `scopes` | [String] |
| `tokenEnc` | String, never returned |
| `status` | String (connected \| error \| revoked) |
| `connectedAt` | Date |
| `lastError` | String |
| `oauthState` | String, never returned |
| `oauthFrom` | String |
| `reading.enabled` | Boolean |
| `reading.enabledAt` | Date |
| `reading.lastCheckedAt` | Date |
| `reading.triedAt` | Date |
| `reading.lastError` | String |
| `alerts.enabled` | Boolean |
| `alerts.enabledAt` | Date |
| `alerts.labels` | [id, name] |
| `alerts.lastCheckedAt` | Date |
| `alerts.triedAt` | Date |
| `alerts.lastError` | String |
| `alerts.fails` | Number |
| `alerts.last` | Mixed |
| `alerts.seen` | [String] |
| `oauthFor` | String |

Indexes: `{"userId":1}`; `{"userId":1,"provider":1}` unique

## `email_messages` (EmailMessage)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `direction` | String (outbound \| inbound) |
| `to` | String |
| `from` | String |
| `subject` | String |
| `body` | String |
| `attachmentIds` | [String] |
| `attachmentNames` | [String] |
| `files` | [Mixed] |
| `status` | String (pending_approval \| scheduled \| sending \| sent \| failed \| cancelled \| draft_saved \| received) |
| `approvalTokenHash` | String, never returned |
| `approvalId` | ObjectId |
| `payloadHash` | String |
| `approvalExpiresAt` | Date |
| `gmailId` | String |
| `threadId` | String |
| `messageIdHeader` | String |
| `inReplyTo` | String |
| `approvedFrom` | String |
| `attachmentHash` | String |
| `sendAt` | Date |
| `applicationId` | ObjectId → Application |
| `recruiterId` | ObjectId → Recruiter |
| `outreachId` | ObjectId → Outreach |
| `sentAt` | Date |
| `error` | String |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`; `{"userId":1,"gmailId":1}`; `{"userId":1,"applicationId":1}`; `{"userId":1,"recruiterId":1}`

## `interviews` (Interview)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `applicationId` | ObjectId → Application |
| `jobId` | ObjectId → Job |
| `company` | String |
| `title` | String |
| `type` | String (phone \| technical \| hr \| managerial \| assignment \| onsite \| other) |
| `scheduledAt` | Date |
| `durationMinutes` | Number |
| `location` | String |
| `meetingUrl` | String |
| `interviewers` | String |
| `notes` | String |
| `outcome` | String (pending \| passed \| failed \| cancelled) |
| `stage` | String |
| `questions` | [question, answer, went] |
| `feedback` | String |
| `nextSteps` | String |
| `followUpAt` | Date |
| `rounds` | Number |
| `askThem` | [String] |
| `reminderSentAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"scheduledAt":1}`

## `interview_preps` (InterviewPrep)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `jobId` | ObjectId → Job |
| `title` | String |
| `generatedBy` | String |
| `interviewId` | ObjectId → Interview |
| `mode` | String (practice \| mock) |
| `difficulty` | String |
| `finishedAt` | Date |
| `questions` | [topic, category, question, keyPoints, difficulty, source] |
| `answers` | [questionIndex, answer, score, rubric, strengths, improvements, improvedAnswer, feedbackBy, note, seconds, answeredAt] |
| `notes` | String |

Indexes: `{"userId":1}`

## `ai_conversations` (Conversation)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String |
| `messages` | [role, content, sources, agents, warnings, providerId, used, followUps, at] |

Indexes: `{"userId":1}`

## `ai_usage` (AiUsage)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `task` | String |
| `providerId` | String |
| `model` | String |
| `inputTokens` | Number |
| `outputTokens` | Number |
| `costUsd` | Number |
| `latencyMs` | Number |
| `ok` | Boolean |
| `error` | String |
| `prompt` | String |
| `work` | String |
| `budget` | String |
| `items` | Number |
| `why` | String |
| `free` | Boolean |
| `second` | Boolean |
| `researchRunId` | ObjectId |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`

## `agent_runs` (AgentRun)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `trigger` | String (chat \| page), required |
| `task` | String, required |
| `agents` | [String] |
| `routedBy` | String (rules \| model \| page) |
| `status` | String (ok \| partial \| failed), required |
| `steps` | [agent, tool, level, ok, attempts, ms, items, error] |
| `models` | [task, prompt, providerId, model, ok, ms, tokens] |
| `warnings` | [String] |
| `entityId` | String |
| `ms` | Number |
| `error` | String |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`; `{"createdAt":1}` expires after 15552000 s

## `knowledge_chunks` (KnowledgeChunk)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `sourceType` | String (resume \| profile \| profile_item \| achievement \| github \| document \| application_document \| application \| interview \| goal \| company \| journal \| contact), required |
| `sourceId` | String |
| `sourceVersion` | String |
| `title` | String |
| `text` | String |
| `embedding` | [Number], never returned |
| `embeddingModel` | String |
| `metadata` | Mixed |
| `chunkIndex` | Number |

Indexes: `{"userId":1}`; `{"userId":1,"sourceType":1,"sourceId":1}`; `{"text":"text","title":"text"}`

## `automation_rules` (AutomationRule)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String |
| `enabled` | Boolean |
| `cron` | String |
| `timezone` | String |
| `task` | String |
| `params` | Mixed |
| `lastRunAt` | Date |
| `lastScheduledFor` | Date |

Indexes: `{"userId":1}`

## `automation_runs` (AutomationRun)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `ruleId` | ObjectId → AutomationRule |
| `task` | String |
| `trigger` | String (schedule \| manual \| catch_up) |
| `scheduledFor` | Date |
| `startedAt` | Date |
| `finishedAt` | Date |
| `status` | String (queued \| running \| succeeded \| failed \| missed \| dead_letter) |
| `attempts` | Number |
| `error` | String |
| `result` | Mixed |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`; `{"ruleId":1,"scheduledFor":1}`

## `notifications` (Notification)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (high_match \| target_company \| freelance \| daily_report \| follow_up \| interview \| recruiter \| certification \| growth \| integration_failure \| system), required |
| `title` | String |
| `body` | String |
| `link` | String |
| `dedupeKey` | String |
| `data` | Mixed |
| `readAt` | Date |
| `channel` | String |
| `digestedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"dedupeKey":1}` unique; `{"userId":1,"readAt":1,"createdAt":-1}`

## `reports` (Report)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (daily \| weekly \| monthly), required |
| `periodStart` | Date |
| `periodEnd` | Date |
| `data` | Mixed |

Indexes: `{"userId":1}`; `{"userId":1,"type":1,"periodStart":-1}`

## `audit_logs` (AuditLog)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User |
| `action` | String, required |
| `entity` | String |
| `entityId` | String |
| `ip` | String |
| `userAgent` | String |
| `meta` | Mixed |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`

## `settings` (Settings)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `scheduleVersion` | Number |
| `timeZone` | String |
| `ai.providers` | [id, kind, label, baseUrl, apiKeyEnc, model, embeddingModel, enabled, allowPersonalData, temperature, maxTokens, timeoutMs, inputCostPerMTok, outputCostPerMTok] |
| `ai.defaultProviderId` | String |
| `ai.fallbackProviderIds` | [String] |
| `ai.taskRouting` | Mixed |
| `ai.openrouter.keyEnc` | String |
| `ai.openrouter.keyAt` | Date |
| `ai.openrouter.test.at` | Date |
| `ai.openrouter.test.ok` | Boolean |
| `ai.openrouter.test.kind` | String |
| `ai.openrouter.test.detail` | String |
| `ai.openrouter.freeOnly` | Boolean |
| `ai.openrouter.monthlyLimitUsd` | Number |
| `ai.openrouter.allowPrivate` | Boolean |
| `ai.openrouter.allowPrivateAt` | Date |
| `ai.openrouter.budget.research` | Number |
| `ai.openrouter.budget.other` | Number |
| `ai.openrouter.budget.reserve` | Number |
| `ai.openrouter.order` | Mixed |
| `ai.openrouter.off` | [String] |
| `ai.openrouter.checks` | [model, at, ok, mode, ms, kind, detail, lastOkAt, lastErrorAt, lastError] |
| `ai.openrouter.quota.used` | Number |
| `ai.openrouter.quota.limit` | Number |
| `ai.openrouter.quota.at` | Date |
| `ai.openrouter.quota.until` | Date |
| `ai.openrouter.paused.at` | Date |
| `ai.openrouter.paused.model` | String |
| `ai.openrouter.paused.costUsd` | Number |
| `matchWeights` | Mixed |
| `notifications` | Mixed |
| `scan` | Mixed |
| `digest.enabled` | Boolean |
| `digest.approvedAt` | Date |
| `digest.to` | String |
| `safety.emailPerDay` | Number |
| `safety.linkedinPerDay` | Number |
| `safety.stopOnBlock` | Boolean |
| `safety.localOnly` | Boolean |
| `safety.hidePrivate` | Boolean |
| `safety.aiOff` | Boolean |
| `backup.enabled` | Boolean |
| `backup.time` | String |
| `backup.keep` | Number |
| `backup.since` | Date |
| `backup.lastAt` | Date |
| `backup.lastError` | String |
| `backup.lastErrorAt` | Date |
| `backup.salt` | String, never returned |
| `backup.keyEnc` | String, never returned |
| `retention.closedJobDays` | Number |
| `retention.logDays` | Number |
| `retention.lastAt` | Date |
| `retention.lastJobs` | Number |
| `retention.lastLogs` | Number |
| `onboarding.step` | Number |
| `onboarding.startedAt` | Date |
| `onboarding.finishedAt` | Date |
| `githubActivity.at` | Date |
| `githubActivity.login` | String |
| `githubActivity.total` | Number |
| `githubActivity.months` | [month, n] |
| `githubTokenEnc` | String, never returned |
| `githubUsername` | String |
| `knowledge.sources` | Mixed |
| `knowledge.signature` | String |
| `knowledge.indexedAt` | Date |
| `portfolio.repo` | String |
| `portfolio.branch` | String |
| `portfolio.path` | String |
| `portfolio.format` | String (json \| markdown) |

Indexes: `{"userId":1}` unique

## `source_cursors` (SourceCursor)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `key` | String, required |
| `lastPostedAt` | Date |
| `etag` | String |
| `lastModified` | String |
| `seen` | [String] |
| `lastFullScanAt` | Date |
| `lastIncrementalAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"key":1}` unique

## `mcp_servers` (McpServer)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `catalogKey` | String |
| `transport` | String (streamable_http \| stdio), required |
| `url` | String |
| `command` | String |
| `args` | [String] |
| `trust` | String (official \| verified \| untrusted) |
| `auth` | String (none \| oauth \| api_key) |
| `status` | String (registered \| connected \| needs_auth \| error \| disconnected) |
| `authEnc` | String, never returned |
| `headersEnc` | String, never returned |
| `oauthState` | String, never returned |
| `serverInfo` | Mixed |
| `instructions` | String |
| `capabilities` | Mixed |
| `resources` | Mixed |
| `prompts` | Mixed |
| `toolsCount` | Number |
| `lastConnectedAt` | Date |
| `lastSuccessAt` | Date |
| `lastError` | String |
| `lastErrorAt` | Date |
| `test.at` | Date |
| `test.ok` | Boolean |
| `test.detail` | String |
| `approvedByUserAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"name":1}` unique

## `mcp_tools` (McpTool)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `serverId` | ObjectId, required |
| `name` | String, required |
| `title` | String |
| `description` | String |
| `inputSchema` | Mixed |
| `outputSchema` | Mixed |
| `annotations` | Mixed |
| `tier` | String (read \| prepare \| external), required |
| `enabled` | Boolean |
| `lastCalledAt` | Date |
| `lastOutcome` | String |

Indexes: `{"userId":1}`; `{"serverId":1}`; `{"userId":1,"serverId":1,"name":1}` unique

## `mcp_execution_logs` (McpExecutionLog)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `serverId` | ObjectId |
| `serverName` | String |
| `tool` | String |
| `tier` | String |
| `caller` | String (user \| source \| agent \| automation) |
| `args` | Mixed |
| `outcome` | String (ok \| error \| denied \| needs_approval), required |
| `error` | String |
| `durationMs` | Number |
| `resultBytes` | Number |
| `flags` | [String] |
| `approvalId` | ObjectId |
| `at` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"at":-1}`

## `connected_accounts` (ConnectedAccount)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `platform` | String, required |
| `mode` | String (oauth \| api_key \| mcp \| assisted), required |
| `identifier` | String |
| `scopes` | [String] |
| `status` | String (connected \| expired \| error \| revoked \| assisted) |
| `tokenExpiresAt` | Date |
| `lastSyncAt` | Date |
| `meta` | Mixed |
| `test.at` | Date |
| `test.ok` | Boolean |
| `test.detail` | String |

Indexes: `{"userId":1}`; `{"userId":1,"platform":1}` unique

## `apply_sessions` (ApplySession)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `jobId` | ObjectId → Job, required |
| `applicationId` | ObjectId → Application |
| `status` | String (in_progress \| awaiting_approval \| submitted \| abandoned) |
| `refresh.state` | String |
| `refresh.detail` | String |
| `refresh.via` | String |
| `refresh.checkedAt` | Date |
| `recommendation` | Mixed |
| `resumeVersionId` | ObjectId → Resume |
| `baseResumeVersionId` | ObjectId → Resume |
| `coverLetterId` | ObjectId → ApplicationDocument |
| `answersDocId` | ObjectId → ApplicationDocument |
| `outreachId` | ObjectId → Outreach |
| `channel` | String (email \| linkedin \| portal) |
| `countsAsApplication` | Boolean |
| `qualityChecks` | [key, detail, at] |
| `questionsSource` | String |
| `questions` | Mixed |
| `answers` | Mixed |
| `validation` | Mixed |
| `method` | Mixed |
| `applyEmail.email` | String |
| `applyEmail.from` | String |
| `emailApprovalId` | ObjectId |
| `acknowledgedDuplicate` | Boolean |
| `record.confirmedAt` | Date |
| `record.via` | String |
| `record.reference` | String |
| `record.confirmedBy` | String |

Indexes: `{"userId":1}`; `{"userId":1,"jobId":1,"status":1}`; `{"userId":1,"updatedAt":-1}`

## `api_tokens` (ApiToken)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `prefix` | String |
| `tokenHash` | String, required, never returned |
| `scopes` | [String] |
| `expiresAt` | Date, required |
| `lastUsedAt` | Date |
| `revokedAt` | Date |

Indexes: `{"userId":1}`; `{"tokenHash":1}` unique

## `integration_permissions` (IntegrationPermission)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `action` | String, required |
| `tier` | String (read \| prepare \| external), required |
| `platform` | String |
| `target` | String |
| `summary` | String |
| `payload` | Mixed |
| `payloadHash` | String |
| `requestedBy` | String (user \| ai \| automation) |
| `status` | String (pending \| approved \| rejected \| expired \| executed \| failed \| replaced \| cancelled) |
| `tokenHash` | String, never returned |
| `decidedAt` | Date |
| `expiresAt` | Date |
| `executedAt` | Date |
| `result` | Mixed |

Indexes: `{"userId":1}`; `{"userId":1,"createdAt":-1}`

## `portfolio_items` (PortfolioItem)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `repoFullName` | String |
| `sourceType` | String (github \| profile) |
| `sourceId` | ObjectId |
| `slug` | String |
| `title` | String, required |
| `summary` | String |
| `highlights` | [String] |
| `techStack` | [String] |
| `links` | [label, url] |
| `evidence` | [String] |
| `status` | String (draft \| reviewed \| pr_requested \| pr_open \| published \| archived) |
| `prUrl` | String |
| `prNumber` | Number |
| `prRepo` | String |
| `approvalId` | ObjectId |
| `issues` | Mixed |
| `reviewedAt` | Date |
| `publishedAt` | Date |
| `note` | String |

Indexes: `{"userId":1}`; `{"userId":1,"updatedAt":-1}`

## `freelance_proposals` (FreelanceProposal)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `jobId` | ObjectId |
| `title` | String, required |
| `client` | String |
| `contactId` | ObjectId |
| `brief` | String |
| `platform` | String |
| `url` | String |
| `budget` | String |
| `duration` | String |
| `deadline` | Date |
| `status` | String (discovered \| interested \| contacted \| proposal_preparing \| proposal_ready \| proposal_sent \| discussion \| negotiation \| won \| in_progress \| completed \| lost \| archived) |
| `proposal` | String |
| `plan` | Embedded |
| `version` | Number |
| `versions` | [v, at, text, plan] |
| `sentVersion` | Number |
| `nextStep` | Embedded |
| `rate` | String |
| `notes` | String |
| `sentAt` | Date |
| `pastProposals` | [text, sentAt, outcome] |
| `history` | [status, at, note] |

Indexes: `{"userId":1}`; `{"jobId":1}`; `{"userId":1,"status":1,"updatedAt":-1}`

## `goals` (Goal)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String, required |
| `description` | String |
| `kind` | String (role \| skill \| leadership \| networking \| income \| freelance \| business \| work \| other) |
| `horizon` | String (30d \| 90d \| 6m \| 1y \| custom) |
| `startDate` | Date, required |
| `targetDate` | Date, required |
| `targetRole` | String |
| `status` | String (active \| paused \| achieved \| dropped) |
| `criteria` | [kind, text, done, start, target, current, unit, skill, updatedAt] |
| `tasks` | [text, dueAt, done, doneAt] |
| `skills` | [String] |
| `projectIds` | [ObjectId] |
| `reviews` | [at, note, pct, movedFrom, movedTo, status] |
| `closedAt` | Date |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"deletedAt":1,"status":1,"targetDate":1}`

## `saved_searches` (SavedSearch)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `name` | String, required |
| `params` | Mixed |
| `openedAt` | Date |
| `research` | Embedded |

Indexes: `{"userId":1}`; `{"userId":1,"name":1}` unique

## `learning_items` (LearningItem)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (course \| book \| documentation \| tutorial \| certification \| experiment \| other) |
| `title` | String, required |
| `provider` | String |
| `url` | String |
| `status` | String (planned \| in_progress \| done \| dropped) |
| `skills` | [String] |
| `goalId` | ObjectId → Goal |
| `projectId` | ObjectId → ProfileItem |
| `total` | Number |
| `done` | Number |
| `unit` | String |
| `weeklyMinutes` | Number |
| `days` | [weekday, minutes] |
| `estimateMinutes` | Number |
| `order` | Number |
| `gapRole` | String |
| `targetDate` | Date |
| `startedAt` | Date |
| `completedAt` | Date |
| `notes` | String |
| `evidenceRefs` | [kind, id, url, label] |
| `sessions` | [at, minutes, done, note] |
| `revise` | Boolean |
| `revision.step` | Number |
| `revision.dueAt` | Date |
| `revision.lastAt` | Date |
| `revision.remembered` | Boolean |
| `deletedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"deletedAt":1,"status":1}`; `{"userId":1,"revision.dueAt":1}`

## `journal_entries` (JournalEntry)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `kind` | String (accomplishment \| project \| outcome \| problem \| decision \| collaboration \| learning \| challenge) |
| `date` | String, required |
| `text` | String, required |
| `result` | String |
| `skills` | [String] |
| `people` | [String] |
| `projectId` | ObjectId → ProfileItem |
| `goalId` | ObjectId → Goal |
| `evidenceRefs` | [kind, id, url, label] |
| `sensitive` | Boolean |
| `achievementId` | ObjectId → Achievement |

Indexes: `{"userId":1}`; `{"userId":1,"date":-1,"_id":-1}`

## `journal_drafts` (JournalDraft)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `date` | String |
| `did` | String |
| `result` | String |
| `decisions` | String |
| `learned` | String |
| `blockers` | String |
| `projectId` | ObjectId → ProfileItem |
| `goalId` | ObjectId → Goal |
| `sensitive` | Boolean |

Indexes: `{"userId":1}` unique

## `meeting_notes` (Meeting)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String, required |
| `date` | String, required |
| `participants` | [String] |
| `notes` | String |
| `decisions` | [String] |
| `actions` | [text, owner, dueAt, done, doneAt] |
| `followUpAt` | String |
| `projectId` | ObjectId → ProfileItem |
| `goalId` | ObjectId → Goal |
| `sensitive` | Boolean |

Indexes: `{"userId":1}`; `{"userId":1,"date":-1}`

## `review_drafts` (ReviewDraft)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (self_assessment \| quarterly \| annual \| achievements \| promotion \| growth_plan), required |
| `from` | String |
| `to` | String |
| `title` | String, required |
| `text` | String |
| `sources` | [n, kind, id, date, text] |
| `missing` | [String] |
| `generatedBy` | String |
| `notice` | String |
| `versions` | [at, text] |

Indexes: `{"userId":1}`; `{"userId":1,"updatedAt":-1}`

## `promotion_cases` (PromotionCase)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `target` | String |
| `expectations` | [text, refs] |

Indexes: `{"userId":1}` unique

## `presence_texts` (PresenceText)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `type` | String (linkedin_headline \| linkedin_about \| biography_short \| biography \| freelance_profile \| portfolio_profile \| github_profile \| case_study \| readme), required |
| `subject.kind` | String (project \| github) |
| `subject.id` | ObjectId |
| `subject.title` | String |
| `voice` | String (first \| third) |
| `original` | String |
| `originalAt` | Date |
| `originalFrom` | String (pasted \| github \| published) |
| `liveVersion` | Number |
| `text` | String |
| `sources` | [n, kind, id, label, text] |
| `trace` | [text, refs] |
| `missing` | [String] |
| `generatedBy` | String |
| `notice` | String |
| `version` | Number |
| `versions` | [version, text, at, by] |
| `status` | String (draft \| approved) |
| `approvedAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"updatedAt":-1}`

## `client_projects` (ClientProject)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `title` | String, required |
| `clientName` | String |
| `contactId` | ObjectId |
| `leadId` | ObjectId |
| `status` | String (planned \| active \| on_hold \| completed \| cancelled) |
| `pricing` | String (fixed \| hourly) |
| `currency` | String (USD \| EUR \| GBP \| INR \| CAD \| AUD \| SGD \| AED \| CHF \| JPY \| NZD \| SEK \| NOK \| DKK \| PLN \| ZAR \| BRL \| MXN), required |
| `price` | Number |
| `hourlyRate` | Number |
| `startDate` | String |
| `deadline` | String |
| `completedAt` | Date |
| `brief` | String |
| `scope.summary` | String |
| `scope.inScope` | [String] |
| `scope.deliverables` | [String] |
| `scope.outOfScope` | [String] |
| `scope.assumptions` | [String] |
| `scope.acceptance` | String |
| `scope.revisions` | Number |
| `scopeAgreed.at` | String |
| `scopeAgreed.note` | String |
| `scopeVersions` | [at, text, agreedAt] |
| `estimate` | [task, lowHours, highHours] |
| `milestones` | [title, dueDate, amount, doneAt] |
| `contract.signedOn` | String |
| `contract.documentId` | ObjectId |
| `contract.note` | String |
| `time` | [date, hours, note] |
| `costs` | [date, label, amount] |
| `feedback` | [date, text, mayQuote] |
| `notes` | String |

Indexes: `{"userId":1}`; `{"userId":1,"status":1,"updatedAt":-1}`; `{"userId":1,"leadId":1}`

## `invoices` (Invoice)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `projectId` | ObjectId → ClientProject, required |
| `number` | String, required |
| `currency` | String (USD \| EUR \| GBP \| INR \| CAD \| AUD \| SGD \| AED \| CHF \| JPY \| NZD \| SEK \| NOK \| DKK \| PLN \| ZAR \| BRL \| MXN), required |
| `issueDate` | String, required |
| `dueDate` | String |
| `from` | String |
| `billTo` | String |
| `lines` | [label, qty, unitPrice] |
| `taxLabel` | String |
| `taxPct` | Number |
| `notes` | String |
| `status` | String (draft \| sent \| cancelled) |
| `sentOn` | String |
| `payments` | [date, amount, note] |

Indexes: `{"userId":1}`; `{"userId":1,"number":1}` unique; `{"userId":1,"projectId":1}`; `{"userId":1,"status":1,"dueDate":1}`

## `research_runs` (ResearchRun)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `savedSearchId` | ObjectId |
| `trigger` | String (manual \| automation) |
| `automationRunId` | ObjectId |
| `sentence` | String |
| `input` | Mixed |
| `plan` | Mixed |
| `search` | String |
| `mode` | String (all \| new \| day \| week \| dates) |
| `from` | Date |
| `to` | Date |
| `minScore` | Number |
| `status` | String (running \| completed \| partial \| failed \| cancelled \| interrupted) |
| `steps` | [key, state, startedAt, finishedAt, note] |
| `sources` | [key, label, state, found, created, updated, duplicates, unchanged, older, filtered, error, note, ms, startedAt, finishedAt, reachedBack] |
| `full` | Boolean |
| `results` | [jobId, source, isNew, updated, fit, score, order, group, why, byAi, words] |
| `counts` | Mixed |
| `ai.requests` | Number |
| `ai.inputTokens` | Number |
| `ai.outputTokens` | Number |
| `ai.saved` | Number |
| `ai.models` | [String] |
| `ai.waiting` | Mixed |
| `ai.note` | String |
| `report` | Mixed |
| `error` | String |
| `startedAt` | Date |
| `aliveAt` | Date |
| `cancelAt` | Date |
| `finishedAt` | Date |
| `seq` | Number |

Indexes: `{"userId":1}`; `{"userId":1,"startedAt":-1}`; `{"status":1,"aliveAt":1}`; `{"userId":1,"search":1,"startedAt":-1}`

## `research_events` (ResearchEvent)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `runId` | ObjectId, required |
| `seq` | Number, required |
| `at` | Date, required |
| `kind` | String, required |
| `text` | String |
| `data` | Mixed |

Indexes: `{"userId":1}`; `{"runId":1,"seq":1}` unique; `{"at":1}` expires after 7776000 s

## `research_sync` (ResearchSync)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `search` | String, required |
| `source` | String, required |
| `lastPostedAt` | Date |
| `seen` | [String] |
| `lastFullScanAt` | Date |
| `lastIncrementalAt` | Date |

Indexes: `{"userId":1}`; `{"userId":1,"search":1,"source":1}` unique

## `raw_items` (RawItem)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `source` | String, required |
| `key` | String, required |
| `url` | String |
| `title` | String |
| `text` | String |
| `textHash` | String, required |
| `postedAt` | Date |
| `foundAt` | Date, required |
| `runId` | ObjectId |
| `jobId` | ObjectId |

Indexes: `{"userId":1}`; `{"userId":1,"source":1,"key":1,"textHash":1}` unique; `{"userId":1,"jobId":1}`; `{"foundAt":1}` expires after 15552000 s

## `llm_models` (LlmModel)

| Field | Type |
| --- | --- |
| `id` | String, required |
| `name` | String |
| `free` | Boolean |
| `prices.input` | Number |
| `prices.output` | Number |
| `prices.request` | Number |
| `prices.image` | Number |
| `context` | Number |
| `maxOutput` | Number |
| `kind` | String (chat \| decision) |
| `input` | [String] |
| `params` | [String] |
| `reasoning` | Mixed |
| `keepsNothing` | Boolean |
| `endsAt` | Date |
| `alias` | Boolean |
| `listedAt` | Date |
| `goneAt` | Date |

Indexes: `{"id":1}` unique

## `llm_cache` (LlmCache)

| Field | Type |
| --- | --- |
| `userId` | ObjectId → User, required |
| `key` | String, required |
| `task` | String |
| `model` | String |
| `value` | Mixed |
| `expiresAt` | Date, required |

Indexes: `{"userId":1}`; `{"userId":1,"key":1}` unique; `{"expiresAt":1}` expires after 0 s
