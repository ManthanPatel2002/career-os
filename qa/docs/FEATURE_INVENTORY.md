<!-- Written by "pnpm --filter @careeros/qa run docs". Do not change it by hand. -->
# Feature inventory

The app has 18 areas. Your list has the letters A to O; the areas with "+" are additional.

|  | Area | For --module | Pages | Routes | Input fields |
| --- | --- | --- | --- | --- | --- |
| A | Login | `auth` | 2 | 18 | 17 |
| B | Home | `dashboard` | 2 | 6 | 3 |
| C | Career profile | `profile` | 6 | 64 | 380 |
| D | Resume studio | `resume` | 4 | 76 | 273 |
| E | AI Job Researcher | `researcher` | 2 | 14 | 26 |
| F | AI models | `ai` | 3 | 29 | 49 |
| G | Job sources | `sources` | 6 | 52 | 124 |
| H | Hiring feed | `social` | 2 | 16 | 40 |
| I | Matching | `matching` | 1 | 8 | 5 |
| J | Contacts | `recruiters` | 4 | 27 | 148 |
| K | Applications | `applications` | 4 | 37 | 111 |
| L | Messages and email | `email` | 5 | 41 | 136 |
| M | GitHub and portfolio | `github` | 3 | 36 | 31 |
| N | Connections and settings | `integrations` | 3 | 35 | 47 |
| O | Schedule and notices | `scheduler` | 2 | 21 | 42 |
| + | Freelance | `freelance` | 2 | 32 | 108 |
| + | Growth | `growth` | 8 | 69 | 223 |
| + | Security | `security` | 0 | 0 | 0 |

## A Login

Accounts, login, sessions and the lock when nobody is there.

- Who may use it: everybody for `GET /auth/status`, `POST /auth/register`, `POST /auth/login`, `GET /health`; the rest only after login, each person only their own records
- Pages: `/login`, `/`
- Changes: ApiToken, Session, User, CareerDocument
- Outside services: auth, automation, backup, email, evidence, knowledge, mcp, storage
- Used by: Career profile, Resume studio, Hiring feed, GitHub and portfolio, Connections and settings, Freelance

<details><summary>18 routes</summary>

- `/auth/status` GET
- `/auth/register` POST
- `/auth/login` POST
- `/auth/logout` POST
- `/auth/me` GET
- `/auth/lock` PUT, POST
- `/auth/active` POST
- `/auth/idle` POST
- `/auth/unlock` POST
- `/auth/change-password` POST
- `/auth/sessions` GET
- `/auth/sessions/:id` DELETE
- `/mcp-tokens` GET, POST
- `/mcp-tokens/:id` DELETE
- `/health` GET
- `/audit-logs` GET

</details>

## B Home

What is due today, the numbers of the menu and the first setup.

- Who may use it: only after login, each person only their own records
- Pages: `/dashboard`, `/onboarding`
- Changes: Settings, Application, Recruiter
- Outside services: communications, evidence, freelance, growth, journal, matching, notifications, portfolio, profile, skills
- Used by: Career profile, Resume studio, AI models, Job sources, Hiring feed, Matching, Contacts, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>6 routes</summary>

- `/settings/onboarding` PUT
- `/dashboard` GET
- `/dashboard/briefing` GET
- `/home/nav` GET
- `/home/today` GET
- `/home/done` POST

</details>

## C Career profile

Facts about the person: roles, skills, education, projects and the proof for them.

- Who may use it: only after login, each person only their own records
- Pages: `/evidence/[id]`, `/evidence/new`, `/evidence`, `/profile`, `/skills`, `/timeline`
- Changes: CareerProfile, JobMatch, ProfileItem, Achievement, KnowledgeChunk, Settings
- Outside services: ai, evidence, knowledge, profile, storage
- Used by: Login, Home, Resume studio, AI models, Job sources, Hiring feed, Matching, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>64 routes</summary>

