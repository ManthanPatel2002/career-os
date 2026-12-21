# CareerOS — AI Job Researcher & Career Management System

A private, self-hosted workspace for one person's job search: research jobs from **permitted** sources, score them against a **verified** career profile, tailor resumes and cover letters, track applications and recruiters, prepare for interviews, and see honest analytics.

> The match score is a deterministic, explainable measure of how well your verified profile fits a job's text. It is **not** a probability of being hired.

## What it does

| Area | Highlights |
| --- | --- |
| Career profile | Resume upload (PDF/DOCX), heuristic or LLM parsing, every fact labelled *verified / extracted / user / missing*, GitHub import |
| Job research | 10 automated sources with official APIs or feeds (Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy, Adzuna, Jooble, Google CSE, Greenhouse/Lever/Ashby boards, RSS, HN hiring) + manual deep links for LinkedIn, Naukri, Indeed, Wellfound, Upwork… |
| Location priority | Ahmedabad → Gandhinagar → Gujarat → India → Remote India → International remote, each a separate section |
| Matching | Weighted 30/20/15/15/10/5/5 (skills, experience, projects, responsibilities, seniority, location, other), with matched/missing skills and reasons |
| Resume Studio | Versions, compare, ATS-safe DOCX/PDF export, tailored resumes, cover letters, application answers (draft → approve) |
| Pipeline | Kanban tracker with duplicate detection; "Applied" requires you to confirm you submitted it yourself |
| Recruiter CRM | Contacts, communications, follow-ups, outreach drafts with channel limits; never sent automatically |
| Email | Gmail send-only OAuth; every message needs a preview and a single-use approval token |
| Interviews | Question bank + profile-based questions, practice with key-point feedback, weak areas |
| AI assistant | Orchestrator + 9 specialist agents, RAG over your own documents with sources and prompt-injection warnings |
| Automation | BullMQ schedules (min. hourly), retries, dead-letter queue, catch-up of missed runs |
| Analytics | Funnel, rates, sources, score vs. response, skill gaps, AI usage — all counted from your records |

## Quick start (development)

Requirements: Node 22+, pnpm 10, MongoDB 7, Redis 7 (optional: Ollama).

```bash
pnpm install
cp .env.example .env    # set CAREEROS_MASTER_KEY
docker compose up -d mongo redis
pnpm build
pnpm --filter @careeros/api start      # http://127.0.0.1:4000/api/docs (Swagger)
pnpm --filter @careeros/web start      # http://localhost:3000
```

Open http://localhost:3000; the first account you create becomes the owner. Full instructions: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md). Docker deployment: [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md).

## Repository layout

```
apps/api               NestJS 11 API + BullMQ worker (MongoDB, Redis)
apps/web               Next.js 16 / React 19 / Tailwind 4 UI (23 pages)
packages/shared        Types, zod schemas, matching, location tiers, dedup, interview bank
packages/ai            LLM providers (Ollama, OpenAI-compatible, Anthropic), router, safety, prompts
packages/document-engine  Resume extraction (PDF/DOCX) and DOCX/PDF rendering
packages/mcp-servers   CareerOS MCP servers (jobs, profile, match, apply, outreach, notify): see docs/MCP_SERVERS.md
infrastructure/        Dockerfiles, backup/restore scripts
docs/                  Architecture, API, schema, integrations, security, test report
```

## Tests

```bash
pnpm test                                  # unit tests (packages + API)
pnpm --filter @careeros/api test:e2e       # API end-to-end against MongoDB
pnpm --filter @careeros/web test:e2e       # browser end-to-end (Playwright/Chromium)
```

Latest results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Principles

- No scraping of login-walled sites and no getting around CAPTCHAs, rate limits or terms of service.
- No invented facts: generated documents only use profile facts, and unverified items are flagged.
- Nothing is sent or submitted without your explicit approval.
- Personal data goes to a hosted LLM only if you give that provider consent; local Ollama is the default.
- Secrets are encrypted at rest (AES-256-GCM); exports scrub them.

See [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) for what is verified, what needs credentials, and known limitations.
