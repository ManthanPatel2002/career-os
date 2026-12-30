# CareerOS — AI Job Researcher & Career Management System

A private, self-hosted workspace for one person's job search: research jobs from **permitted** sources, score them against a **verified** career profile, tailor resumes and cover letters, track applications and recruiters, prepare for interviews, and see honest analytics.

> The match score is a deterministic, explainable measure of how well your verified profile fits a job's text. It is **not** a probability of being hired.

## What it does

| Area | Highlights |
| --- | --- |
| Career profile | Setup in four steps, resume upload (PDF/DOCX), read by rules or by an AI you allow, every fact labelled *verified / extracted / user / missing*, GitHub import |
| Evidence Vault | Achievements as STAR records where every number needs a proof or a stated basis, what backs each skill, career timeline with gaps, versioned documents. Private until you allow a record in applications |
| Job research | Worldwide sources with official APIs or feeds (Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy, Working Nomads, We Work Remotely, Adzuna, Jooble, Freelancer.com, Findwork, Reed, USAJobs, ATS boards such as Greenhouse/Lever/Ashby/Workable/SmartRecruiters, RSS, custom pages) and official MCP servers (Dice; Indeed and Upwork after your sign-in). Mastodon, Bluesky and Hacker News posts if you switch them on. LinkedIn and Naukri are assisted only: deep links, import, hiring posts you add |
| AI Job Researcher | Write what you want in one sentence. CareerOS shows how it understood it, asks your switched-on sources at the same time, shows results while it works, and ends with a counted report. Only what is new, up to three researches a day, AI through OpenRouter with free models only — [docs/AI_RESEARCHER_REPORT.md](docs/AI_RESEARCHER_REPORT.md) |
| Location priority | Your own: up to three priority areas (default Ahmedabad → Gandhinagar → Gujarat) → remote in your home country → elsewhere in it → International remote → Freelance/contract (international onsite opt-in), each a separate section; a missing location is never treated as remote |
| Matching | Weighted 25/20/15/15/10/5/5/5 (skills, experience, projects, responsibilities, seniority, location, pay, other), with matched/missing skills and reasons |
| Resume studio | Guided form with live pages, 13 templates (8 tested as readable for ATS programs), import, a check in four parts, writing help and tailoring as single suggestions, PDF/Word/text/PNG/JPG/ZIP, letters in four tones, fixed versions of what was sent — [docs/RESUME_STUDIO_REPORT.md](docs/RESUME_STUDIO_REPORT.md) |
| Target companies | Nine-stage pipeline, research from public sources that you accept or dismiss, open roles, skills and pay from the posts seen, comparison, alerts for new roles |
| Pipeline | Kanban tracker with duplicate detection and a ten-point quality checklist; "Applied" requires you to confirm you submitted it yourself |
| Contacts and recruiter CRM | Recruiters, managers, mentors, clients and colleagues; calls, meetings and messages, follow-ups, outreach drafts with channel limits; never sent automatically |
| Email | Gmail sending, now or at a planned time; every message needs a preview and a single-use approval. Reading answers is optional and off by default |
| Goals and learning | Goals with measurable criteria, a development plan from saved job posts, learning log, revision and certificate reminders ([docs/GROWTH.md](docs/GROWTH.md)) |
| Interviews | Questions for any profession, mock rounds with a four-point rubric, weak areas, a page per interview |
| AI assistant | 27 agents with fixed tools, answers from your own records with sources, checks for invented sources and figures, an activity log and a switch per knowledge source |
| Automation | 08:00 full scan, saved researches at 08:00 and 15:00, hourly incremental scans until 21:00 in your time zone, cursors, pacing, circuit breakers, daily, weekly and monthly reports, reminders for goals and certificates; BullMQ with retries and dead-letter queue |
| Application Assistant | 10 steps per job: open check, evidence, method (official API → verified MCP → assisted fill on company ATS forms → manual), documents, answers, validation; you submit and confirm |
| Message generator | 18 types in up to four versions from verified facts and your own records, checked for invented numbers, dates, links and names. Drafts, sent messages and emails share one history |
| Freelance work | Leads and proposals, then client projects with scope, milestones, hours, costs, invoices and payments. You send everything yourself — [docs/FREELANCE.md](docs/FREELANCE.md) |
| Profile texts | LinkedIn headline and About, biographies, case studies and README sections from confirmed records, with sources and versions; never posted for you — [docs/PROFILE_TEXTS.md](docs/PROFILE_TEXTS.md) |
| MCP | MCP Manager for official servers (tiers, logs, approvals), and CareerOS's own 6 MCP servers for Claude Desktop / Claude Code with scoped tokens — [docs/MCP_ARCHITECTURE.md](docs/MCP_ARCHITECTURE.md) |
| Portfolio | Entries from your repos and verified projects, published only as a GitHub pull request you approve, and a health check of how each project is presented — [docs/PORTFOLIO.md](docs/PORTFOLIO.md) |
| Approvals | Every external action (send, publish, external MCP tool) shows its exact content and runs once, only after you approve |
| Skill Gap Analysis | What your target roles ask for, counted per employer from saved posts, next to what your confirmed work shows |
| Job insights | Listing quality signals, questions to ask, a suggested approach, and what the post says about team and growth, quoted |
| Work Journal | A private record of your work and meetings, and review drafts where every point names its record — [docs/WORK_JOURNAL.md](docs/WORK_JOURNAL.md) |
| Dashboard and analytics | A daily list of what is due. Applications by source, place, score and resume with sample sizes and ranges; jobs, skills, learning, goals and freelance work: all counted from your records |