- `/profile` GET, PUT
- `/profile/skill-groups` GET
- `/profile/completeness` GET
- `/profile/summary` GET
- `/profile/items` GET, POST
- `/profile/items/:id/fields` GET
- `/profile/items/:id` PATCH, DELETE
- `/profile/items/verify` POST
- `/profile/items/reorder` POST
- `/experience` GET, POST
- `/experience/:id` PATCH, DELETE
- `/skills` GET, POST
- `/skills/:id` PATCH, DELETE
- `/education` GET, POST
- `/education/:id` PATCH, DELETE
- `/certifications` GET, POST
- `/certifications/:id` PATCH, DELETE
- `/projects` GET, POST
- `/projects/:id` PATCH, DELETE
- `/achievements` GET, POST
- `/achievements/:id` PATCH, DELETE
- `/evidence/achievements` GET, POST
- `/evidence/achievements/:id` GET, PATCH, DELETE
- `/evidence/achievements/:id/ready` POST
- `/evidence/assist` POST
- `/evidence/line` POST
- `/evidence/achievements/:id/line` POST
- `/evidence/skills` GET
- `/evidence/timeline` GET
- `/evidence/timeline/export` GET
- `/evidence/options` GET
- `/knowledge/stats` GET
- `/knowledge/sources` GET, PUT
- `/knowledge/reindex` POST
- `/knowledge/search` POST
- `/skill-intelligence/roles` GET
- `/skill-intelligence/gap` GET
- `/skill-intelligence/matrix` GET
- `/skill-intelligence/found` GET
- `/skill-intelligence/rising` GET
- `/profile/photo` POST, DELETE
- `/profile/pictures/:key` GET
- `/profile/items/:id/picture` POST, DELETE

</details>

## D Resume studio

Resumes from facts, their check, fixed versions and files.

- Who may use it: only after login, each person only their own records
- Pages: `/documents`, `/resume-studio/[id]`, `/resume-studio/[id]/tailor`, `/resume-studio`
- Changes: CareerProfile, ResumeExport, ResumeCheck, ResumeSuggestion, Resume, ProfileItem, ApplicationDocument, CareerDocument
- Outside services: ai, auth, automation, backup, email, evidence, knowledge, matching, mcp, profile, resume, storage
- Used by: Login, Home, Career profile, Job sources, Matching, Applications, Messages and email, GitHub and portfolio, Connections and settings, Freelance, Growth

<details><summary>76 routes</summary>

- `/resumes/sent` GET
- `/resumes/:id/sent` GET
- `/resume-templates` GET
- `/resumes/:id/preview.pdf` GET
- `/resumes/:id/page.png` GET
- `/resumes/:id/exports` POST
- `/resume-exports` GET
- `/resume-exports/:id` GET
- `/resume-exports/:id/retry` POST
- `/resume-exports/:id/file` GET
- `/resumes/:id/check` POST, GET
- `/resume-checks` GET
- `/resume-checks/file` POST
- `/resume-checks/:id` GET, DELETE
- `/resume-checks/:id/issues/:key` PATCH
- `/resumes/:id/suggestions` POST, GET
- `/resume-suggestions/:id` PATCH
- `/resumes/:id/tailor` POST
- `/resumes/:id/tailoring` GET
- `/resumes/upload` POST
- `/resumes` GET, POST
- `/resumes/claims` GET
- `/resumes/studio` GET
- `/resumes/versions` POST
- `/resumes/versions/from-profile` POST
- `/resumes/versions/:a/compare/:b` GET
- `/resumes/versions/:id` PUT
- `/resumes/versions/:id/approve` POST
- `/resumes/versions/:id/default` POST
- `/resumes/:id/review` GET
- `/resumes/versions/:id/preview` GET
- `/resumes/versions/:id/export` GET
- `/resumes/:id` GET, PATCH, DELETE
- `/resumes/:id/file` GET
- `/resumes/:id/sections` PATCH
- `/resumes/:id/sections/reorder` POST
- `/resumes/:id/entries` POST
- `/resumes/:id/entries/:item` PATCH
- `/resumes/:id/person` PATCH
- `/resumes/:id/duplicate` POST
- `/resumes/:id/archive` POST
- `/resumes/:id/approve` POST
- `/resumes/:id/versions` GET
- `/resumes/:id/open` GET
- `/resumes/:id/versions/:n/restore` POST
- `/resumes/:id/states/:state/restore` POST
- `/resumes/:id/profile-changes` GET, POST
- `/resumes/:id/import` GET, POST
- `/resumes/:id/import/compare` POST
- `/application-documents/tailored-resume` POST
- `/application-documents/cover-letter` POST
- `/application-documents/answers` POST
- `/application-documents` GET
- `/application-documents/:id` GET, PUT, DELETE
- `/application-documents/:id/rewrite` POST
- `/application-documents/:id/copy` POST
- `/application-documents/:id/approve` POST
- `/application-documents/:id/export` GET
- `/library` GET
- `/library/:kind/:id` GET
- `/career-documents` POST, GET
- `/career-documents/:id` PATCH, DELETE
- `/career-documents/:id/versions` POST
- `/career-documents/:id/file` GET

