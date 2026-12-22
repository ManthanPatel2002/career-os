# CareerOS codebase audit (v3 baseline)

Audited on 2026-12-22 at commit `ed6787c` on `main`. The audit read the source: schemas, services, controllers, packages and pages. README claims were not taken on trust.

## 1. Repository and stack

| Area | What the code uses |
| --- | --- |
| Monorepo | pnpm 10.28 workspaces: `apps/api`, `apps/web`, 7 packages under `packages/` |
| Backend | NestJS 11, Mongoose 8 (MongoDB 7), BullMQ 6 on Redis 7, zod 4 validation pipes |
| Frontend | Next.js 16.5 (App Router), React 19.3, Tailwind 4, React Query, sonner |
| AI | `packages/ai`: provider router (Ollama, OpenAI-compatible, Anthropic) with a consent gate for hosted providers; template fallbacks |
| MCP | `packages/mcp-client` (SDK 1.32, STDIO and Streamable HTTP, OAuth), `packages/mcp-servers` (6 servers, 36 tools) |
| Documents | `packages/document-engine`: PDF/DOCX parsing, DOCX/PDF export |
| Deployment | `docker-compose.yml` (mongo on 127.0.0.1:27018, redis, api, worker, web, optional ollama), master key from `~/.config/careeros/master.key` |

Size, counted in source:
- 27 API modules, about 8,700 lines;
- 7 packages, about 6,300 lines (tests excluded);
- 30 pages, about 4,600 lines;
- 40 MongoDB collections in `apps/api/src/database/schemas.ts` (934 lines).

## 2. Authentication and security controls (present)
- Session cookies with CSRF (`cos_csrf` cookie plus `x-csrf-token` header). Registration can be closed with `ALLOW_REGISTRATION`; the first account becomes the owner (`auth.ts:47`).
- MCP personal access tokens: `cos_pat_` prefix, sha256-hashed, scopes read/prepare/send_approved, and a `@TokenScope` allowlist per route.
- Secrets are encrypted with `CAREEROS_MASTER_KEY` and masked in API responses. MCP logs redact arguments.
- Three-tier approvals (`modules/approvals`): sensitive actions need a session-only decision and a one-time code. Executors verify and consume the approval before acting.
- Data export (`GET system/data/export`) and deletion (`POST system/data/delete`) exist.
- Every collection carries `userId`, so the data model is ready for more than one user, although the product is single-owner today.

## 3. Domain implementation, by module

| Module | State | Evidence |
| --- | --- | --- |
| profile / resume / github | Working | `profile_items` (6 types, verification state, `source`, `evidence[]`). Resume upload, parse and explicit-choice import. GitHub sync with the user's own token |
| job-sources / jobs | Working | 20+ adapters in `packages/integrations` with capability data. Dedup. Location tiers. Freshness and expiry statuses. Company boards (Greenhouse/Lever/Ashby/Recruitee) |
| matching | Working (v3) | Deterministic 7-factor score (`packages/shared/src/matching.ts`), role fit with specialisations, explanations |
| applications / apply | Working | 11-status tracker, activity log. 10-step Apply assistant with validate (job open, approved resume, duplicates, unsupported claims) and modes A–D. Never auto-submits |
| documents / resume studio | Working | Grounded resume versions and cover letters with `groundingIssues`. DOCX/PDF export |
| recruiters / messages / email | Working | Recruiter CRM with dedup indexes. Message generator A–H × 3 variants. Gmail send-only OAuth behind approval |
| interviews | Partial | Interviews, prep packs, practice answers and weak areas. No structured mock-interview session with a rubric |
| freelance | Partial | Freelance pipeline and proposals with Upwork MCP. No clients, projects, invoices or payments |
| portfolio | Working | Approved-PR publishing to the user's repo. Writes in the target file's own shape |
| knowledge | Working | Chunks with embeddings in MongoDB, local hashing fallback, hybrid search. Indexes profile, profile items, skills, GitHub, application documents, documents and interview practice |
| agents | Partial | 10 registered agents (`agents.ts:18`) with **keyword regex routing** (`classifyIntents`). No per-agent structured I/O, run log, prompt versions or evaluation |
| automation | Working | 8 task types (`shared/src/schemas.ts:302`), BullMQ, runs with attempts and idempotent upserts, scan schedule 08:00–21:00 IST |
| analytics / reports | Working | Dashboard, funnel, source performance, daily/weekly reports, failed-source labels |
| mcp / accounts / approvals | Working | Server registry, tool discovery, permissions, execution logs, OAuth/DCR, untrusted-content handling |

## 4. Problems found

### Hard-coded assumptions (block "useful to other professionals")
- **Location model is fixed to one person's geography.** `LOCATION_TIERS` and their labels and slugs in `shared/src/constants.ts` (Ahmedabad, Gandhinagar, Gujarat…), the classifier in `shared/src/location.ts`, the adapters, the nav in `components/shell.tsx` and `jobs/[segment]` all assume Gujarat. Another user cannot define their own cities.
- **Software-engineering bias.**
  - `TECH_ROLE` and `SPECIALISATIONS` in `matching.ts` treat software as "the field".
  - `DEFAULT_JOB_TITLES` (MERN-centric) are seeded by `auth/bootstrap.service.ts`.
  - The skill taxonomy (`shared/src/skills.ts`) has 86 entries: all technical except 6 communication skills. It has no business, leadership, management, design or domain categories.
- **Match weights** (`DEFAULT_MATCH_WEIGHTS`) have no compensation factor; salary appears only inside "other".

### Data model gaps
- `profile_items` has no:
  - STAR fields;
  - proficiency scale;
  - verified years or last-used date;
  - typed evidence links (`evidence` is free strings);
  - verification date.

  Certifications have no issuer, expiry, credential ID or verification URL fields.
- Companies are only strings (`company`, `companyNorm`) on jobs, applications and recruiters. There is no company entity or target-company pipeline.
- Contacts are recruiters only (`RECRUITER_STATUSES`). Interactions are an embedded `communications[]` array.
- Applications:
  - they reference a resume version and a cover letter that can change later, so nothing freezes what was actually sent;
  - confirmation is a boolean (`submittedConfirmedByUser`);
  - outcome is not tracked apart from status;
  - "researching" is missing from the lifecycle.
- `career_documents` has 5 categories, and no versions or tags.
- There are no collections for goals, plans, learning, the work journal, OKRs, meetings, freelance clients, projects or invoices.

### Agents and AI
- Agent routing is regex keyword matching. That is reliable without an LLM, but cannot handle multi-step requests or tool selection.
- There's no agent run audit (inputs, outputs, tools, duration) and no prompt versioning.

### Reliability and testing
- Tests: 170 automated (packages 94, API 49, web components 10, browser end-to-end 17). They all pass in the cloud sandbox. On the owner's PC, 168 passed (Playwright-dependent package tests are skipped there).
- There are no tests for the domains that don't exist yet. Mock providers are used only in isolated tests, and are labelled.
- Live GitHub sync can't run from the cloud sandbox (proxy 403). It works only on the owner's machine.

### Known external limits (not code defects)
- LinkedIn, Naukri, Wellfound, Foundit, Cutshort and Instahyre offer no individual job-seeker application API. Only assisted or manual workflows are legitimate.
- ESCO and O*NET hosts are not on this sandbox's network allowlist, so taxonomy data must be bundled or fetched on the owner's PC.
- Owner PC: 6.6 GB of RAM, so only small local models are realistic (`qwen2.5:3b`).
