# Architecture

CareerOS is a single-user (multi-account capable) web application. Everything runs on machines you control; external calls happen only for job-source APIs you enable, Gmail (if connected), GitHub (if configured) and hosted LLMs (only with your consent).

```
Browser ──HTTPS──> Next.js web (apps/web, :3000)
                     │  /api/v1/* runtime proxy (same origin → first-party cookies)
                     ▼
                   NestJS API (apps/api, :4000) ──> MongoDB (data, files metadata, vectors)
                     │        │                 └─> local storage dir (resumes, documents)
                     │        └─ BullMQ ──> Redis ──> Worker (in-process or apps/api/dist/worker.js)
                     ├─> Job-source adapters (official APIs/feeds only)
                     ├─> LLM router ──> OpenRouter (free models only, unless you change it)
                     ├─> Gmail API (sending; reading answers only if allowed)
                     └─> GitHub REST API (public repos; optional token)
```

## Packages

| Package | Responsibility |
| --- | --- |
| `@careeros/shared` | Browser-safe constants (`dist/constants`), zod schemas, location-tier classifier driven by each user's home country and priority areas, career fields, skill normalisation and aliases, requirement extraction, deterministic matching, job de-duplication keys, interview question bank, text chunking and cosine similarity |
| `@careeros/ai` | `OpenRouterClient` (chat, decisions, model lists, key state), model needs and ranking, `LlmRouter` (three text classes, free-only locks, two tries, structured output checked with zod), safety (`wrapUntrusted`, `detectInjection`, `checkGrounding`), prompt templates |
| `@careeros/document-engine` | Type sniffing, PDF (unpdf) and DOCX (mammoth) text extraction, heuristic resume parser, 13 templates, PDF (pdfkit, own layout and embedded free fonts) and Word (docx) from one look, page pictures (`@napi-rs/canvas`), ZIP (`fflate`), `read-back.ts` and `file-check.ts`, which read a file again and compare it |
| `apps/api` | NestJS modules (below), Mongoose models, guards, audit log, BullMQ scheduler and worker |
| `apps/browser-button` | Browser extension without a build step: a right-click entry that sends the selected text to `/capture` with a key that can do nothing else |
| `apps/web` | Next.js App Router UI, React Query data layer, Tailwind 4 dark theme |

## API modules

`auth` (argon2id, sessions, CSRF) · `profile` (+ `/experience`, `/skills`, `/projects` … resources) · `resume` (import, drafts, fixed versions, templates, check, suggestions, tailoring, exports, connections) · `github` · `knowledge` (RAG index) · `job-sources` (adapters, discovery runs) · `jobs` (import, URL preview, expiry, joins and reposts) · `posts` (hiring feed, browser button, Gmail alerts) · `matching` · `documents` (tailored resume, cover letter, answers) · `applications` · `recruiters` (contacts) · `messages` (generator, `outreach` drafts) · `communications` (one history, email filing) · `email` (Gmail) · `interviews` · `agents` (assistant) · `automation` · `notifications` · `analytics` + `reports` · `ai` (OpenRouter, models, quota) · `research` (AI Job Researcher) · `system` (health, career documents, export/delete, audit log).

Cross-cutting: global `AuthGuard` (session cookie + CSRF on writes), `ThrottlerGuard` (300 req/min), zod validation pipe, `AllExceptionsFilter` (no stack traces to clients), `AuditService`, `CryptoService` (AES-256-GCM).

## Key flows

**Discovery.** `POST /job-search/run` (or the `daily_research` automation) calls each enabled adapter with your titles and tiers. Results are normalised, classified into a location tier, de-duplicated (canonical URL, then company+title+location key), stored with their source and terms, scored, and summarised per source (fetched / created / updated / duplicates / error). A failing source never fails the run; it is recorded.

**Research.** `POST /research` turns a sentence into a plan with rules (`packages/shared/src/research.ts`) and starts a run in the background. `modules/research/research.service.ts` asks at most four sources at a time through `job-sources`, writes each step to `research_events`, and adds each opening once to `research_runs.results`. `ai-work.ts` is the only part that asks a model, through `AiService`; when it cannot, the work waits (`resumeAi`) and the run still finishes. `report.ts` counts the numbers. `research_sync` holds the last good scan for each saved search and source, `raw_items` the original words. The page reads live steps from `/research/:id/stream` and asks again every few seconds if the stream is blocked. A detail you correct (`modules/jobs/corrections.ts`) wins over every later scan and reading.

**Hiring posts.** `posts.ts` in `@careeros/shared` decides by rules what a post is and reads its details with quotes; it is a pure function and needs no model. `modules/posts/posts.ts` is the one door for all ways in: paste, file, `posts/capture.ts` (browser button), `posts/alerts.ts` (Gmail labels) and the post sources of `job-sources`. Each post becomes a `source_records` entry with its unchanged text; clear openings become `jobs` with `origin: post`. `modules/jobs/lifecycle.ts` joins copies, notes reposts, closes, and undoes a join from `opportunity_merges`; it also runs the evening round. Risk (`trust`) is stored apart from the match. See [HIRING_POSTS.md](HIRING_POSTS.md).

**Matching.** `computeMatch` in `@careeros/shared` is a pure function (algorithm `v8-deterministic`). Requirements extracted from the job text are compared with your profile. Eight weighted components (default 25/20/15/15/10/5/5/5: skills, experience, projects, responsibilities, seniority, location, pay, other) produce a 0–100 score, matched and missing skills, concerns and reasons. Verified skills count fully, unverified (extracted) matches count at 60% and are listed so you can verify them. When few skills are detected, the skill component is blended toward a low prior, so one generic keyword cannot dominate. A **role-fit** check (job title against your target titles, headline and past roles) scales experience, seniority, projects and responsibilities, so an off-field job (e.g. customer service for an engineer) scores low even if its years match. An LLM may write a narrative explanation, but never changes the number. Changing weights or the algorithm version triggers recomputation.