</details>

## E AI Job Researcher

A sentence becomes a plan, asks the sources and reports what is new.

- Who may use it: only after login, each person only their own records
- Pages: `/researcher/[id]`, `/researcher`
- Changes: ResearchEvent, ResearchRun, SavedSearch
- Outside services: ai, job-sources, jobs, matching, notifications, profile
- Used by: Job sources, Schedule and notices

<details><summary>14 routes</summary>

- `/research/plan` POST
- `/research` POST, GET
- `/research/saved` GET
- `/research/saved/:id` PATCH, DELETE
- `/research/:id` GET, DELETE
- `/research/:id/results` GET
- `/research/:id/events` GET
- `/research/:id/stream` GET
- `/research/:id/cancel` POST
- `/research/:id/continue` POST
- `/research/:id/save` POST

</details>

## F AI models

OpenRouter: key, free models, quota, the assistant and its agents.

- Who may use it: only after login, each person only their own records
- Pages: `/agents`, `/ai-models`, `/assistant`
- Changes: Settings, Conversation
- Outside services: ai, analytics, companies, evidence, freelance, growth, interviews, journal, knowledge, matching, notifications, portfolio, profile, recruiters, skills
- Used by: Home, Career profile, Job sources, Hiring feed, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices

<details><summary>29 routes</summary>

- `/settings/ai` PUT
- `/settings/ai/providers` POST
- `/settings/ai/providers/:id` PUT, DELETE
- `/settings/ai/providers/:id/test` POST
- `/settings/ai/hardware` GET
- `/settings/ai/usage` GET
- `/ai` GET, PUT
- `/ai/key` PUT, DELETE
- `/ai/continue` POST
- `/ai/test` POST
- `/ai/models` GET
- `/ai/models/refresh` POST
- `/ai/models/test` POST
- `/ai/tasks` GET
- `/ai/quota` GET
- `/ai/use` GET
- `/ai/health` GET
- `/agents` GET
- `/agents/runs` GET
- `/agents/runs/export` GET
- `/agents/sharing` GET
- `/agents/check-routing` POST
- `/agents/chat` POST
- `/agents/conversations` GET
- `/agents/conversations/:id` GET, DELETE

</details>

## G Job sources

Job boards, scans, openings and the search.

- Who may use it: only after login, each person only their own records
- Pages: `/companies/[id]`, `/companies`, `/integrations`, `/job/[id]`, `/jobs/[segment]`, `/jobs`
- Changes: CareerProfile, Job, JobMatch, SavedSearch, SourceRecord, JobSearch, JobSource, SourceCursor, Company, Application, ApplicationDocument, ApplySession, EmailMessage, Outreach
- Outside services: ai, applications, documents, email, evidence, jobs, knowledge, matching, messages, notifications, posts, profile, resume, templates
- Used by: Home, Career profile, Resume studio, AI Job Researcher, AI models, Hiring feed, Matching, Contacts, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>52 routes</summary>

