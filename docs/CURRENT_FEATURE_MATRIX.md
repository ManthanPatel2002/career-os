# Current feature matrix (after V3-M9, 2026-12-22)

Legend:
- ✅ working and tested;
- 🟡 partial;
- ❌ missing.

"Spec §" refers to the v3 master prompt.

| Spec § | Capability | State | Where it lives / what's missing |
| --- | --- | --- | --- |
| 4 | Professional identity (contact, headline, links) | ✅ | `career_profiles`, Career Profile page |
| 4 | Career history, education | ✅ | `profile_items` experience/education with verification |
| 4 | Certifications with issuer/expiry/credential ID | ✅ | V3-M1: `expiresAt`, `credentialId`; expired ones are not used for matching. Reminders since V3-M6 |
| 4 | Skills with category, proficiency, last used, evidence links | ✅ | V3-M1: rating 1–5; evidence, last used and covering work derived in `shared/evidence.ts` |
| 4 | Provenance on every fact | ✅ | `source`, `sourceRef`, `verifiedAt` (V3-M1), timestamps |
| 4 | Profile import / export | ✅ | resume import, GitHub import, `system/data/export` |
| 5 | Career Evidence Vault (STAR, evidence, privacy) | ✅ | V3-M1: `achievements`, `/evidence` page |
| 5 | Achievement assistant (raw note → statement, asks for evidence) | ✅ | V3-M1: `POST /evidence/assist`; drops AI drafts that add numbers or skills |
| 6 | Career goals and development plans | ✅ | V3-M6 |
| 7 | Skill taxonomy, normalisation, synonyms | 🟡 | V3-M0: 128 skills with aliases, technical and non-technical. The full ESCO/O*NET import is planned for the PC |
| 7 | Skill gap per target role, skill matrix | ✅ | V3-M3: `/skills`, counted per employer from saved posts. Relations between skills are a small own list; ESCO/O*NET import is still open |
| 8 | Job discovery adapters with capabilities | ✅ | `packages/integrations` registry |
| 8 | Configurable locations for any user | ✅ | V3-M0: home country and up to three areas; the first owner's places are editable defaults |
| 8 | Schedule 08:00 full / incremental / 21:00 final | ✅ | automation rules, user-editable |
| 9 | Explainable score | ✅ | V3-M2: 8 factors, pay on its own (v5; v6 since V3-M3); weights 25/20/15/15/10/5/5/5, editable |
| 9 | Job quality indicators (completeness, salary transparency, suspicious) | ✅ | V3-M3: seven signals on the job page, warning wording quoted, badge in lists |
| 10 | Company intelligence / target-company pipeline | ✅ | V3-M2: `companies`, `/companies` with 9 stages, sourced research notes, comparison, alerts. V3-M4: research from public pages, which you accept or dismiss |
| 11 | Application lifecycle | ✅ | V3-M0: 12 statuses with `researching`; outcome stored separately |
| 11 | Quality checklist before submit | ✅ | V3-M2: ten checks on the application page, saved with the submission; the assistant keeps its own validation step |
| 11 | Frozen application version history | ✅ | V3-M0: `application_versions` |
| 11 | Outcome analytics with sample sizes | ✅ | V3-M3: outcomes from history, Wilson ranges, no rate under 10 applications |
| 12 | Apply assistant with approval and verification | ✅ | 10 steps, modes A–D, never auto-submits |
| 13 | Recruiter CRM | ✅ | dedup, follow-ups; now the recruiter view of Contacts |
| 13 | General professional network (mentors, colleagues, clients) | ✅ | V3-M2: nine categories, tags, goals, calls/meetings/events, "gone quiet" filter |
| 14 | Outreach drafts (12 types, concise/detailed) | ✅ | done in V3-M5: 15 types, four versions, stated purpose, saved history |
| 15 | Gmail draft-first, approval before send | ✅ | send-only scope |
| 15 | Email ↔ application/contact linking, history | ✅ | done in V3-M5; no inbox read (by design) |
| 16 | Interviews and prep packs | ✅ | |
| 16 | Mock interview with rubric, difficulty, history | ✅ | V3-M6 |
| 17 | Document vault with versions and tags | ✅ | V3-M1: versions, tags, more categories |
| 18 | Resume studio, cover letters, grounding warnings | ✅ | rebuilt 2026-12-23 on `feature/resume-studio`: form, templates, check, suggestions, exports, fixed versions ([report](RESUME_STUDIO_REPORT.md)) |
| 18 | LinkedIn headline/About, biography, case studies | ✅ | V3-M8: eight kinds of text from confirmed records; copied by you, never posted |
| 19 | GitHub sync and portfolio publishing | ✅ | approved PRs only |
| 19 | Portfolio health score | ✅ | V3-M8: seven checks on presentation, with what to improve; projects worth showing per job |
| 20 | Freelance leads, proposals, clients, projects, invoices | ✅ | V3-M8: brief analysis, scope with agreement, estimate, milestones, hours, costs, payments, profit per currency |
| 21 | Learning plans, courses, certifications progress | ✅ | V3-M6; no course recommendations by design |
| 22 | Work journal, performance review prep, OKRs, meetings, promotion readiness | ✅ | V3-M7; examples per expectation, no readiness score by design |
| 23 | Dashboard, analytics and reports from real data | ✅ | V3-M9: daily list, four analytics tabs with sample sizes, weekly and monthly reports |
| 24 | Orchestrator and agents | ✅ | V3-M4, 20 agents since V3-M7, tool levels, run audit, prompt versions |
| 25–26 | MCP manager and capability registry | ✅ | 6 own servers, external servers, permissions |
| 27 | Permission tiers, approvals, encryption, redaction | ✅ | |
| 28 | RAG with citations | ✅ | companies, contacts (opt-in), applications and interviews added in V3-M4, goals in V3-M6, work journal (opt-in) in V3-M7 |
| 29 | Automation engine with runs, retries, idempotency | ✅ | 12 tasks; each run shows planned time, start, finish, tries, next run and execution ID (V3-M9). No Google Calendar, by decision |
| 29 | Your own time zone | ✅ | V3-M9: days, reminders, schedules, reports and every time shown |
| 35 | Performance | ✅ | V3-M9: with 754 jobs the dashboard answers in 0.18 s, other pages in under 0.1 s; API uses about 185 MB |
| 30 | Workspace navigation | ✅ | V3-M2: ten workspaces that fold; every earlier address kept. Pages not built yet are not listed |
| 36 | Local Docker deployment and backups | ✅ | running on the owner's PC; backup includes the uploads volume since V3-M0 |
