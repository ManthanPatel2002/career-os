# CareerOS – Implementation Plan

AI Job Researcher & Career Management System for Manthan Patel.
Plan date: 2026-12-21 · Status: **Profile answers received; waiting for your machine to connect (§0)**

---

## 0. Where this will be built

This plan was written in a **cloud container**, not on your Ubuntu machine. It has Node 22, pnpm 10, Docker and Redis 7, 4 CPUs, 15 GB RAM and no GPU. It does **not** have MongoDB or Ollama installed, and it is not your laptop. Your M0 rule says to inspect *your* machine, so there are two ways to run the build:

| Option | How it works | Trade-off |
|---|---|---|
| **A. Build on your Ubuntu machine (recommended)** | You connect your computer to this session (Claude desktop app → Settings → Claude Code → Remote Control, then share a folder such as `~/projects`). Claude then runs the M0 inspection on your real hardware and builds there. | Uses your real RAM/GPU to pick the Ollama model. Your resume stays local. |
| **B. Build here, then push to GitHub** | Claude builds and tests in this container (MongoDB and Redis run in Docker) and pushes to a private repo. You run `git clone` and `docker compose up` on your laptop. | Faster to start. The Ollama model choice and the real-hardware checks still have to happen on your machine. |

---

## 1. Profile seed (CV + your answers 2026-12-21 + GitHub review)

Stored as **user-confirmed** where you answered. Items marked "user-entered, no code evidence" are kept in the skills list, but the grounding guard will not write project bullets or claims for them until you add evidence.

- **Headline:** Full Stack AI Engineer · Ahmedabad 382330 · **4 years** of experience (Jan 2023 – present)
- **Experience:** Esparkbiz Technologies, Ahmedabad, Jan 2023 – Present. *Open question:* the CV lists the job title as "Jr Software Engineer". Should the experience entry also say "Full Stack AI Engineer", or keep the official title and use the new one only as the headline?
- **Employer projects (Esparkbiz):** CRM 2.0 (Aug 2023 – Present) and Hospital Management System (Oct 2025 – Present, confirmed at Esparkbiz)
- **Education:** B.E. Information Technology, LDRP-ITR Gandhinagar, 2019–2023, CGPA 8.40

### Personal projects found on GitHub (ManthanPatel2002)
| Repo | What it is (from the code) | Evidence for |
|---|---|---|
| `retcom-stock-market` (public) | Python 3.12 market-data and agent library: data-provider gateway with adapters, news sync, job queue + scheduler, backtesting, **hybrid RAG** (Qdrant, fastembed bge-small + BM25, golden-set evaluation), **multi-agent system** (registry, consensus, review, lineage) | RAG, multi-agent AI, Python, Qdrant, PostgreSQL, Alembic, schedulers |
| `retcom-backend` (public) | FastAPI + PostgreSQL API: argon2/JWT auth, Redis, Web Push notifications, WebSockets, advisor chat orchestrator with intents and memory, **LLM provider abstraction** (Anthropic provider, pricing/cost tracking, fake provider for tests) | FastAPI, LLM integration, cost tracking, auth, WebSockets |
| `retcom-frontend` (public) | React + TypeScript + Vite trading UI: TanStack Query, Zod contract tests, lightweight-charts, advisor chat, paper trading desk, Vitest | React, TypeScript, Zod, Vitest |
| `manthan-portfolio` (private) | Portfolio site: React/Vite with prerendering, Express + Prisma + PostgreSQL API, Docker, GitHub Actions CI, deployed on Render + Neon, backup/restore scripts | Express, Prisma, Docker, CI/CD, deployment |
| `users-crud-operation` (public) | Express + MongoDB (Mongoose, Joi) API with a Next.js + Tailwind frontend | MongoDB, Next.js, Tailwind |

