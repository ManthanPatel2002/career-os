# The QA agent: final report

_Written 2026-12-28, updated 2026-12-29, commit `41e0a5d` for the complete runs in point 20, the commits before it for the rest, unless another one is named. "Tested here" means a Linux cloud computer (4 processors, 16 GB), not the owner's PC. The plan is [QA_PLAN.md](QA_PLAN.md); how to use it is in [qa/README.md](../qa/README.md)._

## In short

- One command, `careerways qa`, starts a private copy of the app, opens Chrome, tests, and writes a report.
- The last complete run: 3,837 tests, 3,811 passed, 0 failed, 26 skipped, 0 unreliable, in about 11 minutes. Three such runs one after the other gave the same result for every single test.
- The system was tested with ten built-in faults. It found all ten, in the right area and with the right severity, and nothing else.
- Repairing with the real Claude Code was shown from "found" to "verified", also for a bug that needs a second yes.
- Not tested: the owner's PC, real accounts of outside services, a real desktop session for the timer and its notice. See point 21.

## 1. Repository architecture

A pnpm workspace: a Next.js website, a NestJS server with a worker, eight packages, MongoDB, Redis. The map is made from the code on each run: 581 routes, 59 pages, 69 collections, 300 routes with an input rule. In full: [PROJECT_ARCHITECTURE.md](../qa/docs/PROJECT_ARCHITECTURE.md).

The audit before the start counted 1,633 input fields; the map counts 1,695. The number depends on the way of counting: the map counts what a caller may send. Counted as what the rule gives back it is 1,630, because six rules change their value and cannot be read that way. The last difference of 3 is not explained. The 581 routes, 571 handlers and 300 rules are the same in both.

The requests of the tests that existed before were compared with the audit too: 499 routes called by the server tests (audit 499), 60 never called (60), the same 7 never with success, 514 with success (513), 264 with a refusal (263), 126 writing routes without a refusal (127). The differences of one come from a test that was added since. Only the number of all requests differs a lot, 11,032 instead of 38,480; the reason is not known.

## 2. Modules

18 areas: the letters A to O of the request, and freelance, growth and security. Pages, routes and collections of each: [FEATURE_INVENTORY.md](../qa/docs/FEATURE_INVENTORY.md).

## 3. Architecture of the QA agent

One package, `qa/`, in plain JavaScript, without an agent framework. Ten program parts with their own duty, their own allowed tools and their own log: Codebase, Browser, Server, Business Rules, Connections, Security, Regression, Report, Orchestrator, Developer. What each did is in `agents.jsonl` of a report.

The private copy has its own ports, database, queue, files and made-up keys. Four locks refuse the real database, the real ports, a foreign database name and real keys. A guard below the server, the worker, the website and Chrome refuses every outside address and writes the attempt down.

## 4. Browser automation

Playwright Test 1.63.0 with the Chrome of the computer, or the test browser when it is there. Two test persons, desktop (1440) and phone (390). Every page is opened: errors inside the page, failed requests, width, accessibility, keyboard. A failure keeps a picture, a trace, a video and the requests.

## 5. Commands

`careerways qa`, `--quick`, `--full`, `--module=…` (18 areas), `--regression`, `--daily`, `--fix`, `--report`, `--headed`, `--headless`, `--ai`, `--keep`, `--stop`, `--help`, and `careerways qa bugs`, `approve`, `schedule`. Each was really run here; see point 20.

## 6. Files created

Everything in `qa/` (109 files), `apps/api/test/same-moment.e2e-spec.ts`, `apps/api/test/guards.e2e-spec.ts`, `docs/QA_PLAN.md` and this report.

## 7. Files changed