**Pay.** `extractSalary` reads the source's own salary field first, then the description. `payFit` compares it with your expected minimum only in the same currency; pay in another currency scores a neutral 0.6. What a listing does not say, pay included, has no weight and gives no points (`matchListing`), so silence is neither rewarded nor punished.

**Skill intelligence.** `role-profile.ts` groups saved posts by role title and counts each skill once per employer, so one employer with fifty posts does not set the picture. `roleGap` compares that with your confirmed skills and their evidence. Changes over time are reported only with 30 employers in both periods and ranges that do not overlap.

**Job insights.** `job-quality.ts` works out listing signals, quotes, questions and a suggested approach from stored facts, on read and without AI. A warning needs the request itself in the sentence and always quotes it; anti-scam notices and product names do not trigger it.

**Rates.** `outcomes.ts` reads an application's status history, so a rejection after an interview still counts as an interview. `stats.ts` gives a 95% Wilson range, no percentage under 10 records, and calls one group better only when the ranges do not overlap.

**Agents.** `common/agent-run.ts` opens a run (AsyncLocalStorage) for a chat or an `@AgentTask` endpoint and collects tool steps and model calls into `agent_runs`. `modules/agents/tools.ts` is the only place agents reach other modules. `modules/companies/research.ts` reads public pages through `common/public-fetch.ts` (https only, public addresses only, robots.txt). See [AI_AGENT_ARCHITECTURE.md](AI_AGENT_ARCHITECTURE.md).

**Companies and contacts.** `companies` holds the ones you chose. Open roles, contacts, applications, skills and pay are counted on read by normalised name plus your aliases; nothing is stored twice. A stage move is suggested from your records and made only when you click. Contacts of every category share one collection (`recruiters`), served at `/contacts` and `/recruiters`. Joining two contacts moves their history and links to the one you keep and stores a copy of the other in `contact_merges`, from which it can be undone.

**Growth.** `growth.ts`, `competencies.ts` and `rubric.ts` in `@careeros/shared` hold the rules for progress, pace, plans, revision and answer scoring as pure functions. `modules/growth` reads and stores; progress and skill states are worked out on read, so a goal moves as soon as work is confirmed. See [GROWTH.md](GROWTH.md).

**Work journal.** `journal.ts` in `@careeros/shared` sorts pasted notes, builds review drafts and promotion areas from records, and checks edited text, all as pure functions. `modules/journal` gathers the records and applies the privacy rules in one place (`records()`): sensitive entries are left out for every use. See [WORK_JOURNAL.md](WORK_JOURNAL.md).

**Data upgrades.** `database/upgrades.ts` runs at start. It only fills fields that are missing, or replaces settings still equal to an old default, so it is safe to repeat.

**Resumes.** Facts live in the profile, wording in the resume. A draft (`resumes`) holds the wording and a copy of the facts it shows, so it does not change with the profile; differences are offered. `buildResume` in `@careeros/shared` turns both into one document, and every file, preview and check starts from it. Approving or sending writes a complete `resume_versions` record that nothing rewrites. `rev` refuses a save from an older window. `exports.ts` makes files in the background, once per content, and keeps the exact file of an email approval; its checksum is compared before sending. `spelling.ts` runs `harper.js` in its own thread. See [RESUME_STUDIO_REPORT.md](RESUME_STUDIO_REPORT.md).

**Documents.** Generation uses only profile facts (`GenerationContext`). LLM output is checked by `checkGrounding` for organisations, numbers and years that are not in the profile; anything unsupported is flagged. Without an LLM, deterministic templates are used. Documents are drafts until approved; editing increments the version.

**Applications.** Tracking a job creates an application (duplicate → 409 unless forced). Moving to *Applied* requires `confirmSubmittedByUser: true`, which sets `appliedAt` and a 7-day follow-up. `applicationQuality` works out ten checks from the current records; you can tick only what CareerOS cannot check, a tick lapses when the fact behind it changes, and the result is saved with the submission.

**Email.** `POST /email/preview` stores the exact payload and returns a single-use approval token (15 min). `POST /email/send` re-hashes the payload, checks the token and only then sends through Gmail; resumes and letters are rendered at the preview and stored, so the file that goes out is the file you could open before approving.

**Automation.** Rules are BullMQ job schedulers in the user's time zone. Each execution is idempotent per (rule, scheduled time, trigger), retried 3× with backoff, then moved to a dead-letter queue with a notification. On start the scheduler records or catches up runs missed while it was down (catch-up within 20 h, older ones recorded as *missed*). When Redis is unavailable, "Run now" executes inline.

**Assistant.** See [AI_AGENT_ARCHITECTURE.md](AI_AGENT_ARCHITECTURE.md).

## Web app

- All API calls go to `/api/v1/*` on the web origin; `src/app/api/v1/[...path]/route.ts` forwards them to `API_INTERNAL_URL` at request time, so the session cookie stays first-party and one build works anywhere.
- `src/lib/api.ts` adds the `x-csrf-token` header from the `cos_csrf` cookie and redirects to `/login` on 401.
- Ten navigation workspaces (`components/shell.tsx`), plus detail pages for jobs, applications, companies and contacts, reports and login.

## Data and files

MongoDB holds all records ([DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)); uploaded files live in `STORAGE_DIR` (`resumes/`, `documents/`, `exports/`) with random names, referenced by `storagePath` fields that are never returned to the browser. Embeddings are stored with their chunks and scored in-process (a personal knowledge base is small); the `KnowledgeService` interface allows swapping in a vector database.