- `/jobs/:id/recommended-resume` GET
- `/jobs` GET
- `/jobs/stats` GET
- `/jobs/bulk` POST
- `/jobs/leads` GET
- `/jobs/searches` GET, POST
- `/jobs/searches/:id/open` POST
- `/jobs/searches/:id` DELETE
- `/jobs/import` POST
- `/jobs/import-url/preview` POST
- `/jobs/hiring-post/parse` POST
- `/jobs/location-settings` GET, PUT
- `/jobs/expiry-check` POST
- `/jobs/:id` GET, PATCH, DELETE
- `/jobs/:id/sources` GET
- `/jobs/:id/merge` POST
- `/jobs/:id/split` POST
- `/jobs/:id/report` POST
- `/jobs/:id/correct` POST
- `/jobs/:id/correct/undo` POST
- `/job-sources` GET
- `/job-sources/custom` POST
- `/job-sources/custom/preview` POST
- `/job-sources/custom/:key` DELETE
- `/job-sources/board-suggestions` GET
- `/job-sources/follow-board` POST
- `/job-sources/search-links` GET
- `/job-sources/enable-free` POST
- `/job-sources/:key` PUT
- `/job-sources/:key/health` POST
- `/job-search/run` POST
- `/job-search/run-incremental` POST
- `/job-search/history` GET
- `/companies` GET, POST
- `/companies/suggestions` GET
- `/companies/compare` GET
- `/companies/:id` GET, PATCH, DELETE
- `/companies/:id/stage` POST
- `/companies/:id/research` POST
- `/companies/:id/research/:noteId` DELETE
- `/companies/:id/research/run` POST
- `/companies/:id/findings` POST
- `/companies/:id/brief` POST
- `/job-status/:jobId/verify` POST
- `/job-status/:jobId/method` GET

</details>

## H Hiring feed

Posts of people who hire: paste, browser button, alerts, public posts.

- Who may use it: only after login, each person only their own records
- Pages: `/hiring-feed`, `/hiring-posts`
- Changes: Job, SourceRecord, EmailAccount
- Outside services: auth, email, job-sources, jobs, matching, recruiters
- Used by: Home, Career profile, Resume studio, AI Job Researcher, Job sources, Matching, Contacts, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>16 routes</summary>

- `/posts` GET, POST
- `/posts/file` POST
- `/posts/:id` GET, PATCH
- `/posts/:id/accept` POST
- `/posts/:id/dismiss` POST
- `/posts/:id/reread` POST
- `/email/gmail/alerts` GET, PUT
- `/email/gmail/alerts/run` POST
- `/capture/check` GET
- `/capture` POST
- `/capture/keys` GET, POST
- `/capture/keys/:id` DELETE

</details>

## I Matching

The score of an opening against the profile, in eight parts.

- Who may use it: only after login, each person only their own records
- Pages: `/matches`
- Changes: Job, JobMatch
- Outside services: ai, evidence, profile, resume
- Used by: Home, Career profile, Resume studio, AI Job Researcher, Job sources, Hiring feed, Contacts, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>8 routes</summary>

- `/job-matches` GET
- `/job-matches/distribution` GET
- `/job-matches/skill-gaps` GET
- `/job-matches/recompute` POST
- `/job-matches/:jobId` GET
- `/job-matches/:jobId/insights` GET
- `/job-matches/:jobId/explain` POST
- `/job-matches/:jobId/refine` POST

</details>

## J Contacts

Recruiters and other contacts, their history and follow-ups.

- Who may use it: only after login, each person only their own records
- Pages: `/contacts/[id]`, `/contacts`, `/recruiters/[id]`, `/recruiters`
- Changes: Application, ClientProject, ContactMerge, EmailMessage, FreelanceProposal, Outreach, Recruiter
- Outside services: knowledge
- Used by: Home, Career profile, Resume studio, AI models, Job sources, Matching, Applications, Messages and email, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>27 routes</summary>

- `/contacts/duplicates` GET
- `/contacts/apart` POST
- `/contacts/merge-preview` GET
- `/contacts/merges/:id/undo` POST
- `/contacts/:id/merges` GET
- `/contacts/:id/merge` POST
- `/contacts` GET, POST
- `/recruiters` GET, POST
- `/contacts/summary` GET
- `/recruiters/summary` GET
- `/contacts/follow-ups` GET
- `/recruiters/follow-ups` GET
- `/contacts/check-duplicates` POST
- `/recruiters/check-duplicates` POST
- `/contacts/from-job/:id` POST
- `/recruiters/from-job/:id` POST
- `/contacts/:id` GET, PATCH, DELETE
- `/recruiters/:id` GET, PATCH, DELETE
- `/contacts/:id/communications` POST
- `/recruiters/:id/communications` POST
- `/communications` GET

</details>

## K Applications

The pipeline, the application assistant and what was sent.

