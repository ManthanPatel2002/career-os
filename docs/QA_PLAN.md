# Plan: CareerWays QA agent (`careerways qa`)

Status: **approved by the owner on 2026-12-28**, with the recommended answers of section 7. Written on the same day on top of `main` (`957c0f5`), where all 1,496 tests passed.

"CareerWays" means this app, CareerOS.

## 1. In short

You type **one command, `careerways qa`**. It starts its own private copy of CareerWays, opens Chrome, uses the app like a person, checks the server, the rules and the database behind it, and writes a report with pictures. Your real account, your real data and the outside world are never touched.

A second agent, the **Developer Agent**, can then repair the bugs that you approve. It works in a separate copy of the code. Only a test that failed before and passes afterwards may call a bug "fixed".

This does not start from zero. CareerWays already has 1,496 tests. The QA system runs them all, adds what is missing, and puts everything into one command, one report and one bug list.

## 2. What the audit found

I ran all server and browser tests once more and recorded all 38,480 requests that they made.

### Already there, will be reused

| Part | Today |
| --- | --- |
| App | Next.js website (59 pages), NestJS server (39 modules, 581 routes), MongoDB (69 collections), Redis with BullMQ for schedules |
| Tests | 821 in the packages, 437 on the server, 35 for page parts, 203 in Chrome |
| Test copy of the app | Every browser test file already starts its own server, website, database and file folder (`apps/web/e2e/harness.mjs`) |
| Stand-ins | OpenRouter, Google and websites (`fake-openrouter.cjs`, `fake-google.cjs`, `fake-sites.cjs`) |
| One door to AI | `AiService` and `packages/ai`, free models only, with quota |
| Agent pattern | 27 agents in the app: a name, one duty, a fixed list of tools, a log. The QA agents follow the same pattern |
| Documents | Architecture, features, database, security. The QA documents link to them and do not repeat them |

### Missing

One command, one report, a bug list with severity, comparison with the last run, finding unreliable tests, traces and videos, a daily run, a way from a bug to its repair. Only 6 of 20 browser files check accessibility, and only 1 watches for errors inside the page.

### Gaps, measured

