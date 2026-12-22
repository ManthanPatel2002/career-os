# Test report (v2)

_Run on 2026-12-21 in a Linux cloud container: Node 22.23.5, MongoDB 7 in Docker, Redis 7, Chromium via Playwright. Every number below comes from a run made that day; nothing is estimated._

## Summary

| Suite | Command | Result |
| --- | --- | --- |
| `@careeros/config` | `pnpm --filter @careeros/config test` | **1 / 1** |
| `@careeros/shared` | `pnpm --filter @careeros/shared test` | **105 / 105** |
| `@careeros/ai` (incl. messages, portfolio) | `pnpm --filter @careeros/ai test` | **56 / 56** |
| `@careeros/document-engine` | `pnpm --filter @careeros/document-engine test` | **8 / 8** |
| `@careeros/integrations` (adapters, apply, company research) | `pnpm --filter @careeros/integrations test` | **37 / 37** |
| `@careeros/mcp-client` | `pnpm --filter @careeros/mcp-client test` | **4 / 4** |
| `@careeros/mcp-servers` | `pnpm --filter @careeros/mcp-servers test` | **7 / 7** |
| API unit + E2E (real MongoDB; the workflows file uses real Redis/BullMQ) | `cd apps/api && npx vitest run` | **94 / 94** (11 unit; E2E: 20 v1, 18 v2, 40 v3, 5 workflows) |
| Web component tests (Vitest + Testing Library, jsdom) | `cd apps/web && npx vitest run` | **13 / 13** |
| Web browser E2E (Playwright Chromium, isolated API + DB) | `pnpm --filter @careeros/web test:e2e` | **28 / 28** |
| TypeScript / production builds | `tsc` (packages, API, web), `next build` | clean |
| **Total automated tests** | | **353 / 353 passed** (re-run 2026-12-22 for V3-M5) |

Before the API E2E tests, rebuild with `pnpm -r --filter "./packages/*" run build && (cd apps/api && npx tsc -p tsconfig.build.json)`: those tests load `apps/api/dist`.

**Mocked, and marked as such in each test:**

- LLM provider HTTP calls (`ai` unit);
- the LLM provider in the v3 E2E test (a fake local server that also returns an invented number, to prove it is refused);
- Gmail in the V3-M5 send tests (an in-process fake; no email left the machine);
- company websites, Wikidata, Wikipedia and GitHub in company research (saved examples and an in-process fake);
- the GitHub API in the portfolio and GitHub-import E2E tests (an in-process fake);
- the CareerOS API in `mcp-servers` unit tests and web component tests (fake fetch);
- local MCP fixture servers in the MCP E2E tests.

None of these is evidence of a live integration. The live checks are listed separately below.

## The 22 end-to-end workflows

| # | Workflow | Covered by | Kind |
| --- | --- | --- | --- |
| 1 | Register and log in | `app.e2e` register / CSRF / 401; browser "first run creates the owner account" | real |
| 2 | Upload resume | `workflows.e2e` 2–4: a DOCX rendered by CareerOS is uploaded | real |
| 3 | Extract resume data | same: heuristic extraction finds skills and employer; your own CV was imported in v1 | real |
| 4 | Verify career profile | same: imported items are *extracted* until you verify them; `app.e2e` profile items | real |
| 5 | Import GitHub projects | `workflows.e2e` 5: sync, then add to profile as an *extracted* project | **GitHub API mocked** (sandbox) |
| 6 | Configure job sources | `workflows.e2e` 6: enable/disable, credentials masked, manual-only refused; `v2.e2e` custom sources | real |
| 7 | Discover real jobs | Live run below (286 fetched from 6 boards); `v2.e2e` scheduler v2 with an MCP source | **live** + real |
| 8 | Search Ahmedabad jobs | `workflows.e2e` 8–11 (`tier=1`); `app.e2e` tiering | real |
| 9 | Search Gandhinagar jobs | `workflows.e2e` 8–11 (`tier=2`) | real |
| 10 | Search remote jobs | `workflows.e2e` 8–11 (`workMode=remote`; a missing location is **not** remote) | real |
| 11 | Discover freelance opportunities | `workflows.e2e` 8–11 (`kind=freelance`); `v2.e2e` and browser freelance pipeline | real |
| 12 | Calculate job match scores | `app.e2e` deterministic match; browser match explanation and weights | real |
| 13 | Generate a tailored resume | `v2.e2e` application assistant (tailored resume from verified items); `app.e2e` version + DOCX | real (templates) |
| 14 | Generate a cover letter | `app.e2e` fact-only cover letter, version on edit, PDF export | real (templates) |
| 15 | Create an application | `app.e2e`, `v2.e2e` assistant, browser tracker | real |
| 16 | Update application status | same: "Applied" only after you confirm; tokens cannot set applied | real |
| 17 | Create recruiter records | `app.e2e` recruiter CRM with duplicate detection | real |
| 18 | Generate outreach messages | `v2.e2e` and `v3.e2e` M5, browser message generator (15 types × 4) | real (templates) |
| 19 | Connect Gmail when credentials are available | Approval flow tested; **no Google OAuth client available**, so no live connection | not run live |
| 20 | Generate interview preparation | `app.e2e` interview prep offline and mock-answer scoring | real |
| 21 | Execute background jobs | `workflows.e2e` 21–22: "run now" goes through **Redis + BullMQ** (`queued: true`) and finishes `succeeded`; `v2.e2e` scheduler | real |
| 22 | Generate daily reports | same, plus `v2.e2e` "daily report summarises today's scans honestly" | real |