- Who may use it: only after login, each person only their own records
- Pages: `/applications/[id]`, `/applications`, `/apply/[id]`, `/apply`
- Changes: Application, ApplicationVersion, ApplicationDocument, ApplySession, EmailMessage, Job, Outreach
- Outside services: applications, documents, email, matching, messages, profile, resume, templates
- Used by: Home, Career profile, Resume studio, AI Job Researcher, AI models, Job sources, Hiring feed, Matching, Contacts, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>37 routes</summary>

- `/applications` GET, POST
- `/applications/board` GET
- `/applications/calendar` GET
- `/applications/follow-ups` GET
- `/applications/from-job/:jobId` POST
- `/applications/reorder` POST
- `/applications/:id` GET, PATCH, DELETE
- `/applications/:id/versions/:version` GET
- `/applications/:id/quality` GET, POST
- `/applications/:id/apply-kit` GET
- `/applications/:id/status` POST
- `/applications/:id/notes` POST
- `/apply/sessions` GET, POST
- `/apply/sessions/:id` GET
- `/apply/sessions/:id/refresh` POST
- `/apply/sessions/:id/resume` POST
- `/apply/sessions/:id/documents` POST
- `/apply/sessions/:id/answers` PUT
- `/apply/sessions/:id/message` POST
- `/apply/sessions/:id/validate` POST
- `/apply/sessions/:id/acknowledge-duplicate` POST
- `/apply/sessions/:id/prepare` POST
- `/apply/sessions/:id/confirm` POST
- `/apply/sessions/:id/composer` GET
- `/apply/sessions/:id/channel` PUT
- `/apply/sessions/:id/checklist` POST
- `/apply/sessions/:id/checklist/tick` POST
- `/apply/sessions/:id/write` POST
- `/apply/sessions/:id/draft` PUT
- `/apply/sessions/:id/email` POST
- `/apply/sessions/:id/sent` POST
- `/apply/sessions/:id/abandon` POST

</details>

## L Messages and email

Drafts, approvals, sending through Gmail, the inbox.

- Who may use it: only after login, each person only their own records
- Pages: `/approvals`, `/email`, `/inbox`, `/messages`, `/templates`
- Changes: ApplySession, EmailAccount, EmailMessage, Outreach, ScheduledMessage, IntegrationPermission, Recruiter, MessageTemplate, Application, InboxMark
- Outside services: ai, applications, approvals, communications, documents, email, freelance, matching, messages, notifications, profile, recruiters, resume
- Used by: Home, Career profile, Resume studio, AI models, Job sources, Hiring feed, Matching, Contacts, Applications, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>41 routes</summary>

- `/email/status` GET
- `/email/gmail/connect` POST
- `/email/gmail/reading` POST
- `/email/gmail/check-replies` POST
- `/email/gmail/callback` GET
- `/email/gmail/disconnect` POST
- `/email/preview` POST
- `/email/pending/:approvalId` POST
- `/email/schedule` POST
- `/email/schedule/confirm` POST
- `/email/scheduled` GET
- `/email/scheduled/:id` DELETE
- `/email/send` POST
- `/approvals` GET
- `/approvals/:id` GET
- `/approvals/:id/decision` POST
- `/email/messages` GET
- `/email/messages/:id` PATCH
- `/messages/types` GET
- `/messages/compose` POST
- `/messages/check` POST
- `/messages/drafts` POST
- `/messages/drafts/:id/send-email` POST
- `/outreach/bulk` POST
- `/outreach` GET
- `/outreach/generate` POST
- `/outreach/:id` PATCH, DELETE
- `/outreach/:id/mark-sent` POST
- `/templates` GET, POST
- `/templates/:id` PATCH, DELETE
- `/templates/:key/fill` POST
- `/inbox` GET
- `/inbox/thread` GET
- `/inbox/draft` POST
- `/inbox/send` POST
- `/inbox/sent` POST
- `/inbox/received` POST
- `/inbox/settle` POST

</details>

## M GitHub and portfolio

Repositories, portfolio entries and texts for public profiles.

