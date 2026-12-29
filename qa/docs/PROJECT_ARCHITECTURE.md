<!-- Written by "pnpm --filter @careeros/qa run docs". Do not change it by hand. -->
# Project architecture, as the QA agent sees it

Everything here is read from the code. The longer story is in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).

## Parts

| Part | What it is | Main packages |
| --- | --- | --- |
| `apps/web` | The website. Its pages ask only its own address; `/api/v1` is passed on to the server | next 16.5.3, react 19.3.1, @tanstack/react-query 5.108.9, tailwindcss 4.3.5 |
| `apps/api` | The server, and the worker for planned work (`dist/worker.js`) | @nestjs/core 11.2.14, mongoose 8.24.15, bullmq 6.9.0, zod 4.6.7 |
| `packages/ai` | The only door to AI: OpenRouter |  |
| `packages/config` | Common settings |  |
| `packages/document-engine` | PDF, Word and pictures of documents |  |
| `packages/integrations` | Job sites |  |
| `packages/mcp-client` | Calls outside MCP servers |  |
| `packages/mcp-servers` | CareerOS's own MCP servers (jobs, profile, match, apply, outreach, notify) over STDIO or local Streamable HTTP. |  |
| `packages/shared` | Rules and forms that server and website share |  |
| `qa` | This QA system. The app does not know it | @playwright/test 1.63.0, @axe-core/playwright 4.14.1 |

Data: MongoDB. Queue and planned work: Redis. Both run with Docker (`docker-compose.yml`).

## In numbers

| What | Number |
| --- | --- |
| Routes of the server | 581 |
| Routes that are open without login | 4 |
| Program parts that answer them (handlers) | 571 |
| Handlers with an input rule | 300 |
| Pages | 59 |
| Collections in the database | 69 |
| Agents of the app | 27 |
| Kinds of planned work | 12 |
| Job sources, of these links only | 63, 13 |
| Settings from the surroundings | 39 |
| Open markers (TODO, FIXME) in the code | 0 |
| Existing test files | 127 |

A route can have several addresses for one handler, so there are more routes than handlers.

## Open without login

- `GET /auth/status`
- `POST /auth/register`
- `POST /auth/login`
- `GET /health`

## Agents and planned work of the app

- Agents: `orchestrator`, `planner`, `profile`, `resume`, `resume_check`, `evidence`, `discovery`, `web_research`, `hiring_posts`, `risk_check`, `lifecycle`, `job_intelligence`, `matching`, `company`, `portfolio`, `application`, `contacts`, `outreach`, `communication`, `interview`, `growth`, `journal`, `freelance`, `report`, `analytics`, `mcp`, `automation`
- Planned work: `incremental_scan`, `daily_report`, `full_scan`, `research_full`, `research_new`, `expiry_check`, `follow_up_reminders`, `growth_reminders`, `journal_weekly`, `weekly_report`, `monthly_report`, `portfolio_review`

## Collections

