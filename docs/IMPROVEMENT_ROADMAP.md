# CareerOS v3 improvement roadmap

Basis: `CODEBASE_AUDIT.md`, `CURRENT_FEATURE_MATRIX.md` and `BUSINESS_LOGIC_GAP_ANALYSIS.md` (gap ids G1–G21). Work happens on the branch `feature/careeros-v3`. It is pushed or merged only with the owner's approval.

## Principles
- **Extend, don't rebuild.** Keep the stack: NestJS, Mongo, BullMQ, Next. Keep every working route. New domains are new NestJS modules following the existing pattern: zod DTO → service → controller → `@TokenScope`.
- **Deterministic first.** Scores, gaps, health checks and analytics are pure functions in `packages/shared`, with unit tests. LLMs only extract and draft, and always have a template fallback. That matters on a 6.6 GB PC.
- **Evidence or nothing.** Every generated statement cites an evidence record. Numbers need a verified metric.
- **One approval path.** Every new external action goes through `approvals` (exact operation, destination, data, account, attachments).
- **Safe migrations.** Additive schema changes, one-time idempotent migrations recorded in `settings.migrations`, and no destructive data operations.
- **Each milestone ends runnable.** Builds pass, all tests pass, docs and `IMPLEMENTATION_STATUS.md` are updated, and a milestone report goes to the owner.

## Milestones

| M | Name | Gaps | Main deliverables | Ranking (benefit / complexity / risk) |
| --- | --- | --- | --- | --- |
| **V3-M0** | Foundation and generalisation | G1, G2, G8, G20 | Configurable location preferences (migrated from today's tiers). Field-aware role fit and onboarding for target roles. Taxonomy categories for non-tech skills. Frozen `application_versions` and confirmation evidence. Backup of the uploads volume. Regression suite stays green | High / M / M |
| **V3-M1** | Professional identity and Evidence Vault | G4, G5, G13 | Skill proficiency, last used, years verified and typed evidence refs. Certifications with issuer, expiry and credential ID. Career timeline view. `achievements` (STAR, metrics with evidence, privacy). Achievement Assistant (draft → asks for evidence). Document versions and tags | High / M / L |
| **V3-M2** ✅ | Companies, contacts and applications | G6, G7, G3, G19 | `companies` with backfill, 9-stage target pipeline and company pages. `contacts` generalising recruiters (alias kept) with `interactions`. Compensation factor and spec weights. `researching` status, outcome field, quality checklist recorded on the version. Navigation regrouped into workspaces | High / M / M |
| **V3-M3** ✅ | Skill intelligence and job intelligence | G2, G17, G9 | Role requirement profiles from job clusters and taxonomy. Skill matrix and gap dashboard (proficiency, evidence strength, recency). Job quality signals. Analytics with sample sizes and Wilson intervals | High / M / L |
| **V3-M4** ✅ | Agent framework and RAG expansion | G10 | Typed agent contracts and an `agent_runs` audit. Prompt registry with versions. LLM-assisted routing with a regex fallback. New agents only where a module exists: Evidence, Company Research, Growth, Journal, Freelance, MCP. Index achievements, companies, contacts, goals and journal entries with citations. Agent evaluation fixtures | High / L / M |
| **V3-M5** ✅ | Outreach and communication | G18 | 12 outreach types, concise and detailed. Thank-you and interview follow-up from interview records. Email ↔ contact/company linking | Med / S / L |
| **V3-M6** ✅ | Career growth | G11, G14 | Goals (30/90/180/365 days and custom) with criteria, tasks and reviews. Development plan from the role gap engine. Learning items with progress and evidence linking, and certificate expiry reminders. Mock interview sessions with difficulty, rubric and history | High / M / L |
| **V3-M7** ✅ | Work journal and performance | G12 | Private journal, meeting notes with decisions and action items, OKRs. Self-review, promotion packet and growth plan drafts citing entries. Weekly achievement summary task | Med / M / L |
| **V3-M8** ✅ | Professional presence and freelance business | G15, G16 | LinkedIn headline/About and biography drafts (copy-only, never posted). Project case studies. Portfolio health score. Freelance clients, projects, milestones and invoices as records | Med / M / L |
| **V3-M9** ✅ | Automation, dashboard, hardening, docs | G21 (optional) | New automation tasks (goal review, learning reminder, certificate expiry, monthly report, portfolio review). Unified dashboard with goal, learning and skill metrics. Google Calendar left out by the owner's decision. Performance pass (indexes, pagination), full E2E journeys, final docs and report | High / M / M |

Order and dependencies:
- **M0 → M1 → M2 → M3** in order: core data first.
- **M4** needs M1–M3 data.
- **M5–M8** are independent of each other once M4 exists.
- **M9** comes last.

## Testing per milestone
Each milestone adds:
- unit tests (deterministic logic in `packages/shared`/`ai`);
- API E2E tests on real MongoDB (and real Redis for queues);
- web component tests;
- one browser E2E journey.

Mocked providers appear only in isolated tests, and are labelled. Live external checks are reported separately. The suite must stay fully green. Today it has 170 tests.

## Sessions
By default I run the milestones myself, in order, in this session. Parallel cloud sessions would edit the same schemas and navigation, which causes merge conflicts. I'll use extra sessions only for well-separated work such as M5–M8 after M4, each on its own branch, and merge them myself. The PC session is used for:
- live checks on your machine (Docker stack, GitHub, Gmail, Ollama);
- pulling each approved milestone into your local CareerOS.

## Decisions needed from the owner
1. **Pushing.** May I push `feature/careeros-v3` to GitHub after each milestone (no merge), and merge to `main` after your review at the end? Or should I merge each milestone?
2. **Skill taxonomies.** ESCO and O*NET can't be reached from this sandbox. Bundle a curated subset now, and add a full import that runs on your PC later?
3. **Calendar** (G21): include Google Calendar (needs another Google OAuth consent), or leave it out?
4. **Recruiters → contacts:** OK to generalise recruiters into contacts, keeping `/recruiters` as a view, with a one-time data migration?

## Out of scope (stays out)
- Auto-submitting applications.
- Posting to LinkedIn.
- Scraping behind logins.
- Inbox reading.
- Payment processing.
- Legal contract generation.
- Recording meetings.