- Who may use it: only after login, each person only their own records
- Pages: `/brand`, `/github`, `/portfolio`
- Changes: CareerProfile, GithubRepo, ProfileItem, Settings, PortfolioItem, PresenceText
- Outside services: ai, approvals, evidence, github, profile, skills
- Used by: Home, Career profile, Resume studio, AI models, Job sources, Hiring feed, Applications, Messages and email, Connections and settings, Schedule and notices, Freelance, Growth

<details><summary>36 routes</summary>

- `/github/status` GET
- `/github/settings` PUT
- `/github/sync` POST
- `/github/repos` GET
- `/github/repos/:id/include` POST
- `/github/gaps` GET
- `/portfolio/items` GET, POST
- `/portfolio/items/:id` GET, PATCH, DELETE
- `/portfolio/items/:id/review` POST
- `/portfolio/overview` GET
- `/portfolio/use` PUT
- `/portfolio/health` GET
- `/portfolio/for-job/:jobId` GET
- `/portfolio/settings` GET, PUT
- `/portfolio/target` GET
- `/portfolio/publish` POST
- `/portfolio/publish/execute` POST
- `/portfolio/refresh` POST
- `/presence` GET, POST
- `/presence/studio/:type` GET
- `/presence/studio/:type/current` PUT
- `/presence/studio/github_profile/read` POST
- `/presence/subjects` GET
- `/presence/:id` GET, PATCH, DELETE
- `/presence/:id/redraft` POST
- `/presence/:id/restore` POST
- `/presence/:id/approve` POST
- `/presence/:id/published` POST
- `/presence/:id/export` GET

</details>

## N Connections and settings

Accounts, MCP servers, settings, backup and deletion.

- Who may use it: only after login, each person only their own records
- Pages: `/accounts`, `/mcp`, `/settings`
- Changes: Settings, ConnectedAccount, JobSource, McpExecutionLog, McpServer, McpTool, CareerDocument
- Outside services: ai, approvals, auth, automation, backup, email, evidence, github, job-sources, knowledge, mcp, notifications, posts, resume, storage
- Used by: Login, Home, Career profile, Resume studio, AI models, Job sources, Hiring feed, Messages and email, GitHub and portfolio, Schedule and notices, Freelance

<details><summary>35 routes</summary>

- `/settings` GET
- `/settings/notifications` PUT
- `/settings/safety` GET, PUT
- `/backup` GET, PUT
- `/backup/password` PUT
- `/backup/run` POST
- `/backup/upload` POST
- `/backup/:name/file` GET
- `/backup/:name/check` POST
- `/backup/:name/restore` POST
- `/backup/:name` DELETE
- `/retention` GET, PUT
- `/retention/preview` GET
- `/accounts` GET
- `/accounts/:id/revoke` POST
- `/accounts/:id/test` POST
- `/mcp/catalog` GET
- `/mcp/servers` GET, POST
- `/mcp/servers/:id` GET, DELETE
- `/mcp/servers/:id/connect` POST
- `/mcp/servers/:id/health` POST
- `/mcp/servers/:id/test` POST
- `/mcp/servers/:id/disconnect` POST
- `/mcp/servers/:id/tools/:name` PATCH
- `/mcp/servers/:id/tools/:name/call` POST
- `/mcp/logs` GET
- `/mcp/oauth/callback` GET
- `/data/export` GET
- `/data/export.zip` GET
- `/data/delete` POST

</details>

## O Schedule and notices

Planned work, missed runs and notifications.

- Who may use it: only after login, each person only their own records
- Pages: `/automation`, `/notifications`
- Changes: Notification, AutomationRule, AutomationRun, Report, Settings
- Outside services: ai, analytics, auth, backup, email, freelance, growth, home, job-sources, jobs, journal, matching, notifications, posts, profile, research
- Used by: Home, Career profile, AI models, Job sources, Hiring feed, Messages and email, GitHub and portfolio, Connections and settings, Growth

<details><summary>21 routes</summary>

- `/notifications` GET, POST
- `/notifications/poll` GET
- `/notifications/:id/read` POST
- `/notifications/read-all` POST
- `/automation/research` GET, PUT
- `/automation/rules` GET, POST
- `/automation/rules/:id` PATCH, DELETE
- `/automation/rules/:id/run` POST
- `/automation/capture` GET, PUT
- `/automation/runs` GET
- `/automation/scan` GET, PUT
- `/automation/scan/run` POST
- `/automation/status` GET
- `/automation/time-zone` GET, PUT