| # | Gap | Number |
| --- | --- | --- |
| 1 | Server routes that **no test ever calls** | 60 of 581 |
| 2 | Routes that a test calls, but never with success. One of them is **changing the password** | 7 |
| 3 | Routes that write data, where no test tries a **refused** case (wrong input, somebody else's record) | 127 |
| 4 | Routes that the website seems not to use. My quick search can be wrong here; step QA2 looks at each | about 55 |

**No new bug was found so far.** I tried 17 of the 60 never-called routes with a test account: 15 answered correctly, and 2 rightly asked for a missing detail. Changing the password works too. Without a login, all 577 private routes refuse. "Not tested" is therefore not the same as "broken". But nobody would notice today if one of them broke tomorrow.

### Proven before writing this plan

- The server can list its own 581 routes, and its input rules can be read by a program: 300 routes with 1,633 fields. So tests for wrong input come from real rules, not from guesses.
- Requests can be recorded from outside, without changing the app.
- Playwright Test 1.63 and axe 4.14 run here together with the installed browser.
- The finished website files start on any port and are told at the start where their server is. So they need not be built again for the QA copy.

### Three traps on your PC

Found while preparing the start. The QA system must avoid them, and each gets its own test.

| Trap | Why it matters | What the QA system does |
| --- | --- | --- |
| The server reads the file `.env` in the project folder by itself, also in test mode. Tried with invented values | On your PC this file holds your **real keys**. Today's tests would run there with them | The QA copy and all existing tests run without that file and with empty or made-up keys |
| One server test (`workflows`) empties a queue at the fixed address 6379 | On your PC this is the Redis of your real app. The test uses its own part of it, number 7, but it does not belong there | It gets the Redis of the QA copy |
| The tests empty their databases and look for them on port 27017 when nothing else is said | On your PC another program uses that port | The command always names the QA database, and refuses to start without it |

## 3. How it works

```
careerways qa
   │
   ├─ 1 look at the code ─ 2 check the computer ─ 3 start the private copy
   ├─ 4 plan the run ───── 5 Chrome ─ server ─ rules ─ connections ─ security
   ├─ 6 sort the findings ─ 7 compare with the last run ─ 8 report
   │
   └─ only with --fix and your approval: Developer Agent ─ test again ─ final report
```

### 3.1 The private copy

The most important part for safety.

| | Your CareerWays | QA copy |
| --- | --- | --- |
| Website / server | 3000 / 4000 | 3900 / 4900 and up |
| Database | port 27018, `careeros` | own MongoDB on port 27919, names start with `careerways_qa_` |
| Queue | Redis on 6379 | own Redis on port 6390 |
| Files | your storage | own folder, emptied after the run |
| Keys | your `.env` | made-up keys |
| Internet | yes | **closed** |

- **Four locks.** The QA system refuses to start with your database, with your ports, with a database name that is not its own, or with real keys in the copy. Each lock has its own test.
- **The internet is closed for the copy.** A small guard in front of the server refuses every connection that leaves your computer, and writes it down. So no email, application or message can go out, even if a bug tried to send one. An attempt is itself a finding.
- **It tests what you really use.** On your PC it takes the program files out of the Docker images that you already run. So the PC does not have to build the website again, which needs much memory. For developers it can also use a fresh build. Step QA1 has to prove that this works; if not, the copy runs in its own containers from the same images.
- Your real app gets one harmless question: "are you up?" Nothing else.
- A healthy QA copy that already runs is used again. A second run at the same time is refused.
- When something is missing, such as Docker, the report says what, and only the parts that need it are marked BLOCKED.

### 3.2 Fitting your PC

Your PC has 6.6 GB memory. About 1.2 GB was free when I looked. One QA copy needs about 1 to 1.3 GB, measured here in parts: server 270 MB, website 140 MB, Chrome 330 to 500 MB, database 200 to 300 MB (this last number is an estimate).

So the QA system runs **one copy at a time** on your PC, limits the memory of its database, and measures free memory before it starts. With too little memory it stops before starting and tells you, so your PC does not freeze.

The existing tests alone take about 14 minutes here, one after another. Your PC will be slower. Goals for your PC: quick run about 5 minutes, daily run about 20, complete run about 60. These are goals. The real numbers come from the first run there.

### 3.3 The ten agents

Each is a real program part with one duty, a fixed list of tools and a log. No outside agent framework.

| Agent | What it really does |
| --- | --- |
| **1 Orchestrator** | Reads the command, plans the run, starts the others, avoids double work, collects results |
| **2 Codebase** | Builds the project map from the code: pages, routes, input rules, collections, schedules, connections, open markers, buttons without a server part, routes without a page. Done again only when the code changed |
| **3 Browser** | Playwright Test in Chrome, desktop and phone. Finds things by their visible name, as the present tests do |
| **4 Server** | Every route: without login, with wrong input, with another person's record, with correct input, twice at the same time; then looks into the database |
| **5 Business rules** | Checks the rules of `BUSINESS_LOGIC_MAP.md`. Each rule names the document or code it comes from |
| **6 Connections** | OpenRouter, job sources, Gmail, GitHub, MCP, files, Redis, schedules: with stand-ins. Real checks only when you switch them on |
| **7 Security** | Login, sessions, separation of users, uploads, internal addresses, hidden keys, orders hidden in foreign text, limits. Only against the private copy. OWASP's testing guide is the checklist |
| **8 Regression** | Bug history, bugs that come back, unreliable tests, comparison with earlier runs |
| **9 Report** | Summary, details, bug list, pictures, traces |
| **10 Developer** | A separate program that repairs approved bugs (3.7) |

### 3.4 What is tested

Three layers, all shown in one report:

1. **The 1,496 existing tests**, unchanged.
2. **New user journeys** with Playwright Test: your eight workflows, and four more that this app needs: freelance post to paid invoice; interview to offer; backup, deletion and restore; schedule missed because the computer was off.
3. **Checks made from the code itself:** all 581 routes, all 59 pages, all input rules. A new page or route is in the next run without anybody writing a test for it.

Every page in every run of layer 3: opens without errors in the page, no failed requests, no text wider than the screen, accessibility (axe), usable by keyboard, desktop and phone.

**Extra scenarios** are built by rules: empty, very long and special text, wrong files, expired login, slow network, double click, reload, back button, database away, quota used up, two researches at once. Each has a fixed expected result. AI may propose more. A proposal becomes a test only when its form is valid, its expected result can be checked, and it can run only in the private copy. New proposals are listed in the report.

**Downloads are really opened:** PDF and Word files are read and compared with the entered data, JPG and PNG are decoded and their size is checked.

### 3.5 Commands

| Command | What it does |
| --- | --- |
| `careerways qa` | The complete suite with stand-ins |
| `--quick` | Login, main pages, one journey, all routes without login |
| `--full` | The complete suite, then speed measured three times, memory growth, and the real checks you switched on |
| `--module=resume` | One area: `auth`, `dashboard`, `profile`, `resume`, `researcher`, `ai`, `sources`, `social`, `matching`, `recruiters`, `applications`, `email`, `github`, `integrations`, `scheduler`, `freelance`, `growth`, `security` |
| `--headed`, `--headless` | With or without a visible Chrome. Normal: without |
| `--regression` | Only tests of earlier bugs |
| `--daily` | The daily run (3.8) |
| `--report` | Opens the last report |
| `--fix` | Test, report, then the repair of approved bugs |
| `--help` | Help |

Added because they are needed: `careerways qa bugs` (list), `careerways qa approve QA-0007`, `careerways qa schedule --time 09:00` (also `--off`, `--status`).

The screen shows your ten steps with real counts: done of planned, passed, failed, skipped, time. When output goes to a file, it prints plain lines.

Installing it: `pnpm qa:install` puts a small starter into `~/.local/bin`. No administrator password is needed.

### 3.6 Findings and reports

- **Passed or failed is decided only by checks**, never by AI.
- A failed test is repeated once. Failed, then passed: "unreliable test", not "bug". Copy did not start: "test system failure", not "bug".
- The six kinds and five severities are exactly yours. Security, foreign data and data loss are CRITICAL by rule. AI may suggest a cause, and it stays "suspected" until a test proves it.
- Every bug has a fixed number such as `QA-0007`. The same fault keeps its number in the next run.
- Reports are in `qa/reports/<time>/` with all files you listed, plus `index.html`. `qa/reports/latest` always shows the last one.
- **Coverage is counted, not estimated:** routes called with success, routes with a refused case, pages opened, features with each kind of test. The five words (COVERED and so on) come from these counts. What is not tested stands on the first page.
- Reports, bug list and login files stay on your PC and are never put into Git. The repository is public, and an open security bug must not be readable there.

### 3.7 The Developer Agent

The way of one bug: NEW → TRIAGED → **you approve** → IN_PROGRESS → FIXED → VERIFIED. If it comes back: REOPENED. If it cannot be repaired: BLOCKED with the reason.

1. It gets only confirmed bugs, in the fixed form that you described.
2. First the bug must fail again. If not, it goes back.
3. It works in a **separate copy of the code** on its own branch, `qa/fix-…`. Your folder does not change.
4. It finds the cause, makes the smallest change and adds a test.
5. **The QA system, not the Developer Agent, tests the result:** the new test must fail on the old code and pass on the new code. Then the module, then all earlier bugs.
6. You get a repair report and the finished branch. **It never pushes, merges or installs anything.**

Report only is the normal setting. `--fix` repairs only approved LOW and MEDIUM bugs. HIGH needs your approval for that one bug. CRITICAL and security bugs get a repair plan, and the repair starts only after you confirm it separately.

The work of reading and changing code is done by **Claude Code**, which is already installed on your PC. It gets only the tools it needs, cannot read `.env`, and has a limit for each bug. It uses your Claude plan. Without it, everything except the repair works.

### 3.8 Every day at 9:00

- A timer of Ubuntu starts `careerways qa --daily` at 9:00, Asia/Kolkata. You can change or stop it. It is switched on by you, not by the installation.
- It looks at what changed, runs the critical tests, the earlier bugs, the main journeys and the modules whose code changed, and compares with the day before.
- New CRITICAL or HIGH bugs give a notice on the desktop.
- PC off at 9:00: the run is listed as **missed**. It is not started late by itself.
- Too little memory: it tries again until 11:00, then lists the run as not done, with the reason.
- The daily run uses **no** AI request.

### 3.9 AI

Only through the existing `packages/ai`, with free models. It may propose scenarios, group findings, suggest causes and write a short summary. At most 5 of your 50 free requests in one run, only when you start with `--ai`, and answers are kept, so the same question is not asked twice. It sees only invented test data and code that is already public. Without AI nothing is missing from the result.

### 3.10 Where it lives

```
qa/                    new package @careeros/qa
  src/cli/             command and screen
  src/agents/          the ten agents
  src/stack/           private copy, locks, internet guard
  src/map/             project map
  schemas/             fixed forms for findings, reports, handoff
  tests/journeys/      Playwright Test, pages/, fixtures/
  tests/rules/  api/  security/  integrations/
  tests/regression/    one test for every repaired bug
  scenarios/           scenario lists
  docs/                the four documents, made partly from the map
  config/              settings and limits
  reports/  .local/    not in Git
```

The app itself changes very little: only a name for a control that a test cannot find, and repairs of real bugs. New tools: `@playwright/test`, `@axe-core/playwright`, a PDF reader. All are free.

## 4. Steps

| Step | What | Your phases | Ready when |
| --- | --- | --- | --- |
| **QA0** Base | Package, command, ten-step screen, settings, `--help`, lock against two runs | 5 | `careerways qa --help` works after a fresh installation |
| **QA1** Private copy | Start, stop, four locks, internet guard, memory check, own database and Redis, from images and from a build | 6 | A test proves that every forbidden database, port and connection is refused |
| **QA2** Project map | Pages, routes, rules, collections, links between them, the four documents, coverage map; the 55 unclear routes decided one by one | 1, 2, 3 | A new route appears in the map by itself |
| **QA3** Existing tests | All 1,496 tests run from the command, one common result file | 3 | Same numbers as today |
| **QA4** Chrome | Playwright Test, test persons, desktop and phone, pictures, trace, video, page errors, every page | 4, 7 | A page broken on purpose gives a picture, a trace and a finding |
| **QA5** Journeys | The eight workflows and four more, modules A to O | 8 | Every module has journeys or an honest gap |
| **QA6** Server and database | The 581 routes, input rules, refused cases, record chain, double requests | 9 | Gaps 1, 2 and 3 are closed or explained |
| **QA7** Business rules and scenarios | Rule list with sources, extra scenarios | 10 | Every rule names its source |
| **QA8** Connections | Stand-ins for all, real checks that you can switch on | 11 | Never tested for real means NOT VERIFIED |
| **QA9** Security, access, speed | OWASP list, axe, speed limits, memory, slow database questions | 12 | List with done, not possible, not needed |
| **QA10** Findings and reports | Kinds, severity, numbers, history, unreliable tests, all report files, HTML | 13, 14 | Ten faults built in on purpose are found and sorted correctly |
| **QA11** Developer Agent | Handoff, approval, separate copy, repair, proof, coming back | 15, 16 | One real or built-in LOW bug goes from NEW to VERIFIED |
| **QA12** Daily run and finish | Timer, missed runs, notices, documents, complete run, final report with your 21 points | 17, 18 | Your 23 points checked one by one |

After each step: all tests, a commit, a push to the branch `feature/qa-agent`.

**How the QA system itself is tested.** A test system that always says "passed" is worse than none. So step QA10 builds ten faults into the private copy, among them a wrong score, a lost status, a page error, another person's data and a double record. The QA system must find every one. It must also find nothing in the healthy app.

## 5. Your list of modules

| Yours | In this app | Remark |
| --- | --- | --- |
| A Login | Login, second account, sessions, lock when idle | Password change has no success test today |
| B Dashboard | Home | |
| C Profile | Profile, skills, evidence, onboarding | |
| D Resume and ATS | Resume Studio | PDF, Word, text, PNG and JPG exist |
| E Researcher | AI Job Researcher | |
| F OpenRouter | AI models page, quota | Stand-in; a real check costs quota and is off |
| G Sources | Job sources, web search, alerts by email | **LinkedIn, Naukri and Indeed:** links, alert emails and the browser button are tested. Automatic search does not exist, because these sites forbid it |
| H Social feed | Hiring feed, hiring posts, browser button | |
| I Matching | Matches, score in eight parts | |
| J Recruiters | Recruiters, contacts, companies | |
| K Applications | Applications, application assistant | |
| L Outreach | Messages, email, approvals, inbox | Stand-in for Gmail. Nothing is sent |
| M GitHub, portfolio | GitHub, portfolio, profile texts | |
| N Settings | Accounts, integrations, MCP, settings, backup | |
| O Schedule, notices | Automation, notifications | With the own Redis of the copy |
| Not in your list | Freelance, interviews, goals, learning, journal, reviews, reports, assistant | Tested too |

## 6. Limits, said openly

- **No system finds every bug.** The report says what was tested and what was not.
- **Stand-ins do not prove real services.** Gmail, Indeed, Upwork and paid sources stay NOT VERIFIED until you switch on a real check.
- **Only Chrome.** Safari on an iPhone is not covered.
- **Unnecessary redraws inside React** cannot be measured in the finished website. Double requests and slow pages can.
- **Memory growth** is a warning sign, not proof.
- **Whether a text is well written** is not judged as passed or failed.
- The complete run is heavy for your PC. The best time is when you do not work on it.

## 7. Decisions for you

"Approve" takes the **recommended** answers.

| # | Question | Recommended |
| --- | --- | --- |
| 1 | Who repairs bugs? | **Claude Code** on your PC, with your Claude plan. The free OpenRouter models are used for ideas and summaries only. Whether they can repair code safely is not proven |
| 2 | May the new session repair LOW and MEDIUM bugs that it finds while building? | **Yes**, each with its own test and commit. HIGH, CRITICAL and security bugs are listed for you first |
| 3 | Daily run | **9:00 on your PC, without AI.** Installed, but you switch it on after the first good run |
| 4 | Real checks of outside services | **Off.** You can switch them on one by one later |
| 5 | Merge into `main` and installation on your PC | **You are asked once**, after the final report |

## 8. What your approval covers

A new cloud session gets this plan and your complete request, word for word, and works through QA0 to QA12 without asking between the steps. It may push **only** the branch `feature/qa-agent`.

Not covered: merging into `main`, any change on your PC, real emails, messages or applications, use of your real keys, buying anything. For these you are asked separately.

## 9. Your 23 points of "done"

| Points | Step |
| --- | --- |
| 1 one command | QA0 |
| 2, 3 understands the app, real feature list | QA2 |
| 4, 5 health, Chrome starts | QA1, QA4 |
| 6, 7 real clicks, journeys | QA4, QA5 |
| 8 to 10 server, rules, database | QA6, QA7 |
| 11 connections | QA8 |
| 12 wrong input and edge cases | QA6, QA7, QA9 |
| 13, 14 page errors, pictures, traces | QA4 |
| 15, 16 severity, report | QA10 |
| 17 to 19 Developer Agent, repair, proof | QA11 |
| 20 earlier faults | QA10 |
| 21 daily run | QA12 |
| 22 your data stays safe | QA1, tested in every run |
| 23 old features still work | QA3, after every step |
