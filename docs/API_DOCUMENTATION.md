# API documentation

Base URL: `/api/v1` (through the web app at `http://localhost:3000/api/v1`, or directly at `http://127.0.0.1:4000/api/v1`). Interactive OpenAPI (Swagger) docs are served at `http://127.0.0.1:4000/api/docs` when `NODE_ENV` is not `production`.

## Conventions

- **Auth:** `POST /auth/register` or `/auth/login` sets an httpOnly `cos_session` cookie and a readable `cos_csrf` cookie. Every non-GET request must send the CSRF value in the `x-csrf-token` header; otherwise `403`.
- **Validation:** request bodies and queries are validated with zod schemas from `@careeros/shared`. Invalid input → `400` with `message` listing the problems.
- **Errors:** `{ statusCode, message, code? }`. Codes include `DUPLICATE_APPLICATION` (409, retry with `?force=true`), `CONFIRM_SUBMISSION_REQUIRED` (400), `GMAIL_NOT_CONNECTED` (400). No stack traces are returned.
- **Pagination:** `?page=1&limit=20` → `{ items, total, page, limit, pages }`.
- **Rate limit:** 300 requests/minute per client (429 above that). Five failed logins lock the account for 15 minutes.
- **Dates:** ISO 8601 strings; month precision (`YYYY-MM`) is accepted for profile dates.

## Safety-relevant endpoints

| Endpoint | Rule |
| --- | --- |
| `POST /applications/:id/status` with `status: "applied"` | Requires `confirmSubmittedByUser: true`. CareerOS never submits applications. |
| `POST /email/preview` → `POST /email/send` | Preview returns a single-use `approvalToken` (15 min) bound to the exact payload hash; send fails if anything changed. |
| `POST /outreach/:id/mark-sent` | Only for drafts you approved, after you sent them yourself. Do-not-contact recruiters are refused. |
| `PUT /job-sources/:key` | Manual-only platforms (LinkedIn, Naukri, Indeed …) cannot be enabled for automated search. |
| `POST /jobs/import-url/preview` | Refuses login-walled platforms, private/loopback addresses (DNS-resolved, every redirect re-checked) and pages disallowed by robots.txt. |
| `POST /data/delete` | Requires `{ "confirm": "DELETE", "password": "…", "keepBackups": true }`. **Changed in R7:** the password is new. With `keepBackups` a backup is made first. |
| `GET /data/export` | JSON export with secrets, hashes and file paths removed. |

## Examples

```bash
# Log in and keep cookies
curl -c jar -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"…"}' http://127.0.0.1:4000/api/v1/auth/login
CSRF=$(awk '$6=="cos_csrf"{print $7}' jar)

# Import a job you found, then read its match
curl -b jar -H "x-csrf-token: $CSRF" -H 'content-type: application/json' \
  -d '{"title":"Full Stack Developer","company":"Example","location":"Ahmedabad","description":"React, Node.js, MongoDB …"}' \
  http://127.0.0.1:4000/api/v1/jobs/import
curl -b jar http://127.0.0.1:4000/api/v1/job-matches/<jobId>
```

## Added with hiring posts