</details>

## + Freelance

Leads, proposals, client projects, hours and invoices.

- Who may use it: only after login, each person only their own records
- Pages: `/freelance`, `/jobs/freelance`
- Changes: ClientProject, FreelanceProposal, Invoice, Outreach
- Outside services: ai, email, mcp, messages, notifications
- Used by: Home, Resume studio, Job sources, Contacts, Applications, Messages and email, Schedule and notices, Growth

<details><summary>32 routes</summary>

- `/freelance/business` GET
- `/freelance/brief/analyse` POST
- `/freelance/projects` POST
- `/freelance/projects/:id` GET, PATCH, DELETE
- `/freelance/projects/:id/log` POST
- `/freelance/projects/:id/log/:kind/:entry` DELETE
- `/freelance/projects/:id/scope/suggest` POST
- `/freelance/projects/:id/scope/agreed` POST
- `/freelance/projects/:id/scope/export` GET
- `/freelance/invoices` POST
- `/freelance/invoices/:id` PATCH, DELETE
- `/freelance/invoices/:id/sent` POST
- `/freelance/invoices/:id/cancel` POST
- `/freelance/invoices/:id/payments` POST
- `/freelance/invoices/:id/payments/:payment` DELETE
- `/freelance/invoices/:id/export` GET
- `/freelance` GET, POST
- `/freelance/upwork` GET
- `/freelance/:id` GET, PATCH, DELETE
- `/freelance/:id/proposal` POST
- `/freelance/:id/check` POST
- `/freelance/:id/proposal/compare` GET
- `/freelance/:id/proposal/export` GET
- `/freelance/:id/plan/suggest` POST
- `/freelance/:id/proposal/send` POST
- `/freelance/:id/mark-sent` POST

</details>

## + Growth

Interviews, goals, learning, work journal, reviews, reports.

- Who may use it: only after login, each person only their own records
- Pages: `/analytics`, `/goals`, `/interviews/[id]`, `/interviews`, `/journal`, `/learning`, `/reports`, `/reviews`
- Changes: Goal, LearningItem, JournalDraft, JournalEntry, Meeting, PromotionCase, ReviewDraft, Application, Interview, InterviewPrep
- Outside services: ai, communications, evidence, freelance, growth, journal, knowledge, matching, notifications, portfolio, profile, skills
- Used by: Home, Career profile, Resume studio, AI models, Job sources, Matching, Contacts, Applications, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices

<details><summary>69 routes</summary>

- `/growth/goals` GET, POST
- `/growth/goals/:id` GET, PATCH, DELETE
- `/growth/goals/:id/status` POST
- `/growth/goals/:id/reviews` POST
- `/growth/goals/:id/tick` POST
- `/growth/plan` GET
- `/growth/plan/export` GET
- `/growth/plan/roadmap` POST
- `/growth/learning` GET, POST
- `/growth/learning/suggest` GET
- `/growth/learning/plan` POST
- `/growth/learning/order` POST
- `/growth/learning/:id` PATCH, DELETE
- `/growth/learning/:id/sessions` POST
- `/growth/learning/:id/revision` POST
- `/growth/learning/:id/skills` POST
- `/growth/certificates` GET
- `/journal/draft` GET, PUT
- `/journal/day` POST
- `/journal/talking-points` GET
- `/journal/week` GET
- `/journal/actions` GET
- `/journal/meetings` GET, POST
- `/journal/meetings/parse` POST
- `/journal/meetings/:id` PATCH, DELETE
- `/journal/meetings/:id/actions/:actionId` POST
- `/journal/reviews` GET, POST
- `/journal/reviews/:id` GET, PATCH, DELETE
- `/journal/reviews/:id/wording` POST
- `/journal/reviews/:id/export` GET
- `/journal/promotion` GET, PUT
- `/journal` GET, POST
- `/journal/:id` PATCH, DELETE
- `/journal/:id/achievement` POST
- `/interviews` GET, POST
- `/interviews/topics` GET
- `/interviews/weak-areas` GET
- `/interviews/preps` GET, POST
- `/interviews/preps/:id` GET, DELETE
- `/interviews/preps/:id/finish` POST
- `/interviews/preps/:id/answers` POST
- `/interviews/:id/calendar` GET
- `/interviews/:id` GET, PATCH, DELETE
- `/analytics` GET
- `/analytics/growth` GET
- `/analytics/freelance` GET
- `/reports/career` GET
- `/reports/career/export` GET
- `/reports/preview` GET
- `/reports` GET