### Skills
- **CV + code evidence:** JavaScript, TypeScript, React, Next.js, Node.js, Express, Prisma, Sequelize, Mongoose, PostgreSQL, MongoDB, MySQL, Redis, Citus, Kafka, RabbitMQ, Debezium, Flink, Twilio, Telnyx, RingCentral, Zoom, WebRTC, SIP, Python, FastAPI, RAG (hybrid retrieval, Qdrant), multi-agent systems, LLM integration (Claude API), Docker, GitHub Actions, Zod, TanStack Query, Vitest
- **User-entered, no code evidence yet:** NestJS, LangChain, LangGraph. Neither NestJS nor LangChain/LangGraph appears in any of your repos' code; LangChain/LangGraph appear only in knowledge notes. CareerOS itself will be built on NestJS, which will give you real evidence for it.

### Still open (asked again in the app, not blocking)
- Expected CTC, notice period, open to relocation outside Gujarat?
- LinkedIn profile URL.
- `retcom-stock-market`'s RAG config says it was tuned for a **6 GB RAM machine**. If that's your laptop, the local LLM plan changes (see §2).

---

## 2. Decisions locked in (routine engineering calls, no input needed)

| Area | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | Fast, simple, matches the prompt |
| Web | Next.js 15 App Router, Tailwind, shadcn/ui (Radix), TanStack Query, RHF + Zod, Recharts | Accessible components that you own, no lock-in |
| API | NestJS 11, REST `/api/v1`, Swagger, class-validator DTOs | Required stack |
| DB | MongoDB 7 + Mongoose, migrations with `migrate-mongo` | Required stack |
| Vectors | **MongoDB itself** (embeddings stored on `knowledge_chunks` + in-process cosine search) behind a `VectorStore` interface. Adapters for Qdrant or Atlas Vector Search later | Your data is tiny (hundreds of chunks), so a separate vector DB is not worth running |
| Queue | Redis 7 + BullMQ (job schedulers, retries, DLQ queue) | Required stack |
| Auth | Email + password (argon2), httpOnly session cookie, refresh rotation, CSRF double-submit token, Helmet, throttler | Single user now, multi-user safe later (every doc has `userId`) |
| Secrets at rest | AES-256-GCM, master key from `.env` (`CAREEROS_MASTER_KEY`) | For API keys and OAuth tokens |
| LLM | `LlmProvider` interface: Ollama, OpenAI-compatible (Groq, OpenRouter, Together, LM Studio), Anthropic. Per-task model routing, Zod-validated JSON output, retry/timeout/fallback, usage + cost log | Free-first, nothing hard-wired |
| Local model | Decided in M0 from real hardware. 16 GB+ RAM: `qwen2.5:7b-instruct` (q4). 8 GB: `qwen2.5:3b`. **≤6 GB: no local generation model** (it would starve MongoDB, Redis and the browser); use only local embeddings (`fastembed` bge-small, as in Retcom) and a free hosted model (Groq/OpenRouter) after you give consent | Keeps the app usable on small machines |
| Docs in | `pdf-parse` / `unpdf` for PDF, `mammoth` for DOCX | Maintained, pure JS |
| Docs out | `docx` for DOCX; PDF from HTML templates via Playwright `page.pdf()` | One template set produces both formats |
| Tests | Jest (api), Vitest + Testing Library (web), Supertest + `mongodb-memory-server`, Playwright E2E | Real DB in integration tests |
| UI theme | Dark-first, near-black `#0B0A10` surfaces, violet `#8B5CF6` primary, rose-red `#F43F5E` for alerts and high-match, Inter + JetBrains Mono | Original look, per the brief |

---

## 3. Architecture

