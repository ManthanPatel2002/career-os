# Implementation status

Legend: ✅ implemented and verified by tests or live run · 🟡 implemented, needs your credentials or hardware to verify live · ⛔ intentionally not automated.

_Last updated: 2026-12-21._

## Feature matrix

| Area | Status | Notes |
| --- | --- | --- |
| Monorepo, build, Docker images | ✅ | `pnpm build`; API and web images built and smoke-tested (health, registration through the proxy, non-root) |
| Auth (argon2id, sessions, CSRF, lockout, session revoke, password change) | ✅ | API E2E + browser E2E |
| Career profile with verification states, completeness | ✅ | |
| Resume upload + heuristic parsing (PDF/DOCX) | ✅ | Your CV imported: items marked *extracted* until you verify them |
| LLM resume parsing | 🟡 | Needs an LLM provider |
| GitHub import | 🟡 | Code complete; live sync could not run in the build environment (its GitHub access was limited to configured repositories). Your 4 public repos were added manually as *extracted* projects |
| Job sources: Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy | ✅ | **Live-verified**: health checks passed, first real run fetched 152 listings → 126 new, 26 duplicates removed |
| Job sources: Adzuna, Jooble, Google CSE | 🟡 | Need free API keys; Adzuna/Jooble are the main source of India on-site (Ahmedabad/Gandhinagar) listings |
| Company boards (Greenhouse, Lever, Ashby), RSS, HN hiring | 🟡 | Fixture-tested; need board tokens / feeds you choose |
| LinkedIn, Naukri, Indeed, Wellfound, Upwork … | ⛔ | No permitted API. Deep links + Import job + Hiring posts parser + Recruiter CRM |
| Location tiers (Ahmedabad → … → international remote), separate sections | ✅ | Unit + browser E2E |
| De-duplication | ✅ | Unit tests + live run (26 duplicates across sources) |
| Deterministic match score + explanation | ✅ | v2 adds evidence weighting and role fit, fixed after live data showed an off-field job ranked first |
| AI narrative / refinement of matches | 🟡 | Needs an LLM |
| Resume Studio: versions, compare, approve, DOCX/PDF export | ✅ | |
| Tailored resume, cover letter, answers | ✅ templates / 🟡 LLM | Grounding check flags facts not in your profile |
| Application tracker, Kanban, calendar, follow-ups, duplicate detection, confirm-before-Applied | ✅ | |
| Recruiter CRM + outreach drafts with channel limits | ✅ | Never sends; *Mark sent* after you send it |
| Gmail send-only OAuth, preview + single-use approval | 🟡 | Approval logic tested; real send needs your Google OAuth client |
| Interview prep: bank, profile questions, practice scoring, weak areas | ✅ offline / 🟡 LLM feedback | |
| Career AI assistant (orchestrator + 9 agents), RAG with sources, injection warnings | ✅ offline / 🟡 LLM | Offline answers built from your data; LLM answers need a provider |
| Embeddings for RAG | 🟡 | Text search works now; dense retrieval needs an embedding model (Ollama `nomic-embed-text`) |
| Automation (BullMQ schedules, retries, dead-letter, catch-up) | ✅ | Unit + E2E (inline mode); scheduler ran against Redis in development |
| Notifications (in-app, browser) | ✅ | |
| Analytics, daily/weekly reports | ✅ | Rates are labelled as not meaningful under 10 applications |
| Data export / delete / audit log | ✅ | |
| Backups | ✅ scripts | `infrastructure/scripts/backup.sh` / `restore.sh` (not run against a production database) |

## Your data in this instance

- Owner account created; CV uploaded and parsed; headline "Full Stack AI Engineer", 4 years, NestJS/LangChain/LangGraph/RAG added as *user* skills, HMS project linked to Esparkbiz, 4 GitHub projects added.
- Profile completeness 64%; about 59 extracted items are waiting for your review (Career Profile → verify).
- 126 real remote listings from the first research run, scored with algorithm v2.
- Automation rules: none yet. Add "Every day at 08:00 → Job research".

## Known limitations

- The free sources are remote-focused, so Ahmedabad/Gandhinagar/Gujarat sections stay empty until you add Adzuna/Jooble keys, company boards, or import jobs manually.
- Heuristic resume parsing is approximate; verify every extracted item (an LLM improves it).
- No MFA yet; single-node rate limiting.
- When a corporate/sandbox HTTP proxy is required for outbound calls, start Node with `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21) and `NODE_EXTRA_CA_CERTS` if it uses its own CA.
- A Mongoose "duplicate schema index on {userId:1}" warning is printed at start; it is harmless.

## Next steps (suggested)

1. Verify extracted profile items; set preferences (titles, tiers, salary) in Career Profile.
2. Add Adzuna and Jooble keys for India coverage; add Greenhouse/Lever boards for target companies.
3. Install Ollama and add it as a provider; reindex the knowledge base.
4. Create the daily research automation rule.
5. Optional: Gmail OAuth client for sending approved emails.