"Templates" means the deterministic, fact-only generators. No LLM was available in the build environment (see below).

## Live verification (not mocked)

| Check | Result |
| --- | --- |
| Incremental scan on your account, 9 sources (2026-12-21) | Status **partial** (reported honestly). Fetched: Arbeitnow 14, Himalayas 60, Jobicy 2, Remote OK 37, Working Nomads 23, We Work Remotely 150, giving 286 fetched and 9 new. Remotive was skipped by its own 6-hour pacing. The Muse and Bundesagentur returned HTTP 403 (bot protection / access refused); CareerOS does not bypass either. |
| Earlier runs (v1, M4–M5) | 152 fetched → 126 new on the first run; 328 fetched over 8 sources in M5 |
| Dice MCP | Connected, 3 read tools, real results imported |
| Indeed / Upwork MCP | OAuth discovery, dynamic client registration and PKCE sign-in links work; tools need your sign-in |
| `careeros-mcp` over STDIO | Against the running API with a read token: search 330 jobs, profile without email or phone, skill gaps; prepare tools refused (403); token revoked → 401 |
| Docker images (v1) | API and web images built and smoke-tested |

## Defects found by testing and fixed in v2

1. Resume import rejected requests without a `parsed` body (`z.any()` is required in zod v4). Found by the workflows E2E; now optional, as the service expects.
2. Portfolio branch names could contain `..`, which could step out of the GitHub API path. Now refused, and branch segments are encoded.
3. Portfolio publishing would have treated a GitHub file over 1 MB (returned without content) as empty and overwritten it. It is now refused.
4. "5,000 shops" passed the metric check (unknown noun). Portfolio checks now block any unsupported number of three or more characters.
5. Validation errors showed only "Validation failed". Toasts now name the field and the reason.
6. The Reports "Sources that failed" banner and the daily notification showed source keys. They now show source names.
7. Messages claimed "I've applied" without evidence, and "why" text mentioned projects when none were verified (M8).
8. The freelance metric check missed "40 projects" (M9).
9. A decorator placement error in notifications (M10).

v1 defects are listed in git history (commit messages) and in the v1 report.

## Not verified (needs your credentials, sign-in or machine)

- **Gmail:** a real send needs a Google OAuth client and your sign-in.
- **Indeed and Upwork:** their MCP tools need your sign-in from a browser that can reach CareerOS.
- **Adzuna, Jooble, Findwork, Reed, USAJobs, Google CSE:** need free API keys. These sources give the best Ahmedabad and Gandhinagar on-site coverage.
- **GitHub:** a live sync and a real portfolio pull request. The cloud sandbox can reach only its attached repositories; you need a fine-grained token for your portfolio repository.
- **Any LLM-backed feature:** no Ollama or API key was available, and no hosted provider has your consent for personal data.
- **Assisted form filling in a real (headed) browser** on your machine.
- **`docker compose up`** of the full stack, and backup/restore against real data (V3-M0: the scripts passed a round trip with throwaway containers and fixture data).