```
apps/web  (Next.js)  ──REST/cookie──►  apps/api (NestJS)  ──►  MongoDB
                                         │   ├─ BullMQ ◄──► Redis
                                         │   ├─ packages/ai  ──► Ollama / OpenAI-compat / Anthropic
                                         │   ├─ packages/document-engine (parse + export)
                                         │   └─ job-source adapters ──► Adzuna, Jooble, Remotive, Greenhouse, Lever, RSS …
                                         └─ storage/ (resumes, exports; outside git, path in .env)
apps/worker (same Nest codebase, worker entrypoint: runs BullMQ processors and schedulers)
packages/shared (Zod schemas + types shared by web/api), packages/config (eslint, tsconfig)
```

**Key rules**
- Business logic lives in Nest services. The UI only calls the API.
- Every external source sits behind a `JobSourceAdapter` with `capabilities()`, `search(query)`, `fetchById()`, `healthCheck()`, `normalize()`.
- Every AI agent is a plain service with a typed input, a Zod-validated output, and an `evidence[]` list of source IDs. An orchestrator calls the specialist agents. LangGraph.js is **not** used at first. It is added only if the approval-checkpoint workflows in M6/M8 become hard to manage.
- Untrusted text (job descriptions, pasted posts, uploaded docs) is always wrapped in delimited data blocks. Agents are told it is data, and outputs are checked so that every claim maps to a verified profile item.

---

## 4. Data model (main collections)

`users, sessions, career_profiles, profile_items` (experience / skill / education / cert / project / achievement, each with `verification: verified|extracted|user|missing` and `evidence[]`), `resumes` (file + parsed JSON + version chain), `github_repositories, career_documents, job_sources` (config, encrypted creds, health), `job_searches, jobs` (normalized; `fingerprint`, `canonicalUrl`, `status: active|possibly_active|expired|closed|unverified`, `firstSeenAt`, `lastVerifiedAt`, `locationTier 1–6`, `kind: job|freelance|contract|hiring_post`), `job_matches` (factor scores, weights snapshot, explanation), `applications` (status, resumeVersionId, docs, timeline), `application_documents, recruiters, outreach_messages, email_accounts, email_messages, interviews, interview_sessions, ai_conversations, ai_usage, knowledge_chunks, automation_rules, automation_runs` (`scheduledFor`, `startedAt`, `status`, `missed`), `notifications` (dedupe key), `audit_logs, settings`.

Indexes: unique `(userId, source, externalId)`, unique `(userId, canonicalUrl)` (sparse), text index on job title/company/description, `(userId, locationTier, postedAt)`, `(userId, status)` on applications, TTL on sessions. Soft delete with `deletedAt` on user-owned data.

**Dedup pipeline:** (1) source + externalId → (2) canonical URL → (3) company + normalized title + location with description similarity ≥ 0.9 (MinHash/Jaccard on shingles) → merged as *same vacancy, new source link*. Otherwise the two are kept separate.

**Location tiering:** a gazetteer of Gujarat cities with aliases (Ahmedabad / Amdavad / GIFT City → Gandhinagar, …) plus remote detection gives tiers 1–6, which drive the six job sections.

---

## 5. Matching engine

The score is deterministic. The LLM is used only to extract structured requirements from a job description (with a regex/keyword fallback when no LLM is available) and to write the explanation text.

| Factor | Weight | Computation |
|---|---:|---|
| Skills | 30 | Required skills matched against verified skills (synonym map: "React.js" = "ReactJS"; required counts 2× preferred) |
| Experience | 20 | Required years against verified years; linear falloff outside the range |
| Projects | 15 | Embedding similarity of the job description to project summaries, top 3 |
| Responsibilities | 15 | Embedding similarity of responsibility bullets to experience bullets |
| Seniority | 10 | Seniority ladder distance (intern … lead) |
| Location/mode | 5 | Tier and preference table |
| Other | 5 | Degree, certifications, notice period, salary overlap |

Weights can be edited in Settings and are saved with each match. The UI labels the result a **"Profile match"**, never a hiring probability. Without embeddings, the two similarity factors fall back to TF-IDF cosine.

---

## 6. Job sources: what can really be connected