## Hiring posts

*Hiring feed* reads openings that people announce in posts. Paste a post, add a picture or file, send selected text with the small browser button, let CareerOS read job alerts from a Gmail label you choose, or switch on Mastodon, Bluesky, Hacker News and news feeds. Each detail is shown with the words it comes from. Formal jobs and hiring posts stand in one list, with a match, a separate risk level and every source. LinkedIn, Naukri, Indeed and similar sites are never read automatically. Set-up, schedule, API and limits: [docs/HIRING_POSTS.md](docs/HIRING_POSTS.md).

## Quick start (development)

Requirements: Node 22+, pnpm 10, MongoDB 7, Redis 7 (optional: a free OpenRouter key for AI).

```bash
pnpm install
cp .env.example .env    # set CAREEROS_MASTER_KEY
docker compose up -d mongo redis    # needs ~/.config/careeros/master.key; MongoDB is on 127.0.0.1:27018 (see docs/LOCAL_SETUP.md)
pnpm build
pnpm --filter @careeros/api start      # http://127.0.0.1:4000/api/docs (Swagger)
pnpm --filter @careeros/web start      # http://localhost:3000
```

Open http://localhost:3000; the first account you create becomes the owner. Full instructions: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md). Keys and sign-ins, step by step: [docs/CONNECT_KEYS.md](docs/CONNECT_KEYS.md). Docker deployment: [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md). Take everything to another computer: [docs/MOVE_TO_ANOTHER_PC.md](docs/MOVE_TO_ANOTHER_PC.md).

## Repository layout

```
apps/api               NestJS 11 API + BullMQ worker (MongoDB, Redis)
apps/web               Next.js 16 / React 19 / Tailwind 4 UI (33 navigation items)
apps/browser-button    Small Chrome/Edge/Brave extension: sends selected text to CareerOS on your click
packages/shared        Types, zod schemas, matching, location tiers, dedup, interview bank
packages/ai            OpenRouter client, model choice, router, safety, prompts
packages/document-engine  Resume reading, templates, PDF/Word/picture rendering, reading files back
packages/mcp-servers   CareerOS MCP servers (jobs, profile, match, apply, outreach, notify): see docs/MCP_SERVERS.md
infrastructure/        Dockerfiles, backup/restore scripts
docs/                  Architecture, API, schema, integrations, security, test report
```

## Tests

```bash
pnpm test                                  # unit tests (packages + API)
pnpm --filter @careeros/api test:e2e       # API end-to-end against MongoDB
pnpm --filter @careeros/web test           # web component tests (Vitest + Testing Library)
pnpm --filter @careeros/web test:e2e       # browser end-to-end (Playwright/Chromium)
```

Latest results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md). Reports: [new design](docs/REDESIGN_REPORT.md), [hiring posts](docs/SOCIAL_DISCOVERY_REPORT.md), [Resume studio](docs/RESUME_STUDIO_REPORT.md).

## The QA agent

`careerways qa` tests the whole app in a private copy with its own database, invented persons and no internet, and writes a report as a web page. It never touches your real app, your data or an outside service. Bugs that you approve can be repaired on a branch of their own.

```bash
node qa/scripts/install.mjs   # once: puts the command "careerways" into ~/.local/bin
careerways qa --quick         # the most important things
careerways qa                 # everything
careerways qa --help
```

More: [qa/README.md](qa/README.md).

## Principles

- No scraping of login-walled sites and no getting around CAPTCHAs, rate limits or terms of service.
- No invented facts: generated documents only use profile facts, and unverified items are flagged.
- Nothing is sent or submitted without your explicit approval.
- All AI goes through OpenRouter, with free models only unless you change that. Your private texts go only to models that keep nothing, without your contact details, and only after you allowed it. Without a key, rules and templates do the work.
- Secrets are encrypted at rest (AES-256-GCM); exports scrub them.

See [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) for what is verified, what needs credentials, and known limitations.