</details>

## Routes that no page calls by its written address

A search in the text finds no page for these 56 routes. Each was looked at.

| Route | Decision | Why |
| --- | --- | --- |
| `POST /freelance/invoices/:id/sent` | used, address built while the page runs | The invoice card adds the last part itself (apps/web/src/components/client-invoices.tsx). |
| `POST /freelance/invoices/:id/cancel` | used, address built while the page runs | The invoice card adds the last part itself (apps/web/src/components/client-invoices.tsx). |
| `POST /freelance/invoices/:id/payments` | used, address built while the page runs | The invoice card adds the last part itself (apps/web/src/components/client-invoices.tsx). |
| `DELETE /freelance/invoices/:id/payments/:payment` | used, address built while the page runs | The invoice card adds the last part itself (apps/web/src/components/client-invoices.tsx). |
| `GET /career-documents/:id/file` | used, address comes from the server | The document library sends each entry with the address to open or delete it (apps/web/src/app/(app)/documents/page.tsx). |
| `DELETE /career-documents/:id` | used, address comes from the server | The document library sends each entry with the address to open or delete it (apps/web/src/app/(app)/documents/page.tsx). |
| `GET /email/gmail/callback` | called by an outside service | Google sends the browser back to this address after the sign-in. |
| `GET /mcp/oauth/callback` | called by an outside service | The sign-in page of an MCP server sends the browser back to this address. |
| `GET /health` | used by Docker and scripts | The container health check and the start scripts ask this address. |
| `POST /settings/ai/providers` | kept on purpose, always refused | Direct AI providers were replaced by OpenRouter. The route stays and answers with the reason. |
| `PUT /settings/ai/providers/:id` | kept on purpose, always refused | Direct AI providers were replaced by OpenRouter. The route stays and answers with the reason. |
| `POST /settings/ai/providers/:id/test` | kept on purpose, always refused | Direct AI providers were replaced by OpenRouter. The route stays and answers with the reason. |
| `GET /experience` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /experience` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /experience/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /experience/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `GET /education` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /education` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /education/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /education/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `GET /certifications` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /certifications` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /certifications/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /certifications/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `GET /projects` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /projects` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /projects/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /projects/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `GET /achievements` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /achievements` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /achievements/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /achievements/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `PATCH /skills/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `DELETE /skills/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /profile/items. |
| `POST /recruiters/from-job/:id` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /contacts. |
| `POST /recruiters/:id/communications` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /contacts. |
| `POST /resumes/versions` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /resumes/{id}. |
| `GET /resumes/versions/:id/export` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /resumes/{id}. |
| `PATCH /resumes/:id/sections` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /resumes/{id}. |
| `POST /resumes/:id/sections/reorder` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /resumes/{id}. |
| `POST /outreach/generate` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /messages/compose. |
| `POST /job-search/run-incremental` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /job-search/run. |
| `GET /settings/ai/hardware` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /ai/openrouter and the AI models page. |
| `GET /settings/ai/usage` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /ai/openrouter and the AI models page. |
| `GET /ai/quota` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /ai/openrouter and the AI models page. |
| `POST /mcp/servers/:id/health` | older address, kept | An older address that is kept. The website uses the newer one with the same service behind it: /mcp/servers/{id}/test. |
| `GET /profile/items/:id/fields` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `GET /knowledge/stats` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `GET /resumes/:id/file` | used, address comes from the server | The document library sends each entry with the address to open or delete it (apps/web/src/app/(app)/documents/page.tsx). |
| `GET /resumes/:id/open` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `POST /github/repos/:id/include` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `GET /github/gaps` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `POST /job-matches/:jobId/refine` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `POST /freelance/brief/analyse` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `GET /portfolio/items/:id` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
| `POST /email/schedule` | works, but no page uses it | The feature exists on the server only. Question for the owner: add it to a page, or leave it for programs? |