To be re-verified against live docs in M3. The UI shows each source as `Connected / Needs credentials / Manual only / Not supported`.

| Source | Expected access | Plan |
|---|---|---|
| Adzuna | Free API, needs `app_id` + `app_key`, has an India endpoint | Full adapter |
| Jooble | Free API key on request | Full adapter |
| Remotive | Public JSON API, attribution required, low rate | Adapter (remote tier) |
| Arbeitnow, RemoteOK, Himalayas | Public feeds/APIs | Adapters (remote/international) |
| Greenhouse boards | Public `boards-api` per company | Adapter + company watchlist (e.g. Ahmedabad product companies you add) |
| Lever postings | Public per company | Adapter + watchlist |
| Ashby / Workable / SmartRecruiters public boards | Public per company | Adapters when time allows |
| HN "Who is hiring" (Algolia API) | Public | Freelance/remote adapter |
| Public RSS feeds (e.g. WeWorkRemotely) | Public | Generic RSS adapter |
| Google-indexed career pages | Needs Google Programmable Search key (100 free queries/day) | Optional adapter, blocked without key |
| LinkedIn, Indeed, Naukri, Glassdoor, Foundit, Instahyre, Hirist, Cutshort, Internshala, Wellfound | No public search API; scraping is against their ToS | **Manual only:** URL import (fetch only if the page is public and robots.txt allows it), paste JD, "Open search on site" deep links prefilled with your titles and locations |
| Upwork / Freelancer / Fiverr | Upwork API needs approval; others are restricted | Manual import; Freelancer public API checked in M3 |
| LinkedIn hiring posts | No API | Paste post text or URL → LLM extraction → freelance pipeline + outreach draft |

---

## 7. Agents

Orchestrator ("Career Researcher") → intent classification → calls one or more of: Resume, Discovery, Matching, Portfolio/GitHub, Application, Recruiter Research, Outreach, Interview, Analytics. Each specialist is a Nest service that can also be called directly from its own page. The chat assistant uses RAG over verified profile chunks only and cites sources in the answer.

**Grounding guard (used by every generator):** the generated output is parsed into claims, each claim must point to a `profile_item` id, and any number or metric not present in the evidence is removed and flagged in the review screen.

---

## 8. UI map (23 nav items, each a working page)

Sidebar groups: **Overview** (Dashboard, Career AI Assistant, Analytics) · **Discover** (Job Research, Ahmedabad, Gandhinagar, Gujarat, India, Remote, Freelance, Contract, LinkedIn Hiring Posts, AI Matches) · **Me** (Career Profile, Resume Studio, Portfolio & GitHub) · **Pipeline** (Applications [Kanban / Table / Calendar], Recruiter CRM, Email Center, Interview Prep) · **System** (Integrations, Automation, Settings).

Shared components: JobCard with match ring and source badges, MatchExplanation drawer, VerificationBadge, an empty state with a real next action on every page, skeleton loaders, error boundary with retry, and a command palette (⌘K).

Dashboard widgets are computed from Mongo aggregations only. When the count is zero, the widget shows 0 and a call to action, never sample numbers.

---

## 9. Milestones (build order, each ends with tests, docs and a status report)

