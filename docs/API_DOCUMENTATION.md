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
| `POST /data/delete` | Requires body `{ "confirm": "DELETE" }`. |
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

## Endpoints

### Agents  
_modules/agents/agents.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/agents` | session |
| `GET` | `/agents/runs?agent=&status=&page=` | session |
| `POST` | `/agents/check-routing` | session |
| `POST` | `/agents/chat` | session |
| `GET` | `/agents/conversations` | session |
| `GET` | `/agents/conversations/:id` | session |
| `DELETE` | `/agents/conversations/:id` | session |

### Settings  
_modules/ai/ai.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/settings` | session |
| `PUT` | `/settings/ai` | session |
| `PUT` | `/settings/notifications` | session |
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
| `GET` | `/dashboard` | session |
| `GET` | `/analytics` | session |
| `GET` | `/reports/preview` | session |
| `GET` | `/reports` | session |

### Applications  
_modules/applications/applications.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/applications` | session |
| `GET` | `/applications/board` | session |
| `GET` | `/applications/calendar` | session |
| `GET` | `/applications/follow-ups` | session |
| `POST` | `/applications` | session |
| `POST` | `/applications/from-job/:jobId` | session |
| `POST` | `/applications/reorder` | session |
| `GET` | `/applications/:id` | session |
| `GET` | `/applications/:id/quality` | session |
| `POST` | `/applications/:id/quality` | session |
| `GET` | `/applications/:id/apply-kit` | session |
| `PATCH` | `/applications/:id` | session |
| `POST` | `/applications/:id/status` | session |
| `POST` | `/applications/:id/notes` | session |
| `DELETE` | `/applications/:id` | session |

### Auth  
_modules/auth/auth.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/auth/status` | public |
| `POST` | `/auth/register` | public |
| `POST` | `/auth/login` | public |
| `POST` | `/auth/logout` | session |
| `GET` | `/auth/me` | session |
| `POST` | `/auth/change-password` | session |
| `GET` | `/auth/sessions` | session |
| `DELETE` | `/auth/sessions/:id` | session |

### Automation  
_modules/automation/automation.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/automation/rules` | session |
| `POST` | `/automation/rules` | session |
| `PATCH` | `/automation/rules/:id` | session |
| `DELETE` | `/automation/rules/:id` | session |
| `POST` | `/automation/rules/:id/run` | session |
| `GET` | `/automation/runs` | session |
| `GET` | `/automation/status` | session |

### Documents  
_modules/documents/documents.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/application-documents/tailored-resume` | session |
| `POST` | `/application-documents/cover-letter` | session |
| `POST` | `/application-documents/answers` | session |
| `GET` | `/application-documents` | session |
| `GET` | `/application-documents/:id` | session |
| `PUT` | `/application-documents/:id` | session |
| `POST` | `/application-documents/:id/approve` | session |
| `GET` | `/application-documents/:id/export` | session |
| `DELETE` | `/application-documents/:id` | session |

### Email  
_modules/email/email.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/email/status` | session |
| `POST` | `/email/gmail/connect` | session |
| `GET` | `/email/gmail/callback` | session |
| `POST` | `/email/gmail/disconnect` | session |
| `POST` | `/email/preview` | session |
| `POST` | `/email/send` | session |
| `GET` | `/email/messages` | session |

### Github  
_modules/github/github.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/github/status` | session |
| `PUT` | `/github/settings` | session |
| `POST` | `/github/sync` | session |
| `GET` | `/github/repos` | session |
| `POST` | `/github/repos/:id/include` | session |
| `GET` | `/github/gaps` | session |

### Interviews  
_modules/interviews/interviews.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/interviews` | session |
| `GET` | `/interviews/topics` | session |
| `GET` | `/interviews/weak-areas` | session |
| `GET` | `/interviews/preps` | session |
| `POST` | `/interviews/preps` | session |
| `GET` | `/interviews/preps/:id` | session |
| `POST` | `/interviews/preps/:id/answers` | session |
| `POST` | `/interviews` | session |
| `PATCH` | `/interviews/:id` | session |
| `DELETE` | `/interviews/:id` | session |

### JobSources  
_modules/job-sources/job-sources.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/job-sources` | session |
| `GET` | `/job-sources/search-links` | session |
| `PUT` | `/job-sources/:key` | session |
| `POST` | `/job-sources/:key/health` | session |

### JobSearch  
_modules/job-sources/job-sources.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/job-search/run` | session |
| `GET` | `/job-search/history` | session |

### Jobs  
_modules/jobs/jobs.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/jobs` | session |
| `GET` | `/jobs/stats` | session |
| `POST` | `/jobs/import` | session |
| `POST` | `/jobs/import-url/preview` | session |
| `POST` | `/jobs/hiring-post/parse` | session |
| `POST` | `/jobs/expiry-check` | session |
| `GET` | `/jobs/:id` | session |
| `PATCH` | `/jobs/:id` | session |
| `DELETE` | `/jobs/:id` | session |

