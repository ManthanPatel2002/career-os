# Test report

_Run on 2026-12-21 in a Linux container (Node 22.23.5, MongoDB 7 in Docker, Redis 7, Chromium via Playwright). Every number below comes from a run made that day; nothing is estimated._

## Summary

| Suite | Command | Result |
| --- | --- | --- |
| `@careeros/shared` unit | `pnpm --filter @careeros/shared test` | **17 / 17 passed** |
| `@careeros/ai` unit | `pnpm --filter @careeros/ai test` | **8 / 8 passed** |
| `@careeros/document-engine` unit | `pnpm --filter @careeros/document-engine test` | **8 / 8 passed** |
| API unit + E2E (vitest, real MongoDB) | `pnpm --filter @careeros/api test` | **30 / 30 passed** (12 unit, 18 E2E) |
| Web browser E2E (Playwright Chromium, isolated API + DB) | `pnpm --filter @careeros/web test:e2e` | **10 / 10 passed** |
| TypeScript | `tsc --noEmit` (web), `tsc` build (API, packages) | clean |
| Next.js production build | `next build` | 21 pages + API proxy route built |
| **Total automated tests** | | **73 / 73 passed** |

## What the suites cover

**shared:** location tier classification (Ahmedabad, Gandhinagar, Gujarat, India, Remote India, international), skill aliases (React/ReactJS → React.js), requirement extraction (years, seniority, required vs preferred), de-duplication and fingerprints, deterministic match score (strong vs weak fit, weights sum to 100, unverified skills flagged), and a **regression test from live data**: an off-field "Customer Service Representative" job must score below 50 and well below a full-stack job.

**ai:** personal-data gate (hosted provider excluded without consent), fallback to the next provider with usage and cost recorded, structured output validation with retry, neutralising tag injection in untrusted text, injection phrase detection, grounding check (invented numbers, unverified skills), loose JSON parsing, deterministic hashing embeddings. Provider HTTP calls are mocked in these unit tests, clearly labelled.

**document-engine:** resume header/summary parsing, experience vs. project separation, skills and education extraction, month-typo tolerance, PDF and DOCX rendering that parse back correctly, letter rendering, rejection of non-documents.

**API (unit):** job-source adapters normalising labelled fixture payloads (Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy); cron validation (rejects more often than hourly) and previous/next occurrence; MIME header injection stripping and payload hashing for email; SSRF guard (loopback, RFC 1918, link-local/metadata, CGNAT, IPv6 ULA/link-local and unresolvable names rejected).

**API (E2E, 18 tests):** health; 401 without session; register sets an httpOnly cookie; CSRF 403; profile update; job import + duplicate detection + tiering; deterministic match; application confirm-before-Applied; template cover letter, version increment, PDF export; resume DOCX export; email approval (403 on payload mismatch, 400 when Gmail is not connected); recruiter duplicates and outreach draft → approve → mark sent; interview prep offline; assistant offline; automation rules, run now, cron rejection; dashboard and analytics; export scrubbing secrets; **isolation between two users**.

**Web (browser E2E, 10 tests):** redirect to login; first-run owner registration (httpOnly cookie); all 23 navigation pages render with no page errors; add skills + import a job + open its match explanation (no "hiring probability" wording); application status "Applied" disabled until "I submitted this application myself" is ticked; assistant answers offline and shows the agents used; automation rejects `*/5 * * * *` and saves a daily rule; match weights default 30/20/15/15/10/5/5; data deletion needs the word DELETE; hosted AI provider defaults to no personal-data consent.

## Live verification (not mocked)

| Check | Result |
| --- | --- |
| Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy health checks | All passed (e.g. "API reachable (300 jobs on page 1)") |
| First real research run | 152 fetched → 126 new, 26 cross-source duplicates removed, 0 source errors, 4.6 s |
| Docker images | API and web images built; API container healthy, web container proxied `/api/v1/health` and a registration to it |
| Manual smoke test of all pages | 24 routes loaded with no console errors or failed API calls |

## Defects found by testing and fixed

1. Application document version did not increase on edit (API E2E).
2. Re-importing an unverified listing manually upgraded its status (API E2E).
3. Assistant page crashed after a reply: `scrollIntoView()` returns a Promise in current Chromium and was returned from a React effect (browser E2E).
4. `next.config` rewrites were fixed at build time, so the web app could not point at another API without rebuilding; replaced by a runtime proxy route (browser E2E).
5. Unquoted `./packages/**` glob built only one package in Docker and in root scripts (Docker build).
6. URL preview SSRF guard only checked literal hostnames; now resolves DNS and re-checks redirects (review).
7. Off-field jobs ranked highest on real data (a customer-service role scored 81); matching v2 adds role fit and evidence weighting (live data).
8. Form labels were not associated with inputs (accessibility; found while writing browser tests).

## Not verified (needs credentials or hardware)

- Adzuna, Jooble, Google CSE (API keys), company boards (your chosen companies), RSS feeds.
- Gmail OAuth and a real send (Google OAuth client).
- Live GitHub sync (the build environment's GitHub access was restricted to configured repositories).
- Any LLM-backed feature with a real model (no Ollama or API key in the build environment): LLM parsing, narratives, generated documents, LLM chat, embeddings.
- `docker compose up` of the full stack with its own Mongo/Redis containers, and backup/restore scripts against real data.