`/posts`, `/capture`, `/email/gmail/alerts`, `/jobs/:id/sources`, `/merge`, `/split`, `/report` and `/recruiters/from-job/:id`: see the table in [HIRING_POSTS.md](HIRING_POSTS.md#api). `GET /jobs` takes more filters (origin, risk, contact way and others), and a match score can be `null` when a post says too little. `GET /analytics` has a part `posts`. The new token scope `capture` opens only `/capture`.

## Added in R7

| Method | Path | Notes |
| --- | --- | --- |
| GET, PUT | `/backup` | State and settings `{enabled, time, keep}`; the list of backups; what runs now |
| PUT | `/backup/password` | `{password}`, or `null` to remove it. Counts for new backups |
| POST | `/backup/run`, `/backup/upload` | Start one in the background; add a `.cosbackup` file (raw body) |
| GET, DELETE | `/backup/:name/file`, `/backup/:name` | Download; delete |
| POST | `/backup/:name/check`, `/backup/:name/restore` | Records in the backup next to now; restore with `{confirm: "RESTORE", password, backupPassword?}`. Changes answer `409` or `423` while it runs |
| GET, PUT | `/retention`, `/retention/preview` | `{closedJobDays, logDays}`; what a shorter time would delete |
| GET | `/data/export.zip` | Everything as documents, tables and files |
| PUT, POST | `/auth/lock`, `/auth/unlock`, `/auth/active`, `/auth/idle` | Lock after idle time, lock now, unlock with the password. A locked session answers `423` `SESSION_LOCKED` |
| GET | `/agents/runs/export?agent=&status=` | The activity log as CSV |
| GET | `/agents/sharing` | Which service gets what in a conversation |
| POST | `/agents/chat` | Also returns `used` (lookups, model, time) and `followUps` |
| GET | `/reports/career?type=monthly&period=2026-12`, `/reports/career/export` | One month or week across the whole career; the same as PDF |
| POST | `/mcp/servers/:id/test` | Ping, without calling a tool |

All need a browser session. No access token reaches them.

## Added in V3-M0

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/jobs/location-settings` | Saved or default preferences, tier labels, country presets, career-field choices |
| PUT | `/jobs/location-settings` | `{locations: {homeCountry, areas[≤3]}, careerFields?}`. Re-classifies stored jobs and marks matches for re-scoring. Browser session only |
| GET | `/applications/:id/versions/:version` | One frozen submission; `GET /applications/:id` lists them under `versions` |
| POST | `/applications/:id/status` | For `applied`, also accepts `method`, `reference`, `submittedAt` (not in the future). Simultaneous confirmations: one wins, the rest get 409 |

`appliedAt` can no longer be set on create or PATCH before a submission is confirmed (400 `CONFIRM_SUBMISSION_REQUIRED`).

## Added in V3-M1

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/evidence/achievements` | STAR records. New ones are private drafts. Each comes back with `issues`, `strength`, `usable` and `questions` |
| PATCH, DELETE | `/evidence/achievements/:id` | An edit that leaves a number without evidence returns the record to draft |
| POST | `/evidence/achievements/:id/ready` | `{ready}`. 400 `ACHIEVEMENT_NOT_READY` while a check fails |
| POST | `/evidence/assist` | `{note}` → STAR draft and questions. Saves nothing. An AI draft that adds a number or skill is dropped |
| GET | `/evidence/skills` | Each skill as `demonstrated`, `supported` or `self_reported`, with its sources and unconfirmed items that mention it |
| GET | `/evidence/timeline` | Dated entries, undated entries, gaps of four months or more |
| GET | `/evidence/options` | Records that can be linked as evidence |
| POST | `/career-documents/:id/versions` | Upload a newer file; the earlier one is kept. 409 if the file is identical |
| GET | `/career-documents/:id/file?version=n` | Download an earlier version |

`evidenceRefs` is `[{kind, id | url, label?}]`. Links must be https and are never fetched. Records of other users are refused.

## Added in V3-M5

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/communications?contactId=` or `applicationId=` or `companyId=` | One history of emails, messages you confirmed as sent, and talks you logged; newest first, each once. One filter at a time |
| GET | `/email/messages?status=&applicationId=&contactId=&linked=false&q=` | Emails sent from CareerOS, with their contact and application |
| PATCH | `/email/messages/:id` | `{recruiterId?, applicationId?}` files an email; `null` removes the link |
| POST | `/messages/compose` | Also takes `applicationId` and `interviewId`. Returns `purpose`, `contact`, `application`, `interview` and up to four versions. 400 `MISSING_CONTEXT` names the record that is missing |
| PATCH | `/outreach/:id` | Editing keeps up to ten earlier versions in `revisions` and checks the new text |

The approval for an email lists its attachments by name.

## Added in V3-M9

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/dashboard/briefing` | What is due today and in the next seven days, most pressing first. With a token, journal actions and client work are left out |
| GET | `/dashboard` | Now also `areas` (contacts, freelance, growth, presence), `year` (rates over the last 365 days) and `startingPreferences` (true while the target roles and places are the ones a new account starts with) |
| GET | `/analytics/growth?days=` | Skills, learning time, goals, interviews and practice. Session only |
| GET | `/analytics/freelance?days=` | Leads, proposals, hours and invoices per currency. Session only |
| GET | `/analytics?days=` | Adds `byLocation`, `byRole`, `jobsFound` and `quality`. **Changed:** `applicationsPerWeek` is `[{key, label, value}]`, and `jobsFound` replaces `jobsDiscoveredPerDay` |
| GET | `/reports/preview?type=monthly` | The last complete month, with `compare` and `funnel`. Weekly and monthly reports carry `activity`; its `private` part is never given to a token |
| GET, PUT | `/automation/time-zone` | `{timeZone}`. Moves the rules that used the old zone |
| GET | `/automation/runs` | Adds `ruleName` and `nextRunAt` |

`followUpAt` on an application also takes a plain date (`2027-01-05`), which means 09:00 that day in your zone.

## Added in V3-M8

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/presence` | Texts about you. `{type, subjectId?, voice?, useAi?}`. `case_study` and `readme` need a `subjectId` from `/presence/subjects` |
| GET, PATCH, DELETE | `/presence/:id` | `{text?, original?}`. `issues` lists what must be fixed and what to check |
| POST | `/presence/:id/redraft`, `/restore`, `/approve` | The version before is kept. Approving is session only and refuses a figure that is not in your records |
| GET | `/presence/:id/export?format=pdf\|docx\|md` | |
| GET | `/portfolio/health` | Score, checks per project, what would help most, projects not shown |
| GET | `/portfolio/for-job/:jobId` | Up to three projects that share skills with the post |
| POST | `/freelance/brief/analyse` | `{text}` to quoted lines, skills, questions and risks. Stores nothing |
| GET | `/freelance/business` | Projects, invoices, clients and totals per currency |
| POST, GET, PATCH, DELETE | `/freelance/projects[/:id]` | A project from a won lead (`leadId`) or by hand. 409 when a change would break an invoice |
| POST | `/freelance/projects/:id/log` | `{kind: time\|cost\|feedback, date, …}`. A token with `prepare` can do this |
| DELETE | `/freelance/projects/:id/log/:kind/:entry` | |
| POST | `/freelance/projects/:id/scope/suggest` | `{useAi?}`. Saves nothing |
| POST | `/freelance/projects/:id/scope/agreed` | `{on, note?, confirmAgreedByClient: true}`. Session only |
| GET | `/freelance/projects/:id/scope/export?format=pdf\|docx` | |
| POST, PATCH, DELETE | `/freelance/invoices[/:id]` | Only drafts can be changed or deleted |
| POST | `/freelance/invoices/:id/sent`, `/cancel`, `/payments` | Session only. `sent` needs `{on, confirmSentByUser: true}` |
| DELETE | `/freelance/invoices/:id/payments/:payment` | |
| GET | `/freelance/invoices/:id/export?format=pdf\|docx` | |

`POST /github/sync` may return `note` when GitHub's request limit stopped it early.

## Added in V3-M7

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/journal` | `kind`, `q`, `from`, `to`, `limit`. A token with `prepare` can POST; no token can GET anything here |
| PATCH, DELETE | `/journal/:id` | Deleting is final. Marking an entry sensitive removes it from the knowledge base at once |
| POST | `/journal/:id/achievement` | A private Evidence Vault draft, once per entry. 400 for a sensitive entry |
| GET | `/journal/week?date=` | Counts, entries without a result, figures without evidence |
| GET | `/journal/actions` | Your own open actions from meetings |
| GET, POST | `/journal/meetings` | `q` searches. A token with `prepare` can POST |
| POST | `/journal/meetings/parse` | `{text}` to fields. Stores nothing |
| PATCH, DELETE | `/journal/meetings/:id` | |
| POST | `/journal/meetings/:id/actions/:actionId` | `{done}` |
| GET, POST | `/journal/reviews` | `{type, from, to, useAi?}`. 400 when AI is asked for without a provider that may see personal data |
| GET, PATCH, DELETE | `/journal/reviews/:id` | `issues` lists figures no source contains |
| GET, PUT | `/journal/promotion` | Areas from records; `{target, expectations[{id?, text, refs[{kind, id}]}]}` |

## Added in V3-M6

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/growth/goals` | Goals with `progress {pct, basis, met, total}`, `pace {state, daysLeft, elapsedPct}`, `reviewDue` |
| PATCH, DELETE | `/growth/goals/:id` | |
| POST | `/growth/goals/:id/status` | `{status, note?}` |
| POST | `/growth/goals/:id/reviews` | `{note, targetDate?}`; a moved date is recorded |
| POST | `/growth/goals/:id/tick` | A step, a criterion you tick, or a current number. 400 for a skill criterion |
| GET | `/growth/plan?role=&horizon=` | Development plan from saved posts and your records |
| POST | `/growth/plan/roadmap` | The same plan by week, by your AI provider; checked against the plan |
| GET, POST | `/growth/learning` | Items with progress, pace, skill states and due revision |
| PATCH, DELETE | `/growth/learning/:id` | |
| POST | `/growth/learning/:id/sessions` | `{minutes, done?, note?, at?}` |
| POST | `/growth/learning/:id/revision` | `{remembered}` |
| POST | `/growth/learning/:id/skills` | Adds the skill to the profile as self-reported |
| GET | `/growth/certificates` | Certifications with `state` and `daysLeft` |
| GET | `/interviews/:id` | The interview with job skills, company notes, messages and rounds |
| POST | `/interviews/preps` | Also takes `interviewId`, `mode` (`practice`, `mock`) and `difficulty` |
| POST | `/interviews/preps/:id/answers` | Returns `rubric`, `score`, `keyPoints`, `attempt`; earlier tries are kept |
| POST | `/interviews/preps/:id/finish` | Closes a round and returns its summary |

`GET /interviews/preps` now returns a summary per round instead of its questions and answers.

<!-- generated by docs/generate.mjs: do not edit below -->

## Endpoints

### Accounts

_modules/accounts/accounts.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/accounts/accounts` | session |
| `GET` | `/accounts` | session |
| `POST` | `/accounts/:id/revoke` | session |
| `POST` | `/accounts/:id/test` | session |

### Agents

_modules/agents/agents.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/agents/agents` | session |
| `GET` | `/agents` | session |
| `GET` | `/agents/runs` | session |
| `GET` | `/agents/runs/export` | session |
| `GET` | `/agents/sharing` | session |
| `POST` | `/agents/check-routing` | session |
| `POST` | `/agents/chat` | session |
| `GET` | `/agents/conversations` | session |
| `GET` | `/agents/conversations/:id` | session |
| `DELETE` | `/agents/conversations/:id` | session |

### Ai

_modules/ai/ai-controller.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/ai/ai` | session |
| `GET` | `/ai` | session |
| `PUT` | `/ai/key` | session |
| `DELETE` | `/ai/key` | session |
| `PUT` | `/ai` | session |
| `POST` | `/ai/continue` | session |
| `POST` | `/ai/test` | session |
| `GET` | `/ai/models` | session |
| `POST` | `/ai/models/refresh` | session |
| `POST` | `/ai/models/test` | session |
| `GET` | `/ai/tasks` | session |
| `GET` | `/ai/quota` | session |
| `GET` | `/ai/use` | session |
| `GET` | `/ai/health` | session |

### Settings

_modules/ai/ai.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/settings/settings` | session |
| `GET` | `/settings` | session |
| `PUT` | `/settings/ai` | session |
| `PUT` | `/settings/notifications` | session |
| `GET` | `/settings/safety` | session |
| `PUT` | `/settings/safety` | session |
| `PUT` | `/settings/onboarding` | session |
| `POST` | `/settings/ai/providers` | session |
| `PUT` | `/settings/ai/providers/:id` | session |
| `DELETE` | `/settings/ai/providers/:id` | session |
| `POST` | `/settings/ai/providers/:id/test` | session |
| `GET` | `/settings/ai/hardware` | session |
| `GET` | `/settings/ai/usage` | session |

### Analytics

_modules/analytics/analytics.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/dashboard` | session |
| `GET` | `/dashboard/briefing` | session, or a token with `read` |
| `GET` | `/analytics` | session |
| `GET` | `/analytics/growth` | session |
| `GET` | `/analytics/freelance` | session |
| `GET` | `/reports/career` | session |
| `GET` | `/reports/career/export` | session |
| `GET` | `/reports/preview` | session, or a token with `read` |
| `GET` | `/reports` | session, or a token with `read` |

### Applications

_modules/applications/applications.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/applications/applications` | session |
| `GET` | `/applications` | session, or a token with `read` |
| `GET` | `/applications/board` | session |
| `GET` | `/applications/calendar` | session |
| `GET` | `/applications/follow-ups` | session, or a token with `read` |
| `POST` | `/applications` | session |
| `POST` | `/applications/from-job/:jobId` | session, or a token with `prepare` |
| `POST` | `/applications/reorder` | session |
| `GET` | `/applications/:id` | session, or a token with `read` |
| `GET` | `/applications/:id/versions/:version` | session |
| `GET` | `/applications/:id/quality` | session |
| `POST` | `/applications/:id/quality` | session |
| `GET` | `/applications/:id/apply-kit` | session |
| `PATCH` | `/applications/:id` | session, or a token with `prepare` |
| `POST` | `/applications/:id/status` | session, or a token with `prepare` |
| `POST` | `/applications/:id/notes` | session, or a token with `prepare` |
| `DELETE` | `/applications/:id` | session |

### Apply

_modules/apply/apply.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/apply/sessions/apply/sessions` | session |
| `GET` | `/apply/sessions` | session |
| `POST` | `/apply/sessions` | session, or a token with `prepare` |
| `GET` | `/apply/sessions/:id` | session, or a token with `read` |
| `POST` | `/apply/sessions/:id/refresh` | session, or a token with `prepare` |
| `POST` | `/apply/sessions/:id/resume` | session, or a token with `prepare` |
| `POST` | `/apply/sessions/:id/documents` | session, or a token with `prepare` |
| `PUT` | `/apply/sessions/:id/answers` | session |
| `POST` | `/apply/sessions/:id/message` | session, or a token with `prepare` |
| `POST` | `/apply/sessions/:id/validate` | session, or a token with `prepare` |
| `POST` | `/apply/sessions/:id/acknowledge-duplicate` | session |
| `POST` | `/apply/sessions/:id/prepare` | session, or a token with `prepare` |
| `POST` | `/apply/sessions/:id/confirm` | session |
| `GET` | `/apply/sessions/:id/composer` | session |
| `PUT` | `/apply/sessions/:id/channel` | session |
| `POST` | `/apply/sessions/:id/checklist` | session |
| `POST` | `/apply/sessions/:id/checklist/tick` | session |
| `POST` | `/apply/sessions/:id/write` | session |
| `PUT` | `/apply/sessions/:id/draft` | session |
| `POST` | `/apply/sessions/:id/email` | session |
| `POST` | `/apply/sessions/:id/sent` | session |
| `POST` | `/apply/sessions/:id/abandon` | session |

### JobStatus

_modules/apply/apply.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/job-status/job-status` | session |
| `POST` | `/job-status/:jobId/verify` | session, or a token with `read` |
| `GET` | `/job-status/:jobId/method` | session, or a token with `read` |

### Approvals

_modules/approvals/approvals.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/approvals/approvals` | session |
| `GET` | `/approvals` | session |
| `GET` | `/approvals/:id` | session, or a token with `read` |
| `POST` | `/approvals/:id/decision` | session |

### AccessToken

_modules/auth/auth.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/mcp-tokens/mcp-tokens` | session |
| `GET` | `/mcp-tokens` | session |
| `POST` | `/mcp-tokens` | session |
| `DELETE` | `/mcp-tokens/:id` | session |

### Auth

_modules/auth/auth.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/auth/auth` | session |
| `GET` | `/auth/status` | public |
| `POST` | `/auth/register` | public |
| `POST` | `/auth/login` | public |
| `POST` | `/auth/logout` | session |
| `GET` | `/auth/me` | session |
| `PUT` | `/auth/lock` | session |
| `POST` | `/auth/active` | session |
| `POST` | `/auth/idle` | session |
| `POST` | `/auth/lock` | session |
| `POST` | `/auth/unlock` | session |
| `POST` | `/auth/change-password` | session |
| `GET` | `/auth/sessions` | session |
| `DELETE` | `/auth/sessions/:id` | session |

### Automation

_modules/automation/automation.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/automation/automation` | session |
| `GET` | `/automation/research` | session |
| `PUT` | `/automation/research` | session |
| `GET` | `/automation/rules` | session |
| `POST` | `/automation/rules` | session |
| `PATCH` | `/automation/rules/:id` | session |
| `DELETE` | `/automation/rules/:id` | session |
| `POST` | `/automation/rules/:id/run` | session |
| `GET` | `/automation/capture` | session |
| `PUT` | `/automation/capture` | session |
| `GET` | `/automation/runs` | session |
| `GET` | `/automation/scan` | session |
| `PUT` | `/automation/scan` | session |
| `POST` | `/automation/scan/run` | session |
| `GET` | `/automation/status` | session |
| `GET` | `/automation/time-zone` | session |
| `PUT` | `/automation/time-zone` | session |

### DataCare

_modules/backup/data-care.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/backup` | session |
| `PUT` | `/backup` | session |
| `PUT` | `/backup/password` | session |
| `POST` | `/backup/run` | session |
| `POST` | `/backup/upload` | session |
| `GET` | `/backup/:name/file` | session |
| `POST` | `/backup/:name/check` | session |
| `POST` | `/backup/:name/restore` | session |
| `DELETE` | `/backup/:name` | session |
| `GET` | `/retention` | session |
| `GET` | `/retention/preview` | session |
| `PUT` | `/retention` | session |

### Communications

_modules/communications/communications.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/communications` | session, or a token with `read` |
| `GET` | `/email/messages` | session |
| `PATCH` | `/email/messages/:id` | session |

### Companies

_modules/companies/companies.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/companies/companies` | session |
| `GET` | `/companies` | session |
| `GET` | `/companies/suggestions` | session |
| `GET` | `/companies/compare` | session |
| `POST` | `/companies` | session |
| `GET` | `/companies/:id` | session |
| `PATCH` | `/companies/:id` | session |
| `POST` | `/companies/:id/stage` | session |
| `POST` | `/companies/:id/research` | session |
| `DELETE` | `/companies/:id/research/:noteId` | session |
| `DELETE` | `/companies/:id` | session |

### CompanyResearch

_modules/companies/research.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/companies/:id/companies/:id` | session |
| `POST` | `/companies/:id/research/run` | session |
| `POST` | `/companies/:id/findings` | session |
| `POST` | `/companies/:id/brief` | session |

### Documents

_modules/documents/documents.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/application-documents/application-documents` | session |
| `POST` | `/application-documents/tailored-resume` | session, or a token with `prepare` |
| `POST` | `/application-documents/cover-letter` | session, or a token with `prepare` |
| `POST` | `/application-documents/answers` | session, or a token with `prepare` |
| `GET` | `/application-documents` | session, or a token with `read` |
| `GET` | `/application-documents/:id` | session, or a token with `read` |
| `PUT` | `/application-documents/:id` | session |
| `POST` | `/application-documents/:id/rewrite` | session |
| `POST` | `/application-documents/:id/copy` | session |
| `POST` | `/application-documents/:id/approve` | session |
| `GET` | `/application-documents/:id/export` | session |
| `DELETE` | `/application-documents/:id` | session |

### Library

_modules/documents/library.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/library/library` | session |
| `GET` | `/library` | session, or a token with `read` |
| `GET` | `/library/:kind/:id` | session, or a token with `read` |

### Email

_modules/email/email.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/email/email` | session |
| `GET` | `/email/status` | session, or a token with `read` |
| `POST` | `/email/gmail/connect` | session |
| `POST` | `/email/gmail/reading` | session |
| `POST` | `/email/gmail/check-replies` | session |
| `GET` | `/email/gmail/callback` | session |
| `POST` | `/email/gmail/disconnect` | session |
| `POST` | `/email/preview` | session |
| `POST` | `/email/pending/:approvalId` | session |
| `POST` | `/email/schedule` | session |
| `POST` | `/email/schedule/confirm` | session |
| `GET` | `/email/scheduled` | session |
| `DELETE` | `/email/scheduled/:id` | session |
| `POST` | `/email/send` | session, or a token with `send_approved` |

### Evidence

_modules/evidence/evidence.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/evidence/evidence` | session |
| `GET` | `/evidence/achievements` | session |
| `POST` | `/evidence/achievements` | session |
| `GET` | `/evidence/achievements/:id` | session |
| `PATCH` | `/evidence/achievements/:id` | session |
| `POST` | `/evidence/achievements/:id/ready` | session |
| `DELETE` | `/evidence/achievements/:id` | session |
| `POST` | `/evidence/assist` | session |
| `POST` | `/evidence/line` | session |
| `POST` | `/evidence/achievements/:id/line` | session |
| `GET` | `/evidence/skills` | session |
| `GET` | `/evidence/timeline` | session |
| `GET` | `/evidence/timeline/export` | session |
| `GET` | `/evidence/options` | session |

### ClientWork

_modules/freelance/business.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/freelance/freelance` | session |
| `GET` | `/freelance/business` | session, or a token with `read` |
| `POST` | `/freelance/brief/analyse` | session |
| `POST` | `/freelance/projects` | session |
| `GET` | `/freelance/projects/:id` | session, or a token with `read` |
| `PATCH` | `/freelance/projects/:id` | session |
| `DELETE` | `/freelance/projects/:id` | session |
| `POST` | `/freelance/projects/:id/log` | session, or a token with `prepare` |
| `DELETE` | `/freelance/projects/:id/log/:kind/:entry` | session |
| `POST` | `/freelance/projects/:id/scope/suggest` | session |
| `POST` | `/freelance/projects/:id/scope/agreed` | session |
| `GET` | `/freelance/projects/:id/scope/export` | session |
| `POST` | `/freelance/invoices` | session |
| `PATCH` | `/freelance/invoices/:id` | session |
| `POST` | `/freelance/invoices/:id/sent` | session |
| `POST` | `/freelance/invoices/:id/cancel` | session |
| `DELETE` | `/freelance/invoices/:id` | session |
| `POST` | `/freelance/invoices/:id/payments` | session |
| `DELETE` | `/freelance/invoices/:id/payments/:payment` | session |
| `GET` | `/freelance/invoices/:id/export` | session |

### Freelance

_modules/freelance/freelance.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/freelance/freelance` | session |
| `GET` | `/freelance` | session, or a token with `read` |
| `GET` | `/freelance/upwork` | session |
| `POST` | `/freelance` | session |
| `GET` | `/freelance/:id` | session, or a token with `read` |
| `PATCH` | `/freelance/:id` | session |
| `POST` | `/freelance/:id/proposal` | session |
| `POST` | `/freelance/:id/check` | session |
| `GET` | `/freelance/:id/proposal/compare` | session |
| `GET` | `/freelance/:id/proposal/export` | session |
| `POST` | `/freelance/:id/plan/suggest` | session |
| `POST` | `/freelance/:id/proposal/send` | session |
| `POST` | `/freelance/:id/mark-sent` | session |
| `DELETE` | `/freelance/:id` | session |

### Github

_modules/github/github.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/github/github` | session |
| `GET` | `/github/status` | session, or a token with `read` |
| `PUT` | `/github/settings` | session |
| `POST` | `/github/sync` | session |
| `GET` | `/github/repos` | session, or a token with `read` |
| `POST` | `/github/repos/:id/include` | session |
| `GET` | `/github/gaps` | session |

### Growth

_modules/growth/growth.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/growth/growth` | session |
| `GET` | `/growth/goals` | session, or a token with `read` |
| `GET` | `/growth/goals/:id` | session |
| `POST` | `/growth/goals` | session |
| `PATCH` | `/growth/goals/:id` | session |
| `POST` | `/growth/goals/:id/status` | session |
| `POST` | `/growth/goals/:id/reviews` | session |
| `POST` | `/growth/goals/:id/tick` | session |
| `DELETE` | `/growth/goals/:id` | session |
| `GET` | `/growth/plan` | session, or a token with `read` |
| `GET` | `/growth/plan/export` | session |
| `POST` | `/growth/plan/roadmap` | session |
| `GET` | `/growth/learning` | session, or a token with `read` |
| `GET` | `/growth/learning/suggest` | session, or a token with `read` |
| `POST` | `/growth/learning/plan` | session |
| `POST` | `/growth/learning/order` | session |
| `POST` | `/growth/learning` | session |
| `PATCH` | `/growth/learning/:id` | session |
| `DELETE` | `/growth/learning/:id` | session |
| `POST` | `/growth/learning/:id/sessions` | session |
| `POST` | `/growth/learning/:id/revision` | session |
| `POST` | `/growth/learning/:id/skills` | session |
| `GET` | `/growth/certificates` | session, or a token with `read` |

### Home

_modules/home/home.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/home/home` | session |
| `GET` | `/home/nav` | session |
| `GET` | `/home/today` | session |
| `POST` | `/home/done` | session |

### Inbox

_modules/inbox/inbox.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/inbox/inbox` | session |
| `GET` | `/inbox` | session |
| `GET` | `/inbox/thread` | session |
| `POST` | `/inbox/draft` | session |
| `POST` | `/inbox/send` | session |
| `POST` | `/inbox/sent` | session |
| `POST` | `/inbox/received` | session |
| `POST` | `/inbox/settle` | session |

### Interviews

_modules/interviews/interviews.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/interviews/interviews` | session |
| `GET` | `/interviews` | session |
| `GET` | `/interviews/topics` | session |
| `GET` | `/interviews/weak-areas` | session |
| `GET` | `/interviews/preps` | session |
| `POST` | `/interviews/preps` | session |
| `GET` | `/interviews/preps/:id` | session |
| `POST` | `/interviews/preps/:id/finish` | session |
| `DELETE` | `/interviews/preps/:id` | session |
| `POST` | `/interviews/preps/:id/answers` | session |
| `GET` | `/interviews/:id/calendar` | session |
| `GET` | `/interviews/:id` | session |
| `POST` | `/interviews` | session |
| `PATCH` | `/interviews/:id` | session |
| `DELETE` | `/interviews/:id` | session |

### JobSources

_modules/job-sources/job-sources.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/job-sources/job-sources` | session |
| `GET` | `/job-sources` | session |
| `POST` | `/job-sources/custom` | session |
| `POST` | `/job-sources/custom/preview` | session |
| `DELETE` | `/job-sources/custom/:key` | session |
| `GET` | `/job-sources/board-suggestions` | session |
| `POST` | `/job-sources/follow-board` | session |
| `GET` | `/job-sources/search-links` | session |
| `POST` | `/job-sources/enable-free` | session |
| `PUT` | `/job-sources/:key` | session |
| `POST` | `/job-sources/:key/health` | session |

### JobSearch

_modules/job-sources/job-sources.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/job-search/job-search` | session |
| `POST` | `/job-search/run` | session |
| `POST` | `/job-search/run-incremental` | session |
| `GET` | `/job-search/history` | session |

### Jobs

_modules/jobs/jobs.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/jobs/jobs` | session |
| `GET` | `/jobs` | session, or a token with `read` |
| `GET` | `/jobs/stats` | session, or a token with `read` |
| `POST` | `/jobs/bulk` | session |
| `GET` | `/jobs/leads` | session |
| `GET` | `/jobs/searches` | session |
| `POST` | `/jobs/searches` | session |
| `POST` | `/jobs/searches/:id/open` | session |
| `DELETE` | `/jobs/searches/:id` | session |
| `POST` | `/jobs/import` | session, or a token with `prepare` |
| `POST` | `/jobs/import-url/preview` | session, or a token with `prepare` |
| `POST` | `/jobs/hiring-post/parse` | session |
| `GET` | `/jobs/location-settings` | session, or a token with `read` |
| `PUT` | `/jobs/location-settings` | session |
| `POST` | `/jobs/expiry-check` | session |
| `GET` | `/jobs/:id` | session, or a token with `read` |
| `GET` | `/jobs/:id/sources` | session, or a token with `read` |
| `POST` | `/jobs/:id/merge` | session |
| `POST` | `/jobs/:id/split` | session |
| `POST` | `/jobs/:id/report` | session |
| `POST` | `/jobs/:id/correct` | session |
| `POST` | `/jobs/:id/correct/undo` | session |
| `PATCH` | `/jobs/:id` | session |
| `DELETE` | `/jobs/:id` | session |

### Journal

_modules/journal/journal.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/journal/journal` | session |
| `GET` | `/journal/draft` | session |
| `PUT` | `/journal/draft` | session |
| `POST` | `/journal/day` | session |
| `GET` | `/journal/talking-points` | session |
| `GET` | `/journal/week` | session |
| `GET` | `/journal/actions` | session |
| `GET` | `/journal/meetings` | session |
| `POST` | `/journal/meetings` | session, or a token with `prepare` |
| `POST` | `/journal/meetings/parse` | session |
| `PATCH` | `/journal/meetings/:id` | session |
| `POST` | `/journal/meetings/:id/actions/:actionId` | session |
| `DELETE` | `/journal/meetings/:id` | session |
| `GET` | `/journal/reviews` | session |
| `POST` | `/journal/reviews` | session |
| `GET` | `/journal/reviews/:id` | session |
| `POST` | `/journal/reviews/:id/wording` | session |
| `GET` | `/journal/reviews/:id/export` | session |
| `PATCH` | `/journal/reviews/:id` | session |
| `DELETE` | `/journal/reviews/:id` | session |
| `GET` | `/journal/promotion` | session |
| `PUT` | `/journal/promotion` | session |
| `GET` | `/journal` | session |
| `POST` | `/journal` | session, or a token with `prepare` |
| `PATCH` | `/journal/:id` | session |
| `POST` | `/journal/:id/achievement` | session |
| `DELETE` | `/journal/:id` | session |

### Knowledge

_modules/knowledge/knowledge.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/knowledge/knowledge` | session |
| `GET` | `/knowledge/stats` | session |
| `GET` | `/knowledge/sources` | session |
| `PUT` | `/knowledge/sources` | session |
| `POST` | `/knowledge/reindex` | session |
| `POST` | `/knowledge/search` | session |

### Matching

_modules/matching/matching.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/job-matches/job-matches` | session |
| `GET` | `/job-matches` | session, or a token with `read` |
| `GET` | `/job-matches/distribution` | session |
| `GET` | `/job-matches/skill-gaps` | session, or a token with `read` |
| `POST` | `/job-matches/recompute` | session, or a token with `prepare` |
| `GET` | `/job-matches/:jobId` | session, or a token with `read` |
| `GET` | `/job-matches/:jobId/insights` | session, or a token with `read` |
| `POST` | `/job-matches/:jobId/explain` | session, or a token with `prepare` |
| `POST` | `/job-matches/:jobId/refine` | session |

### Mcp

_modules/mcp/mcp.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/mcp/mcp` | session |
| `GET` | `/mcp/catalog` | session |
| `GET` | `/mcp/servers` | session |
| `POST` | `/mcp/servers` | session |
| `GET` | `/mcp/servers/:id` | session |
| `POST` | `/mcp/servers/:id/connect` | session |
| `POST` | `/mcp/servers/:id/health` | session |
| `POST` | `/mcp/servers/:id/test` | session |
| `POST` | `/mcp/servers/:id/disconnect` | session |
| `DELETE` | `/mcp/servers/:id` | session |
| `PATCH` | `/mcp/servers/:id/tools/:name` | session |
| `POST` | `/mcp/servers/:id/tools/:name/call` | session |
| `GET` | `/mcp/logs` | session |
| `GET` | `/mcp/oauth/callback` | session |

### Outreach

_modules/messages/messages.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/outreach/outreach` | session |
| `POST` | `/outreach/bulk` | session |
| `GET` | `/outreach` | session |
| `POST` | `/outreach/generate` | session |
| `PATCH` | `/outreach/:id` | session |
| `POST` | `/outreach/:id/mark-sent` | session |
| `DELETE` | `/outreach/:id` | session |

### Messages

_modules/messages/messages.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/messages/messages` | session |
| `GET` | `/messages/types` | session, or a token with `read` |
| `POST` | `/messages/compose` | session, or a token with `prepare` |
| `POST` | `/messages/check` | session, or a token with `prepare` |
| `POST` | `/messages/drafts` | session, or a token with `prepare` |
| `POST` | `/messages/drafts/:id/send-email` | session, or a token with `prepare` |

### Notifications

_modules/notifications/notifications.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/notifications/notifications` | session |
| `GET` | `/notifications` | session, or a token with `read` |
| `POST` | `/notifications` | session, or a token with `prepare` |
| `GET` | `/notifications/poll` | session |
| `POST` | `/notifications/:id/read` | session |
| `POST` | `/notifications/read-all` | session |

### Portfolio

_modules/portfolio/portfolio.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/portfolio/portfolio` | session |
| `GET` | `/portfolio/items` | session, or a token with `read` |
| `GET` | `/portfolio/items/:id` | session, or a token with `read` |
| `POST` | `/portfolio/items` | session, or a token with `prepare` |
| `PATCH` | `/portfolio/items/:id` | session, or a token with `prepare` |
| `POST` | `/portfolio/items/:id/review` | session |
| `DELETE` | `/portfolio/items/:id` | session |
| `GET` | `/portfolio/overview` | session |
| `PUT` | `/portfolio/use` | session |
| `GET` | `/portfolio/health` | session, or a token with `read` |
| `GET` | `/portfolio/for-job/:jobId` | session, or a token with `read` |
| `GET` | `/portfolio/settings` | session |
| `PUT` | `/portfolio/settings` | session |
| `GET` | `/portfolio/target` | session |
| `POST` | `/portfolio/publish` | session, or a token with `prepare` |
| `POST` | `/portfolio/publish/execute` | session |
| `POST` | `/portfolio/refresh` | session |

### Presence

_modules/portfolio/presence.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/presence/presence` | session |
| `GET` | `/presence` | session, or a token with `read` |
| `GET` | `/presence/studio/:type` | session, or a token with `read` |
| `PUT` | `/presence/studio/:type/current` | session |
| `POST` | `/presence/studio/github_profile/read` | session |
| `GET` | `/presence/subjects` | session |
| `POST` | `/presence` | session, or a token with `prepare` |
| `GET` | `/presence/:id` | session, or a token with `read` |
| `PATCH` | `/presence/:id` | session |
| `POST` | `/presence/:id/redraft` | session |
| `POST` | `/presence/:id/restore` | session |
| `POST` | `/presence/:id/approve` | session |
| `POST` | `/presence/:id/published` | session |
| `GET` | `/presence/:id/export` | session |
| `DELETE` | `/presence/:id` | session |

### GmailAlerts

_modules/posts/alerts.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/email/gmail/alerts/email/gmail/alerts` | session |
| `GET` | `/email/gmail/alerts` | session, or a token with `read` |
| `PUT` | `/email/gmail/alerts` | session |
| `POST` | `/email/gmail/alerts/run` | session |

### Capture

_modules/posts/capture.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/capture/capture` | session |
| `GET` | `/capture/check` | session, or a token with `capture` |
| `POST` | `/capture` | session, or a token with `capture` |
| `GET` | `/capture/keys` | session |
| `POST` | `/capture/keys` | session |
| `DELETE` | `/capture/keys/:id` | session |

### Posts

_modules/posts/posts.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/posts/posts` | session |
| `GET` | `/posts` | session, or a token with `read` |
| `POST` | `/posts` | session, or a token with `prepare` |
| `POST` | `/posts/file` | session |
| `GET` | `/posts/:id` | session, or a token with `read` |
| `PATCH` | `/posts/:id` | session |
| `POST` | `/posts/:id/accept` | session |
| `POST` | `/posts/:id/dismiss` | session |
| `POST` | `/posts/:id/reread` | session |

### Profile

_modules/profile/profile.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/profile/profile` | session |
| `GET` | `/profile` | session, or a token with `read` |
| `PUT` | `/profile` | session |
| `GET` | `/profile/skill-groups` | session, or a token with `read` |
| `GET` | `/profile/completeness` | session |
| `GET` | `/profile/summary` | session, or a token with `read` |
| `GET` | `/profile/items` | session, or a token with `read` |
| `GET` | `/profile/items/:id/fields` | session |
| `POST` | `/profile/items` | session |
| `PATCH` | `/profile/items/:id` | session |
| `DELETE` | `/profile/items/:id` | session |
| `POST` | `/profile/items/verify` | session |
| `POST` | `/profile/items/reorder` | session |

### ContactMerge

_modules/recruiters/merge.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/contacts/contacts` | session |
| `GET` | `/contacts/duplicates` | session |
| `POST` | `/contacts/apart` | session |
| `GET` | `/contacts/merge-preview` | session |
| `POST` | `/contacts/merges/:id/undo` | session |
| `GET` | `/contacts/:id/merges` | session |
| `POST` | `/contacts/:id/merge` | session |

### Recruiters

_modules/recruiters/recruiters.ts_. Also under `/recruiters`.

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/contacts/contacts` | session |
| `ANY` | `/contacts/recruiters` | session |
| `GET` | `/contacts` | session |
| `GET` | `/contacts/summary` | session |
| `GET` | `/contacts/follow-ups` | session |
| `POST` | `/contacts/check-duplicates` | session |
| `POST` | `/contacts` | session |
| `POST` | `/contacts/from-job/:id` | session |
| `GET` | `/contacts/:id` | session |
| `PATCH` | `/contacts/:id` | session |
| `POST` | `/contacts/:id/communications` | session |
| `DELETE` | `/contacts/:id` | session |

### Research

_modules/research/research.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/research/research` | session |
| `POST` | `/research/plan` | session |
| `POST` | `/research` | session |
| `GET` | `/research` | session |
| `GET` | `/research/saved` | session |
| `PATCH` | `/research/saved/:id` | session |
| `DELETE` | `/research/saved/:id` | session |
| `GET` | `/research/:id` | session |
| `GET` | `/research/:id/results` | session |
| `GET` | `/research/:id/events` | session |
| `GET` | `/research/:id/stream` | session |
| `POST` | `/research/:id/cancel` | session |
| `POST` | `/research/:id/continue` | session |
| `POST` | `/research/:id/save` | session |
| `DELETE` | `/research/:id` | session |

### ResumeChecks

_modules/resume/checks.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `POST` | `/resumes/:id/check` | session |
| `GET` | `/resumes/:id/check` | session |
| `GET` | `/resume-checks` | session |
| `POST` | `/resume-checks/file` | session |
| `GET` | `/resume-checks/:id` | session |
| `PATCH` | `/resume-checks/:id/issues/:key` | session |
| `DELETE` | `/resume-checks/:id` | session |

### ResumeConnections

_modules/resume/connections.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/jobs/:id/recommended-resume` | session, or a token with `read` |
| `GET` | `/resumes/sent` | session |
| `GET` | `/resumes/:id/sent` | session |

### ResumeExports

_modules/resume/exports.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `POST` | `/resumes/:id/exports` | session |
| `GET` | `/resume-exports` | session |
| `GET` | `/resume-exports/:id` | session |
| `POST` | `/resume-exports/:id/retry` | session |
| `GET` | `/resume-exports/:id/file` | session |

### ResumeFiles

_modules/resume/files.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/resume-templates` | session |
| `GET` | `/resumes/:id/preview.pdf` | session |
| `GET` | `/resumes/:id/page.png` | session |
| `POST` | `/profile/photo` | session |
| `DELETE` | `/profile/photo` | session |
| `GET` | `/profile/pictures/:key` | session |
| `POST` | `/profile/items/:id/picture` | session |
| `DELETE` | `/profile/items/:id/picture` | session |

### Resume

_modules/resume/resume.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/resumes/resumes` | session |
| `POST` | `/resumes/upload` | session |
| `GET` | `/resumes` | session, or a token with `read` |
| `GET` | `/resumes/claims` | session |
| `GET` | `/resumes/studio` | session |
| `POST` | `/resumes/versions` | session |
| `POST` | `/resumes/versions/from-profile` | session |
| `GET` | `/resumes/versions/:a/compare/:b` | session |
| `PUT` | `/resumes/versions/:id` | session |
| `POST` | `/resumes/versions/:id/approve` | session |
| `POST` | `/resumes/versions/:id/default` | session |
| `GET` | `/resumes/:id/review` | session |
| `GET` | `/resumes/versions/:id/preview` | session |
| `GET` | `/resumes/versions/:id/export` | session |
| `GET` | `/resumes/:id` | session, or a token with `read` |
| `GET` | `/resumes/:id/file` | session |
| `POST` | `/resumes` | session |
| `PATCH` | `/resumes/:id` | session |
| `PATCH` | `/resumes/:id/sections` | session |
| `POST` | `/resumes/:id/sections/reorder` | session |
| `POST` | `/resumes/:id/entries` | session |
| `PATCH` | `/resumes/:id/entries/:item` | session |
| `PATCH` | `/resumes/:id/person` | session |
| `POST` | `/resumes/:id/duplicate` | session |
| `POST` | `/resumes/:id/archive` | session |
| `POST` | `/resumes/:id/approve` | session |
| `GET` | `/resumes/:id/versions` | session |
| `GET` | `/resumes/:id/open` | session |
| `POST` | `/resumes/:id/versions/:n/restore` | session |
| `POST` | `/resumes/:id/states/:state/restore` | session |
| `GET` | `/resumes/:id/profile-changes` | session |
| `POST` | `/resumes/:id/profile-changes` | session |
| `GET` | `/resumes/:id/import` | session |
| `POST` | `/resumes/:id/import/compare` | session |
| `POST` | `/resumes/:id/import` | session |
| `DELETE` | `/resumes/:id` | session |

### ResumeSuggestions

_modules/resume/suggestions.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `POST` | `/resumes/:id/suggestions` | session |
| `GET` | `/resumes/:id/suggestions` | session |
| `PATCH` | `/resume-suggestions/:id` | session |

### ResumeTailoring

_modules/resume/tailoring.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/resumes/resumes` | session |
| `POST` | `/resumes/:id/tailor` | session |
| `GET` | `/resumes/:id/tailoring` | session |

### SkillIntelligence

_modules/skills/skills.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/skill-intelligence/skill-intelligence` | session |
| `GET` | `/skill-intelligence/roles` | session, or a token with `read` |
| `GET` | `/skill-intelligence/gap` | session, or a token with `read` |
| `GET` | `/skill-intelligence/matrix` | session, or a token with `read` |
| `GET` | `/skill-intelligence/found` | session |
| `GET` | `/skill-intelligence/rising` | session, or a token with `read` |

### CareerDocuments

_modules/system/system.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/career-documents/career-documents` | session |
| `POST` | `/career-documents` | session |
| `GET` | `/career-documents` | session |
| `PATCH` | `/career-documents/:id` | session |
| `POST` | `/career-documents/:id/versions` | session |
| `GET` | `/career-documents/:id/file` | session |
| `DELETE` | `/career-documents/:id` | session |

### System

_modules/system/system.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/` | session |
| `GET` | `/health` | public |
| `GET` | `/audit-logs` | session |
| `GET` | `/data/export` | session |
| `GET` | `/data/export.zip` | session |
| `POST` | `/data/delete` | session |

### Templates

_modules/templates/templates.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `ANY` | `/templates/templates` | session |
| `GET` | `/templates` | session |
| `POST` | `/templates` | session |
| `PATCH` | `/templates/:id` | session |
| `DELETE` | `/templates/:id` | session |
| `POST` | `/templates/:key/fill` | session |
