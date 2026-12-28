# Test report (v2)

_Run in a Linux cloud container: Node 22.23.5, MongoDB 7 in Docker, Redis 7, Chromium via Playwright. The summary table is from 2026-12-23; the workflow and live tables below it are from 2026-12-21 unless a row says otherwise. Nothing is estimated._

## The QA agent (2026-12-28)

`careerways qa` runs all tests below and its own new ones in one report. The newest results are in [QA_REPORT.md](QA_REPORT.md), point 20. The numbers below are from before.

## Summary

| Suite | Command | Result |
| --- | --- | --- |
| `@careeros/config` | `pnpm --filter @careeros/config test` | **1 / 1** |
| `@careeros/shared` | `pnpm --filter @careeros/shared test` | **488 / 488** |
| `@careeros/ai` (incl. messages, portfolio) | `pnpm --filter @careeros/ai test` | **117 / 117** |
| `@careeros/document-engine` | `pnpm --filter @careeros/document-engine test` | **138 / 138** |
| `@careeros/integrations` (adapters, apply, company research) | `pnpm --filter @careeros/integrations test` | **54 / 54** |
| `@careeros/mcp-client` | `pnpm --filter @careeros/mcp-client test` | **4 / 4** |
| `@careeros/mcp-servers` | `pnpm --filter @careeros/mcp-servers test` | **8 / 8** |
| API unit + E2E (real MongoDB; the workflows file uses real Redis/BullMQ) | `cd apps/api && npx vitest run` | **430 / 430** |
| Web component tests (Vitest + Testing Library, jsdom) | `cd apps/web && npx vitest run` | **35 / 35** |
| Web browser E2E (Playwright Chromium, isolated API + DB) | `pnpm --filter @careeros/web test:e2e` | **201 / 201** |
| TypeScript / production builds | `tsc` (packages, API, web), `next build` | clean |
| **Total automated tests** | | **1,476 / 1,476 passed** (re-run 2026-12-23 for the AI Job Researcher, none skipped) |

Before the API E2E tests, rebuild with `pnpm -r --filter "./packages/*" run build && (cd apps/api && npx tsc -p tsconfig.build.json)`: those tests load `apps/api/dist`.

**Mocked, and marked as such in each test:**

- OpenRouter in all AI tests (`openrouter.test.ts`, `ai.e2e`, `research-ai.e2e`, the browser files `ai-models` and `researcher-ai`): a fake that follows its documents. **No real model has answered yet**;
- Brave web search and the pages it leads to (`research-run.e2e`), and the job sources in the research tests;
- LLM provider HTTP calls (`ai` unit);
- the LLM provider in the v3 E2E test (a fake local server that also returns an invented number, to prove it is refused);
- the AI model in the R7 privacy tests (a fake local server that records exactly what it is sent);
- Gmail in the V3-M5 send tests (an in-process fake; no email left the machine);
- company websites, Wikidata, Wikipedia and GitHub in company research (saved examples and an in-process fake);
- the GitHub API in the portfolio, GitHub-import and V3-M8 repository-check tests (an in-process fake);
- the CareerOS API in `mcp-servers` unit tests and web component tests (fake fetch);
- Google in the tests of job alerts, and the servers of Mastodon and Bluesky in the tests of the post sources;
- the AI model and Gmail in the tests of the Resume studio (fakes; the attached file is taken out of the fake email and compared);
- local MCP fixture servers in the MCP E2E tests (real servers and protocol, made-up tools).

None of these is evidence of a live integration. The live checks are listed separately below.

Hiring posts: how well the reader does, the 18 points of the owner and the live run are in [SOCIAL_DISCOVERY_REPORT.md](SOCIAL_DISCOVERY_REPORT.md).

Resume studio: the 22 points of the owner, each with its test, the rehearsal of the update, speed and limits are in [RESUME_STUDIO_REPORT.md](RESUME_STUDIO_REPORT.md).

AI Job Researcher: the 29 points of the owner, each with its test, the real run, the rehearsal of the update and the changed expectations are in [AI_RESEARCHER_REPORT.md](AI_RESEARCHER_REPORT.md).

## By kind of test