| Collection | Belongs to a person | Points to | Never twice |
| --- | --- | --- | --- |
| `achievements` | yes | User, ProfileItem |  |
| `agent_runs` | yes | User |  |
| `ai_conversations` | yes | User |  |
| `ai_usage` | yes | User |  |
| `api_tokens` | yes | User | tokenHash |
| `application_documents` | yes | User, Job, Application, Resume |  |
| `application_versions` | yes | User, Application | applicationId + version |
| `applications` | yes | User, Job, Resume, ResumeVersion, ApplicationDocument, Recruiter |  |
| `apply_sessions` | yes | User, Job, Application, Resume, ApplicationDocument, Outreach |  |
| `audit_logs` | yes | User |  |
| `automation_rules` | yes | User |  |
| `automation_runs` | yes | User, AutomationRule |  |
| `career_documents` | yes | User |  |
| `career_profiles` | yes | User | userId |
| `client_projects` | yes | User |  |
| `companies` | yes | User | userId + companyNorm |
| `connected_accounts` | yes | User | userId + platform |
| `contact_merges` | yes | User |  |
| `email_accounts` | yes | User | userId + provider |
| `email_messages` | yes | User, Application, Recruiter, Outreach |  |
| `freelance_proposals` | yes | User |  |
| `github_repositories` | yes | User, ProfileItem | userId + repoId |
| `goals` | yes | User, ProfileItem |  |
| `inbox_marks` | yes | User | userId + key |
| `integration_permissions` | yes | User |  |
| `interview_preps` | yes | User, Job, Interview |  |
| `interviews` | yes | User, Application, Job |  |
| `invoices` | yes | User, ClientProject | userId + number |
| `job_matches` | yes | User, Job | userId + jobId |
| `job_searches` | yes | User |  |
| `job_sources` | yes | User | userId + key |
| `jobs` | yes | User | userId + source + externalId; userId + canonicalUrl |
| `journal_drafts` | yes | User, ProfileItem, Goal | userId |
| `journal_entries` | yes | User, ProfileItem, Goal, Achievement |  |
| `knowledge_chunks` | yes | User |  |
| `learning_items` | yes | User, Goal, ProfileItem |  |
| `llm_cache` | yes | User | userId + key |
| `llm_models` | no |  | id |
| `mcp_execution_logs` | yes | User |  |
| `mcp_servers` | yes | User | userId + name |
| `mcp_tools` | yes | User | userId + serverId + name |
| `meeting_notes` | yes | User, ProfileItem, Goal |  |
| `message_templates` | yes | User |  |
| `notifications` | yes | User | userId + dedupeKey |
| `opportunity_merges` | yes | User |  |
| `outreach_messages` | yes | User, Recruiter, Job, Application, Interview, FreelanceProposal, EmailMessage |  |
| `portfolio_items` | yes | User |  |
| `presence_texts` | yes | User |  |
| `profile_items` | yes | User |  |
| `promotion_cases` | yes | User | userId |
| `raw_items` | yes | User | userId + source + key + textHash |
| `recruiters` | yes | User, Job |  |
| `reports` | yes | User |  |
| `research_events` | yes | User | runId + seq |
| `research_runs` | yes | User |  |
| `research_sync` | yes | User | userId + search + source |
| `resume_checks` | yes | User, Resume, Job |  |
| `resume_exports` | yes | User, Resume, ApplicationDocument, ResumeVersion |  |
| `resume_suggestions` | yes | User, Resume |  |
| `resume_versions` | yes | User, Resume, Job | resumeId + number |
| `resumes` | yes | User, Resume, Job |  |
| `review_drafts` | yes | User |  |
| `saved_searches` | yes | User | userId + name |
| `scheduled_messages` | yes | User, EmailMessage, Outreach | approvalId |
| `sessions` | yes | User | tokenHash |
| `settings` | yes | User | userId |
| `source_cursors` | yes | User | userId + key |
| `source_records` | yes | User, Job | userId + source + externalId |
| `users` | no |  | email |

## Outside services

| Service | Areas that use it |
| --- | --- |
| ai | Career profile, Resume studio, AI Job Researcher, AI models, Job sources, Matching, Messages and email, GitHub and portfolio, Connections and settings, Schedule and notices, Freelance, Growth |
| analytics | AI models, Schedule and notices |
| applications | Job sources, Applications, Messages and email |
| approvals | Messages and email, GitHub and portfolio, Connections and settings |
| auth | Login, Resume studio, Hiring feed, Connections and settings, Schedule and notices |
| automation | Login, Resume studio, Connections and settings |
| backup | Login, Resume studio, Connections and settings, Schedule and notices |
| communications | Home, Messages and email, Growth |
| companies | AI models |
| documents | Job sources, Applications, Messages and email |
| email | Login, Resume studio, Job sources, Hiring feed, Applications, Messages and email, Connections and settings, Schedule and notices, Freelance |
| evidence | Login, Home, Career profile, Resume studio, AI models, Job sources, Matching, GitHub and portfolio, Connections and settings, Growth |
| freelance | Home, AI models, Messages and email, Schedule and notices, Growth |
| github | GitHub and portfolio, Connections and settings |
| growth | Home, AI models, Schedule and notices, Growth |
| home | Schedule and notices |
| interviews | AI models |
| job-sources | AI Job Researcher, Hiring feed, Connections and settings, Schedule and notices |
| jobs | AI Job Researcher, Job sources, Hiring feed, Schedule and notices |
| journal | Home, AI models, Schedule and notices, Growth |
| knowledge | Login, Career profile, Resume studio, AI models, Job sources, Contacts, Connections and settings, Growth |
| matching | Home, Resume studio, AI Job Researcher, AI models, Job sources, Hiring feed, Applications, Messages and email, Schedule and notices, Growth |
| mcp | Login, Resume studio, Connections and settings, Freelance |
| messages | Job sources, Applications, Messages and email, Freelance |
| notifications | Home, AI Job Researcher, AI models, Job sources, Messages and email, Connections and settings, Schedule and notices, Freelance, Growth |
| portfolio | Home, AI models, Growth |
| posts | Job sources, Connections and settings, Schedule and notices |
| profile | Home, Career profile, Resume studio, AI Job Researcher, AI models, Job sources, Matching, Applications, Messages and email, GitHub and portfolio, Schedule and notices, Growth |
| recruiters | AI models, Hiring feed, Messages and email |
| research | Schedule and notices |
| resume | Resume studio, Job sources, Matching, Applications, Messages and email, Connections and settings |
| skills | Home, AI models, GitHub and portfolio, Growth |
| storage | Login, Career profile, Resume studio, Connections and settings |
| templates | Job sources, Applications |