### Knowledge  
_modules/knowledge/knowledge.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/knowledge/stats` | session |
| `GET` | `/knowledge/sources` | session |
| `PUT` | `/knowledge/sources` | session |
| `POST` | `/knowledge/reindex` | session |
| `POST` | `/knowledge/search` | session |

### Matching  
_modules/matching/matching.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/job-matches` | session |
| `GET` | `/job-matches/distribution` | session |
| `GET` | `/job-matches/skill-gaps` | session |
| `POST` | `/job-matches/recompute` | session |
| `GET` | `/job-matches/:jobId` | session |
| `GET` | `/job-matches/:jobId/insights` | session |
| `POST` | `/job-matches/:jobId/explain` | session |
| `POST` | `/job-matches/:jobId/refine` | session |

### Notifications  
_modules/notifications/notifications.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/notifications` | session |
| `GET` | `/notifications/poll` | session |
| `POST` | `/notifications/:id/read` | session |
| `POST` | `/notifications/read-all` | session |

### Profile  
_modules/profile/profile.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/profile` | session |
| `PUT` | `/profile` | session |
| `GET` | `/profile/completeness` | session |
| `GET` | `/profile/summary` | session |
| `GET` | `/profile/items` | session |
| `POST` | `/profile/items` | session |
| `PATCH` | `/profile/items/:id` | session |
| `DELETE` | `/profile/items/:id` | session |
| `POST` | `/profile/items/verify` | session |
| `POST` | `/profile/items/reorder` | session |

### Skill intelligence  
_modules/skills/skills.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/skill-intelligence/roles` | session |
| `GET` | `/skill-intelligence/gap?role=` | session |
| `GET` | `/skill-intelligence/matrix` | session |
| `GET` | `/skill-intelligence/rising` | session |

All four are also open to MCP access tokens with the `read` scope.

### Companies  
_modules/companies/companies.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/companies` | session |
| `GET` | `/companies/suggestions` | session |
| `GET` | `/companies/compare?ids=a,b` | session |
| `POST` | `/companies` | session |
| `GET` | `/companies/:id` | session |
| `PATCH` | `/companies/:id` | session |
| `POST` | `/companies/:id/stage` | session |
| `POST` | `/companies/:id/research` | session |
| `DELETE` | `/companies/:id/research/:noteId` | session |
| `POST` | `/companies/:id/research/run` | session |
| `POST` | `/companies/:id/findings` | session |
| `POST` | `/companies/:id/brief` | session |
| `DELETE` | `/companies/:id` | session |

### Contacts  
_modules/recruiters/recruiters.ts_. Every path also works under `/recruiters`. List filters: `category`, `tag`, `status`, `quiet=true`, `followUpDue=true`.

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/contacts` | session |
| `GET` | `/contacts/follow-ups` | session |
| `POST` | `/contacts/check-duplicates` | session |
| `POST` | `/contacts` | session |
| `GET` | `/contacts/:id` | session |
| `PATCH` | `/contacts/:id` | session |
| `POST` | `/contacts/:id/communications` | session |
| `DELETE` | `/contacts/:id` | session |

### Outreach  
_modules/recruiters/recruiters.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/outreach` | session |
| `POST` | `/outreach/generate` | session |
| `PATCH` | `/outreach/:id` | session |
| `POST` | `/outreach/:id/mark-sent` | session |
| `DELETE` | `/outreach/:id` | session |

### Resume  
_modules/resume/resume.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/resumes/upload` | session |
| `GET` | `/resumes` | session |
| `POST` | `/resumes/versions` | session |
| `POST` | `/resumes/versions/from-profile` | session |
| `GET` | `/resumes/versions/:a/compare/:b` | session |
| `PUT` | `/resumes/versions/:id` | session |
| `POST` | `/resumes/versions/:id/approve` | session |
| `POST` | `/resumes/versions/:id/default` | session |
| `GET` | `/resumes/versions/:id/preview` | session |
| `GET` | `/resumes/versions/:id/export` | session |
| `GET` | `/resumes/:id` | session |
| `GET` | `/resumes/:id/file` | session |
| `POST` | `/resumes/:id/import` | session |
| `DELETE` | `/resumes/:id` | session |

### CareerDocuments  
_modules/system/system.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/career-documents` | session |
| `GET` | `/career-documents` | session |
| `PATCH` | `/career-documents/:id` | session |
| `GET` | `/career-documents/:id/file` | session |
| `DELETE` | `/career-documents/:id` | session |

### System  
_modules/system/system.ts_

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/health` | public |
| `GET` | `/audit-logs` | session |
| `GET` | `/data/export` | session |
| `POST` | `/data/delete` | session |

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