| # | Scope | Done when |
|---|---|---|
| **M0** | Machine inspection, monorepo, lint/format/tsconfig, docker-compose (mongo, redis, optional ollama), `.env.example`, docs skeleton, CI script | `pnpm build && pnpm test` green; `docker compose up` gives healthy API at `/api/v1/health` |
| **M1** | Auth (register/login/logout/refresh, CSRF, throttle), app shell + all 23 routes, Career Profile CRUD for all 20 sections, resume upload (PDF/DOCX, 5 MB, magic-byte check) | E2E: register → login → edit profile → upload resume |
| **M2** | Resume parsing (heuristic + optional LLM), Verification screen (accept/edit/reject per item), resume versions, GitHub import (public via username; token-based private, encrypted), portfolio editor | Your actual CV parses into the items in §1; E2E verify flow passes |
| **M3** | Adapter framework, source settings UI, health checks, Adzuna/Jooble/Remotive/Arbeitnow/RemoteOK/Greenhouse/Lever/HN/RSS; manual URL + paste import | Unit tests on recorded fixtures (labelled as mocks) + live smoke test per source that has creds, result recorded in TEST_REPORT |
| **M4** | Discovery engine: search profiles (titles × tiers), normalization, location tiering, dedup, expiry re-check, freelance/hiring-post pipeline, search history | Ahmedabad/Gandhinagar/Remote sections populated from *live* sources |
| **M5** | `packages/ai` providers, usage/cost log, Ollama setup, embeddings + VectorStore, RAG, orchestrator + agents, matching engine + explanation | Matching unit tests with known inputs → known scores; AI output schema tests |
| **M6** | Resume Studio (tailor, diff view, review, PDF/DOCX export), cover letters, application answers, grounding guard | Exported PDF/DOCX opened and checked; no-fabrication tests pass |
| **M7** | Applications: Kanban (dnd-kit), table, calendar, activity log, follow-ups, duplicate detection, Assisted/External Apply flows with confirmation modal | E2E create → move status → follow-up reminder |
| **M8** | Recruiter CRM, outreach generator with rate guard, LinkedIn manual-send flow, Gmail OAuth (`gmail.compose`, `gmail.send`, optional `gmail.readonly`), draft-first with approval screen | Approval tests pass; live Gmail **blocked until you create a Google OAuth client** |
| **M9** | BullMQ schedulers: daily discovery, matching, expiry checks, follow-ups; missed-run detection on boot; DLQ; notifications (in-app + Web Push), daily report | Worker E2E with real Redis; missed-run test |
| **M10** | Interview prep (question banks per skill, job-specific, mock interview chat, feedback, weak areas), analytics (funnel, by source/tier, skill-gap trends, weekly report) | E2E generate prep + mock session |
| **M11** | Security review (OWASP checklist, dependency audit), `mongodump` backup/restore scripts with encryption, structured logging (pino), perf pass, PRODUCTION_DEPLOYMENT.md (Docker images, reverse proxy, TLS) | Full regression green; docs complete |

Realistic size: about 250–350 files. Work proceeds milestone by milestone with a commit per milestone, and each milestone report follows the §37 format from your brief.

---

## 10. What I'll need from you (only when that milestone arrives)

| Needed for | Item | Required? |
|---|---|---|
| Start | Option A (connect your machine) or B (build here + private GitHub repo) | **Yes** |
| M2 | GitHub username; optional fine-grained read-only token for private repos | Username yes |
| M2 | Answers to §1 questions | Yes (can be done in-app) |
| M3 | Adzuna app_id/key (developer.adzuna.com), Jooble key (jooble.org/api/about) | Recommended, both free |
| M3 | Google Programmable Search key + engine id | Optional |
| M5 | Groq/OpenRouter key as a cloud fallback, **and consent** to send resume data to it | Optional; local Ollama is the default |
| M8 | Google Cloud OAuth client (Desktop/Web) with Gmail API enabled | Optional; email works draft-only without it |
| M9 | Preferred daily run time (default 08:00 IST) | Optional |

Keys are entered in the Integrations page (encrypted) or `.env`, never in chat or git.

---

## 11. Non-negotiables built into the code

- No scraping behind login/CAPTCHA, and no automated submission or messaging on LinkedIn, Naukri or Indeed.
- Every send or submit action needs an explicit confirm modal showing the exact payload, and is audit-logged.
- No fabricated jobs, metrics or dashboard numbers. Mocks exist only in tests, inside a `__fixtures__` folder, and are labelled.
- Personal documents go to cloud LLMs only when a per-provider consent toggle is on.
- An integration shows "Connected" only after a live `healthCheck()` succeeds.