| Kind | Where | What it proves |
| --- | --- | --- |
| Unit | `packages/*`, `apps/web` | Rules and calculations: scores, rates, dates, invoices, checks for invented figures |
| Integration | `apps/api/test` | The real API on a real MongoDB; `workflows.e2e` also on real Redis and BullMQ |
| Mock provider | parts of the two above, listed above | How CareerOS behaves with an outside service. Not that the service works |
| Live external | "Live verification" below | Real calls to job boards, Dice MCP and one company website |
| End to end | `apps/web/e2e` | The built web app and API driven through Chromium |

The last browser group follows one person through the whole product: a nurse in Boston signs up, sets roles, places and skills, imports a job, has a resume written from confirmed facts, reviews it, records the application, plans an interview, sees it on the daily list and in the weekly report. It also proves that this account cannot open the first account's jobs.

## The ten scenarios of the redesign plan (R8)

"Both directions" means: a change on the screen reaches the database and the other pages, and a change made by a scan, an automation or a connected program appears on the screen.

| # | Scenario | Browser tests | Result |
| --- | --- | --- | --- |
| 1 | New account: setup, resume, first scan, first match | `setup`, `journey`, `scenarios` | passed |
| 2 | Job found, resume, applied by email, LinkedIn and portal, interview, offer, rejection | `find-work`, `communicate`, `scenarios` | passed |
| 3 | Email approved, rejected, edited, planned, missed because the computer was off | `communicate`, `scenarios` (**fake** Gmail) | passed |
| 4 | Freelance post, proposal, project, hours, invoice, payment | `business` | passed |
| 5 | Achievement without and with proof, in a resume, in a review | `career`, `ui` | passed |
| 6 | Goal, plan, learning, certificate, skill confirmed | `growth` | passed |
| 7 | Service missing, sign-in ended, job board down, no AI | `scenarios`, `settings`; every page once with a failing server | passed |
| 8 | Backup, delete, restore: the same records | `settings` | passed |
| 9 | A second account sees nothing of the first | `journey`, `career`, `business`, `growth`, `settings` | passed |
| 10 | Double clicks, two tabs, server stopped while typing, hostile and very long text, empty lists | `scenarios`, `ui` | passed |

**Faults that these tests found, all fixed in R8:**

- An alert about a match opened a page that does not exist.
- "Approve" could be pressed before the email was on the screen. The approval then counted, but nothing was sent.
- After an approval that could not be sent, the request stayed without a way to go on.
- When every job board was down, "Run scan" answered only "server error".
- One post found by two search words was counted twice.
- Discover hid a match that an alert had just announced.
- A page that was open in a second tab kept old data; a reload could wipe text that was typed but not saved.
- When the server stopped, a page lost its content instead of saying so.
- One very long word made eight pages wider than a phone.
- Lists with equal numbers changed their order on every visit.

**Also checked by script, not part of the counts:** 63 pages on desktop and phone for accessibility rules (WCAG 2.1 A and AA, axe): no finding. All 37 designed screens were compared with the design by eye.

## Response times with a lot of data (R8)

Measured on copies of real listings: 3,000 jobs with their matches, 300 applications, 500 contacts, 1,000 alerts, 1,000 journal entries, 5,000 log lines. Cloud container with 4 cores. Your PC will differ.

| What | Time |
| --- | --- |
| A page until everything is loaded, 63 pages | 0.33 s in the middle, 1.5 s for the slowest (Reports) |
| Slowest single answer | 0.6 s (Career report) |
| Dashboard | 0.35 s |
| Jobs, 30 per page | 0.2 to 0.3 s |
| Menu numbers, read on every page | 0.03 s |

## Response times and size (V3-M9)

Measured on 754 jobs, 754 matches and 63 profile items, on the cloud container. Your PC will differ.

| Request | Time |
| --- | --- |
| Dashboard | 0.18 s |
| Job matches, 20 per page | 0.08 s |
| Analytics, each tab | 0.04–0.07 s |
| Reports | 0.02–0.03 s |
| Other pages | under 0.1 s |

The API process uses about 185 MB of memory. The main queries use an index; jobs by date found and applications by date sent got one in V3-M9. Lists come in pages. Scheduled jobs run one at a time, with three tries.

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