- `v3.e2e-spec.ts` clears its folder before it starts, because files of a stopped run made it fail once.
- For the tests, with today's behaviour as the normal case: `workflows.e2e-spec.ts` (Redis address can be set), `harness.mjs`, `sources.e2e.mjs` and `apply.browser.test.ts` (which Chrome is used).
- Repairs in the app: see the table below.
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` (the new package and the command), `.dockerignore` (the QA package is not in the images).
- Documents: README, ARCHITECTURE, LOCAL_SETUP, SECURITY, PC_UPDATE_STEPS, IMPLEMENTATION_STATUS, TEST_REPORT.

No page and no menu entry was added.

### Bugs of the app that were found and repaired

| Bug | Severity | Where |
| --- | --- | --- |
| Wrong passwords: one limit for all places that ask for one, also for guesses at the same moment | security | `auth.ts` |
| Pages to import: addresses of the own network are recognised in every spelling, also behind `robots.txt` | security | `public-fetch.ts`, `jobs.ts` |
| Addresses from outside, also of MCP servers: the address is checked once more at the moment of connecting | security | `public-fetch.ts`, `mcp.ts` |
| An MCP server answers only to its owner | security | `mcp.ts` |
| Several clicks at the same moment tracked a job more than once | MEDIUM | `applications.ts` |
| Payments at the same moment could pay an invoice more than once | MEDIUM | `freelance/business.ts` |
| Days that do not exist, such as 31 February, were taken | MEDIUM | `shared/time.ts`, `schemas.ts` |
| A request that is too large got "internal error" instead of a clear answer | LOW | `common.ts` |
| A missing database was noticed after 47 seconds; now 27 | MEDIUM | `database.module.ts` |
| AI requests at the same moment could go over the free limit of the day by one | LOW | `ai/ai.service.ts` |
| The resume page said "All changes saved" while a personal detail was still on its way | LOW | `resume-draft.ts` |
| The switch for desktop alerts jumped back for a moment after saving | LOW | automation page |
| `BACKUP_DIR=` without a value made the folder of the program the backup folder; now it means the normal folder | LOW | `config.ts` |
| The check of a message did not know the years of experience that the profile adds up to | LOW | `messages.ts` |
| A wrong error message on the job page | LOW | `hooks.ts` |
| A link on the numbers page led nowhere | LOW | analytics page |
| Fields of a message had no name for screen readers | LOW | `contact-detail.tsx` |
| Buttons on the list of resumes were read aloud with another word than the visible one | LOW | `resume/start.tsx` |
| An unclear sentence when a resume was not made for a job | LOW | `ui.tsx` |

Each has a regression test. The security repairs were made after the owner had said yes; their tests are in `guards.e2e-spec.ts`, `ssrf.spec.ts` and `qa/tests/security`.

## 8. Tests

| Kind | Number |
| --- | --- |
| Tests that the project had, with 19 new ones for the repairs | 1,513 (packages 823, page parts 38, server 449, browser 203) |
| Every route: without login, own record, foreign record, wrong input | 2,008 |
| Pages in Chrome, desktop and phone | 176 |
| Workflows in Chrome | 10 (number 8, "daily run", is the QA system itself; number 12 is in "computer off") |
| Business rules | 36 |
| Unusual situations | 14 |
| Connections | 41 |
| Security | 25 |
| Earlier bugs | 9 |
| Computer off, database away, restart | 5 |
| Speed and memory, only with `--full` | 6 |
| Unit tests of the QA system itself | 69 |

26 tests of the route group are skipped in each run. They ask for a record that the filled test account does not have; each names the own test that covers the case instead.

What each folder tests: [TEST_STRATEGY.md](../qa/docs/TEST_STRATEGY.md).

## 9. Business rules

36 rules, each with the document or the code that it comes from, and each with a test: [BUSINESS_LOGIC_MAP.md](../qa/docs/BUSINESS_LOGIC_MAP.md). Where the right behaviour is not written down, nothing was invented: such questions go to `qa/scenarios/questions.json` and into the report. Two were asked; both are decided and built (point 7: the backup folder and the years of experience), so none is open.

## 10. Server coverage

In a complete run 581 of 581 routes are called, 576 at least once with success, 580 at least once with a refusal, and no writing route is without a refused call. The five routes without success:

- `POST /settings/ai/providers` and `PUT /settings/ai/providers/:id`: the first always refuses, because OpenRouter is the only way to AI; the second only changes entries from before.
- `POST /job-matches/:jobId/refine` needs AI; it is tested that it says so without a key.
- `POST /recruiters/from-job/:id` and `POST /job-status/:jobId/verify`: not yet covered with success.
Every one of the 577 closed routes is called without a login. Every route with a record is called by another person. The routes that were never called with success are named in the report, not hidden.

## 11. Outside services

| Service | Stand-in | Real |
| --- | --- | --- |
| OpenRouter | tested | NOT VERIFIED |
| Gmail and Google login | tested | NOT VERIFIED |
| GitHub | tested | NOT VERIFIED |
| Job sites and web search | tested | NOT VERIFIED |
| MCP servers | tested, with real local servers | NOT VERIFIED with outside servers |
| Files, Redis, schedules | – | tested for real, inside the copy |

`--full` can check three of them for real, only reading, when the owner switches them on in `qa/config/settings.local.json`.

## 12. Reports

`qa/reports/<time>/`: `summary.md`, `detailed-report.md`, `bugs.json`, `test-results.json`, `coverage-report.json`, `execution-log.txt`, `fix-plan.md`, `index.html`, pictures, traces, videos and the server's logs. `qa/reports/latest` is the last one. Keys, cookies and sessions are taken out of the text. Reports are not in Git.

## 13. Developer Agent

It takes only confirmed bugs that the owner approved. It works in a separate copy of the code outside the project, on a branch of its own, without `.env`, web, MCP or push. The QA system then checks by itself: the change is small and inside its limits; the new test fails on the old code and passes on the new; the tests of the area pass; all earlier bugs pass. Only then the state is `VERIFIED`. For CRITICAL and security bugs it first writes only a plan.

Shown here in a copy of the project with a planted bug: 

| Shown | With the real Claude Code | With a stand-in |
| --- | --- | --- |
| A HIGH bug (the costs were left out of the earnings): NEW → TRIAGED → APPROVED → IN_PROGRESS → FIXED → VERIFIED | yes | yes |
| A CRITICAL bug (a contact could be read by another person): first only a plan, after the second yes the repair, then VERIFIED | yes | – |
| The repaired bug comes back: REOPENED | – (this part does not use Claude Code) | yes |

## 14. Daily run

`careerways qa schedule --time 09:00` writes a timer for the user (systemd), by default 9:00 Asia/Kolkata. A day on which the computer was off is written down as missed. Two runs at the same time are refused. A new HIGH or CRITICAL bug gives a notice on the desktop. **The timer is only prepared; the owner switches it on.** Tried here with a real systemd user session, started only for this test: the timer fired at its minute, the daily run passed (665 tests), a run at a busy time was written down as "not done", and a time that had passed was not started late.

## 15. Environment variables

None is needed. Optional: `OPENROUTER_API_KEY` in the terminal, only for `--ai`; `QA_SOURCE=build|image`. The other names that start with `QA_` are only for testing the QA system itself. The key in the app's `.env` is never read.

## 16. Installing

[PC_UPDATE_STEPS.md, "Installing the QA agent"](PC_UPDATE_STEPS.md), with a way back. In short: `pnpm install`, build the packages and the server, `node qa/scripts/install.mjs`, then `careerways qa --quick`.

## 17. Running

`careerways qa --quick` for a short look, `careerways qa` for everything, `careerways qa --module=resume` for one area.

## 18. Looking at a report

`careerways qa --report`, or open `qa/reports/latest/index.html`.

## 19. Switching on repairs

`careerways qa bugs`, `careerways qa approve QA-0007`, `careerways qa --fix`. For CRITICAL and security bugs also `approve QA-0007 --confirm` after reading the plan. The repair waits on a branch. Nothing is pushed or merged.

## 20. What was really run, and the results

| What | Result |
| --- | --- |
| `careerways qa`, three complete runs on commit `41e0a5d` | each 3,837 tests: 3,811 passed, 0 failed, 26 skipped, 0 unreliable. No difference between them. The run before had one failure: a new test used a name that the QA guard itself refuses. The test was repaired, the app was right |
| `careerways qa` on a stand-in for the owner's PC (commit `2b9e8a4`) | 3,812 tests: 3,786 passed, 0 failed, 26 skipped; 26 minutes with at most 1,100 MB for all programs of the run |
| `careerways qa` with Node 26, as on the PC of the owner | 3,837 tests: 3,811 passed, 0 failed, 26 skipped |
| `careerways qa --full` on commit `41e0a5d` | 3,842 tests: 3,816 passed, 0 failed, 26 skipped, 0 unreliable, 11 minutes |
| `--quick` | 623 passed, about 1.5 minutes |
| `--module=…`, each of the 18 areas | all pass. `security` first had one failure, a weak test; repaired, and the module passed when run again (1,308 passed, 0 failed) |
| `--regression`, `--daily`, `--fix`, `--headless`, `--keep`, `--stop`, `--report`, `--help` | each ran and ended as it should |
| `--ai` | with a stand-in for OpenRouter: 2 of at most 5 requests, ideas marked as not proven, no key in the report |
| `--headed` | with a virtual screen; without a screen a clear message |
| `bugs`, `approve`, `schedule` | each ran, `schedule` with a real systemd user session |
| Ctrl+C | everything that was started ended, exit code 130 |
| Ten built-in faults | 10 of 10 found, nothing unexpected. A run shortly before found only 9: a fault with two clicks at the same moment had better luck on the second try and was called "unreliable". Since then one failure is enough for such tests |
| Lint, types, builds, both Docker images | clean |

**No retries to hide behind:** before the last two runs, earlier complete runs had one or two unreliable tests each. Each cause was looked for. Three were real bugs of the app (the AI limit, the switch for desktop alerts, "All changes saved"), two were weak tests (one asked too early whether an account can be made, one counted files that a stopped run had left). After that all browser tests passed three times and all server tests twice in a row.

**The stand-in for the owner's PC:** the real app in Docker on ports 3000, 4000, 27018 and 6379, a foreign database on 27017, an `.env` with marker values in place of keys, and little memory. Before and after the complete run, the foreign database, the app's database, its containers and its volumes were the same. In the app's Redis there were only new entries of its own worker: its 12 schedules. No marker value was found in the report or the working files.

The first try there failed, and that was useful: the system ended the server of the test copy, because memory ran out, and the run did not notice. Since then the run needs about 200 MB less, notices such an end within seconds, and the system would end a program of the test copy before one of the app.

### Expected results that changed

None. No test that existed before was removed, made weaker or given another expected result. Old test files got new tests and options for the QA run only.

### The 23 points of "done"

| Point | Shown by |
| --- | --- |
| 1 One command | `careerways qa` |
| 2 Understands the repository, 3 inventory is real | Map read from the built server and the pages; a unit test compares the documents with it |
| 4 Website and server healthy | Steps 3 and 4 on the screen |
| 5 Chrome starts, 6 real use | Step 6; journeys click, type and upload in Chrome |
| 7 Important journeys | The workflows in `qa/tests/journeys` |
| 8 Server | Every route, see point 10 |
| 9 Business rules | Point 9 |
| 10 Saved for good | Records are read in the database, after a new login and after a restart |
| 11 Connections | Point 11, with stand-ins |
| 12 Wrong input and rare cases | Wrong input from each input rule; `tests/scenarios` |
| 13 Errors in the browser | Every page and every journey watches them; built-in fault "page-error" |
| 14 Pictures and traces | In the reports of the ten faults |
| 15 Severity | Ten faults, each sorted as planned |
| 16 Report | Point 12, looked at on desktop and phone width |
| 17 Developer Agent reads it, 18 repairs, 19 tests prove it | Point 13 |
| 20 Earlier failures | A bug that came back was `REOPENED` |
| 21 Daily run | Point 14 |
| 22 Data protected | The rehearsal with a stand-in for the owner's PC, below |
| 23 Features still work | All tests that existed before pass, see above |

### On the owner's PC

Not done yet. Step 10 of the installing guide fills this in.

## 21. Limits

- **Not run on the owner's PC.** The rehearsal here had the same ports and little memory, but another computer behaves differently.
- Everything marked NOT VERIFIED in point 11.
- The timer was not tried through a night with a real switched-off computer, and the notice on a real desktop was not seen.
- The installed Google Chrome: this cloud computer has only the test version of Chrome.
- `--ai` with a real model: tested with a stand-in only.
- Safari and Firefox, load tests, redraws inside React.
- Known weaknesses of packages are looked up by hand (`pnpm audit`). On 2026-12-29 it named the MongoDB driver that comes with mongoose 8 (it concerns addresses with `mongodb+srv` and a sign-in with OIDC; the app's own settings use neither) and the test tool vitest 3 (not in the images). Both need a new main version and were not changed.
- "Passed" means that no check failed. It does not mean that the app is free of bugs or cannot be attacked.
- The number of routes with success is counted, and it is not 100 percent.
- The repairs of the app reach the PC only when the app there is updated. Until then a run there finds those bugs again, and that is right.
