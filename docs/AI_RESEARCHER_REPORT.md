# Report: AI Job Researcher

Branch `feature/ai-researcher`, 2026-12-23. Plan: [AI_RESEARCHER_PLAN.md](AI_RESEARCHER_PLAN.md). All steps AR0 to AR11 are built. Merged into `main` on 2026-12-24, after the owner's yes.

**In short.** You write one sentence. CareerOS shows how it understood it, asks your sources, shows results while it works, and ends with a counted report. This was tried for real with the open job sources. **No AI model has answered yet**, because no OpenRouter key was given. Everything with AI was tested with a fake.

| How sure | What |
| --- | --- |
| Tested with the real service | Research with 8 open job sources. The public model list of OpenRouter. Update and way back in Docker, with invented data |
| Tested with a **fake** only | Every AI answer, the OpenRouter key and quota, Brave web search, Gmail sending |
| Not measured | How well the real free models read, and the best group size. The order of the models is the one from the plan |
| Cannot be built | Automatic reading of LinkedIn, Naukri, Indeed and similar sites. They forbid it |

## 1. What the audit found

The full list is in section 2 of the plan. About two thirds already existed. Eight faults were found, each repaired one is covered by a test:

| # | Fault | Now |
| --- | --- | --- |
| 1 | Words in a job title counted as skills | They do not count |
| 2 | A listing with almost no text got a score | No score. The page says that it says too little |
| 3 | Listings that a source shows late were missed | A scan reaches back 48 hours |
| 4 | Sources were asked one after another | Four at a time, with live steps and cancel |
| 5 | A scan that stopped with the app stayed "running" | *Interrupted*, and it keeps what it found |
| 6 | Most sources were read only on the first page | A research reads more pages where the source allows it |
| 7 | One AI question could cost six requests | Two at most |
| 8 | The Google search source ends | Removed, with a note |

Found while testing: a source could deliver an address such as `javascript:…`, and it was shown as a link. The browser part already blocked it from running. Now it is dropped when it comes in. The same tests showed that a research with more than 3,000 fitting openings did not say that it was full. It says so now.

The last browser runs were slower than the ones before, and that showed three weak spots of slow computers. All are repaired:

- After an outage, *Retry* on *Job research* did not read your search settings again. Matches under 60 could stay hidden.
- *Go to the place* in the resume check could jump to the top instead of the line.
- Two quick status changes of an application: the second was refused. The field is now locked until the first is saved.

Three tests were also made more exact, because they could press or read the wrong thing on a slow computer. None was made weaker.

## 2. Structure

```text
Sentence -> plan by rules -> sources, 4 at a time -> original words kept -> rules -> duplicates
 -> AI reads what is unclear, in groups of 10 -> match -> risk -> order -> report
```

Rules and program code do everything that needs no AI. Existing modules were extended. There is no second system beside the old one. More: [ARCHITECTURE.md](ARCHITECTURE.md).

## 3. Screens

| Screen | What |
| --- | --- |
| `/researcher` | Sentence, plan preview with the words nobody understood, modes, sources, places, dates, history, daily times |
| `/researcher/:id` | Real steps, each source with its state, results as they come, cancel, go on, ask failed sources again, report |
| `/ai-models` | Connection, limits, work, models, use and faults |
| `/jobs` | Ten views on the same list |
| Page of an opening | Report and correct a wrong detail, words that AI read |

Looked at on desktop and at 390 pixels, while running, finished, cancelled, partly failed and out of quota. The accessibility check (axe) found nothing.

## 4. Modules

`apps/api/src/modules/research` (plan, run, AI work, report), `modules/ai` (one door to AI, model list, quota), `modules/jobs/corrections.ts`, `packages/ai` (`openrouter.ts`, `models.ts`, `research.ts`, `contracts.ts`), `packages/shared/src/research.ts`. All old addresses and routes still work.

## 5. Database

New: `research_runs`, `research_events` (removed after 90 days), `research_sync`, `raw_items`, `llm_models`, `llm_cache`. Extended: `jobs` (`corrections`), `saved_searches`, `job_searches`, `automation_runs`, `ai_usage`, `settings`. Nothing is deleted or renamed. New collections are part of backup, export and *Delete everything*. Details: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## 6. Agents

27 agents. New are *Research Planner*, *Web Research* and *Research Report*. The 13 agents of a research have a written contract in code: task, input, output, tools, model, replacement, time limit, tries, log and what happens on failure. A test fails when a part is missing, or when a step of the log belongs to no contract. No agent can send, approve or delete.

## 7. OpenRouter

- It is the only way to AI. The address is fixed.
- The key is stored encrypted and shown with four characters. It is cut out of logs and errors.
- **Free models only** is on. Four locks on the server: price 0 in a fresh list, highest price 0 in each request, only free replacements, and a full stop if a cost is ever reported.
- Paid models need the switch **and** a monthly limit.
- Private texts go only to services that keep nothing, after your yes, without name and contact details. Otherwise templates write the text, and the page says so.
- Ollama and Anthropic are no longer used. Old entries stay stored, switched off.

## 8. Models for each kind of work

| Work | Order | Without a model |
| --- | --- | --- |
| Understand a sentence | Nemotron 3 Ultra, INTELLECT-4, GLM-5.3, Nemotron 3.5 Super VL, `openrouter/free` | Rules read it |
| Read openings and posts | Nemotron 3.5 Super VL, INTELLECT-4, Particle-1, GLM-5.3 | Rules read; the rest waits |
| Sort unclear ones | Decider V1.3, Decider Flash V1.3 | Rules, or you decide |
| Short texts | Nemotron 3.5 Lightning, LFM-3, Flint V1.1, Gemma 4, `openrouter/free` | The text stays as it is |
| Explain a match | GLM-5.3 | Rules explain |
| Messages, letters, resume | GLM-5.3 | Templates and rules |
| Text of the report | Nemotron 3 Ultra, INTELLECT-4, Nemotron 3.5 Super VL, `openrouter/free` | Rules write it |

You can change the order. A model is used only after it passed a small test with your key.

## 9. Quota

50 free requests a day, 1,000 after buying 10 dollars of credits once, 20 a minute. The day starts at 05:30 India time. CareerOS plans 30 for research, 15 for other help and keeps 5 back. You can change this. It stays at 18 a minute and warns at 70 and 90 percent.

A research with AI is **estimated** at 6 to 11 requests. In the test with a fake, 23 openings needed 3. When the day is used up, the search goes on without AI and the open AI work waits. It goes on by itself, and is given up after three days.

## 10. The model list, read for real on 2026-12-23

546 models, 24 of them free. All 12 models of section 8 and `openrouter/free` are in the list and free. Four free ones keep nothing: GLM-5.3, both Deciders, and Scaledown Toolcall.

**Watch GLM-5.3.** It is the only one that may write your private texts. The plan noted 7 January 2027 as its end. The list gives no end date today, so CareerOS cannot warn you ahead. If it goes, templates write the texts.

## 11. Connected sources

These answered for real, without a key: Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy, Working Nomads, We Work Remotely, and Hacker News for posts. Mastodon and Bluesky answered in an earlier real test. Job boards of companies (Greenhouse, Lever, Ashby, SmartRecruiters and others) need the name of the company.

## 12. Sources that need a key

Adzuna, Jooble, Findwork, Reed, USAJobs (each free), Brave web search (asks for a payment card). Tested with saved examples or a fake only.

## 13. Sources that need an approval or sign-in

Gmail job alerts (your Google client and label), Indeed and Upwork through their official interface (your sign-in), private GitHub projects (your token), Freelancer.com (your access token, added on 2026-12-28).

## 14. Sources without a permitted interface

LinkedIn, Naukri, Wellfound, Glassdoor, Foundit, Cutshort, Instahyre, Hirist, Internshala, Fiverr. Use the links, the browser button, email alerts, or paste a post. The Muse and Bundesagentur are open, but refused this cloud network.

## 15. How a research works

1. **Plan.** Rules read role, skills, place, remote, days, kind, experience, pay and company. You see the plan before anything is searched, also the words nobody understood.
2. **Sources.** Four at a time. A failing one does not stop the others.
3. **Reading.** Rules first. AI only where they found too little. Each AI detail needs its words from the same opening, otherwise it stays empty.
4. **Match and risk.** Calculated by the program, with visible parts. The match compares your profile with a text. It is **not** your chance of getting the job.
5. **Report.** All numbers are counted. It names what was not searched.

Published, found and updated are three different times. No date is ever invented. You can correct a wrong detail. Your value stays after new scans.

**The real run on 2026-12-23,** without AI: "remote React developer jobs". 8 of 9 sources answered. The Muse refused this cloud network, and the report named it. 514 listings read, 33 fit, 105 more to check. An earlier run for "customer support jobs remote" read 154 and found 59.

## 16. How "only new" works

Each saved search has its own memory for each source: the last good scan. A new run reaches back 48 hours further, so late listings are found. What this search has shown before is not shown again, unless it changed. A failed source keeps its old mark, so nothing is skipped.

## 17. Schedule

08:00 everything, 15:00 only new, in your time zone, changeable. Up to three saved researches. Nothing runs until you tick "Run every day". Hourly scans use rules only. Missed runs are shown as missed. More: [AUTOMATION.md](AUTOMATION.md).

## 18. Contacts, messages and email

From a result you can make a message, email, tailored resume, cover letter, application, contact or freelance lead. There are 18 message types. New is the one for HR. "Not contacted", "message drafted" and "follow-up required" are worked out from your records.

**Nothing is sent without your approval of exactly that text and file.** LinkedIn and WhatsApp texts you copy and send yourself. Sent resumes never change.

## 19. Tests

Run on 2026-12-23 on the last code of this branch: 1,476 tests, none skipped. Before the last repairs, single browser tests failed when the computer was busy; section 1 says why.

| Suite | Passed |
| --- | --- |
| Shared rules | 488 of 488 |
| AI package | 117 of 117 |
| Documents | 138 of 138 |
| Job sources | 54 of 54 |
| Config, MCP client, MCP servers | 1, 4 and 8 |
| API with a real database, Redis and job queue | 430 of 430 |
| Parts of the pages | 35 of 35 |
| Whole app in a browser | 201 of 201 |
| Lint, types, all builds | clean |

### Your 29 points

Files are in `apps/api/test` or, with *(browser)*, in `apps/web/e2e`.

| # | Point | Shown by |
| --- | --- | --- |
| 1 | Open the researcher | researcher (browser) "the sentence is read while you write, and nothing starts without a role" |
| 2 | Write what you want | shared `research.test.ts`: 60 sentences give the right plan |
| 3 | Start | research-run "the plan is shown before anything is searched, with the words nobody understood" |
| 4 | A real run | Real run in section 15; researcher (browser) "live: results come while a source still works" |
| 5 | Profile is used | research-run "without a role it takes the ones of the profile; without both it asks" |
| 6 | Clear rules | research-run "from the sentence to the report: … every result says why" |
| 7 | Several sources | research-run "one failing source does not stop the others, and only it is asked again"; real run |
| 8 | Hiring posts | sources "posts are read one by one: clear ones are listed, unclear ones wait"; real run: 117 posts read |
| 9 | Real data | research-run "all sources down: it says so, and invents nothing" |
| 10 | Addresses and times | research-run "from the sentence to the report: real addresses, three times apart" |
| 11 | AI reads details | research-ai "23 openings are read in 3 requests, never one for each; every detail has its quote". **Fake** |
| 12 | A model for each task | ai "your own order and switches count, and the server refuses what does not fit". **Fake** |
| 13 | Replacement | `openrouter.test.ts` "the next tested model takes over"; research-ai "models that do not answer". **Fake** |
| 14 | Free only | ai "a cost reported for a free model stops everything until you decide"; `openrouter.test.ts` locks 1 to 3. **Fake** |
| 15 | Quota | ai "several requests at once cannot go over the limit together". **Fake** |
| 16 | Goes on without quota | research-ai "quota used up: nothing is lost, the reading waits with a time, and goes on by itself". **Fake** |
| 17 | Match | shared `listing-match.test.ts` and `shared.test.ts`; research-connect "a wrong detail: … the match changes" |
| 18 | Duplicates | posts "the same opening again"; research-ai "doubtful pairs get a hint; a model never joins two openings" |
| 19 | Results while running | researcher (browser) "live: results come while a source still works; cancel keeps them" |
| 20 | Only new | research-run "only new: the second time shows only what came since"; research-schedule |
| 21 | History | researcher (browser) "save, only new, history and change" |
| 22 | Contacts | posts "the author becomes one contact with only what the post says" |
| 23 | Messages | research-connect "a message, a tailored resume, a letter and an application come from one result, and nothing is sent" |
| 24 | Email with approval | communicate (browser) "apply by email: draft, exact preview, rejected first, then sent once". **Fake** Gmail |
| 25 | Resume | resume-connections "an application holds one exact version" |
| 26 | Applications | researcher (browser) "from a result: a wrong detail is put right, a letter and an application are made" |
| 27 | Honest state | ai "without a key nothing is asked, and the page says what to do"; ai-models (browser) |
| 28 | Tests | The table above |
| 29 | Nothing broken | All older tests pass; rehearsal in section 21 |

### Expectations that changed

Older tests were changed only where the plan changed the behaviour. No test was removed to get a pass.

- AI: the provider is `llm:openrouter`. The setup shows the OpenRouter card. A new Ollama or Anthropic service cannot be added; its page tests were replaced by those of *AI models*.
- Privacy: with "hide" switched off, expected pay may go out. Phone and contact details never do.
- Names are replaced by words such as `[name]` before a private text goes out.
- Two new daily rules, one new message type (18), a new version of the agent texts.

## 20. Security

- Every query checks the owner. A second account sees, stops and continues nothing of the first (tested).
- Text from outside is data. Tests with orders, tags and script in listings: shown as text, marked, nothing is sent, approved or opened.
- The start of a research takes only its own fields. Two starts at once make one run.
- Only `http` and `https` addresses become links. Web pages are opened only on public addresses and only when robots.txt allows it.
- Keys are not in logs, errors, exports or answers.

This lowers the risk. No program is safe against everything. More: [SECURITY.md](SECURITY.md).

## 21. Limits

- **AI is not proven.** With your key, the page tests the models. Reading quality can differ from what the plan hopes.
- Not every opening on the internet is found. Each report says what was asked and what was not.
- One research keeps 3,000 openings. More are in *Job research*. The report says so.
- Free models come and go. Private texts may often be written by templates.
- Reading works best in English.
- Web search opens at most 25 pages in one research.
- The terms of Brave could not be read here. Read them before you buy anything.

**Speed,** in this cloud computer: a real research took 12 to 24 seconds. 5,000 invented openings took 20 seconds, and the result page 0.1 seconds. Your PC will differ.

**The update was rehearsed in Docker** with the real Dockerfiles, a throwaway database, 25 openings and invented records:

| Step | Result |
| --- | --- |
| Update from `main` | No collection has fewer records. 2 automation rules and 6 empty collections are new. The stored file is there. 44 of 44 pages without a failed request |
| Second start | Nothing changes |
| Old version on the new data | 42 of 42 pages |
| Damaged backup | Refused, nothing touched |
| Way back with the backup | Every collection exactly as before, compared by checksum. The file is there. 42 of 42 pages |
| Forward again | 44 of 44 pages |

## 22. Commands

```bash
pnpm install
pnpm build
pnpm --filter @careeros/api start      # http://127.0.0.1:4000
pnpm --filter @careeros/web start      # http://localhost:3000

pnpm test                              # unit tests
pnpm --filter @careeros/api test:e2e   # needs MongoDB
pnpm --filter @careeros/web test:e2e   # needs MongoDB and a build
pnpm -r lint

docker compose build api && docker compose build worker && docker compose build web
docker compose up -d
infrastructure/scripts/backup.sh       # before every update
```

First use: open **AI Job Researcher**, write a sentence, press *Start research*. For AI: **AI models → Add key → Test connection and models**.

## 23. What needs your yes

1. May the PC be updated? Steps: [PC_UPDATE_STEPS.md](PC_UPDATE_STEPS.md).
2. If you want AI: enter a free key in the app. Never write it in a chat.

Nothing was deployed, bought or sent.

## 24. Tested on your PC

Date: 2026-12-24. In a visible browser, with the owner's own account; the owner signed in personally. All test records were named `TEST` and are removed. Nothing was sent to anyone. The PC had run the hiring posts and the Resume studio since the evening before without a test round, so those parts were tested here too.

### The update

| Step | Result |
| --- | --- |
| Start | Commit `56314c4` (hiring posts and Resume studio). The way back is this commit |
| Warning about Ollama | Ollama was the default AI here. The owner was told before the update and said yes. The `ollama` container still runs; it was not removed |
| Backup | `storage/backups/20261224-093059`, made with the new scripts. A second one, `20261224-092913`, was checked with a test restore |
| Build | `api`, `worker`, `web`, one at a time, no error. All three run the new images |
| Start of API and worker | Healthy, no error in the logs. "Scored N jobs again" is not in the log: this account has no jobs, so nothing was scored |
| Records after the update | None lost. `automation_rules` 10 to 12 (08:00 and 15:00). `research_runs`, `research_events`, `research_sync`, `raw_items`, `llm_models` and `llm_cache` are new and empty |
| Going back | Not needed, so not tried on the PC |

### Pages

Every page was opened at 1440 and 390 pixels wide. None had an error, a failed request or a page wider than the phone.

| Pages | Result |
| --- | --- |
| The 37 screens of the redesign | Passed |
| Hiring feed, Accounts & capabilities, Analytics → Jobs | Passed |
| Resume studio, all six tabs, and one resume with form and preview | Passed |
| AI Job Researcher with *Saved* and *History* | Passed |
| AI models, all four tabs | Passed. It says that OpenRouter is not set up and that Ollama is switched off |
| The ten views on *Job research* | Passed; each view selects its filter |
| Older pages: matches, email, job sources, messages, recruiters, the job lanes | Passed |

### Scenarios

| Scenario | Result |
| --- | --- |
| `TEST` post with an invented name and an `example.com` address | Passed. Company, place, remote, full-time, skills and the email were read, each with its quote. Accepted, it appears in *Job research* as a hiring post |
| `TEST` resume: form, PDF, Word, check, delete | Passed. The PDF and the Word file are real files (14.7 and 9.8 KB). The check gave 88 |
| One research with a sentence | Not testable. No job source is switched on, so *Start research* stays off. Switching sources on would change the owner's settings |
| One real scan | Not testable, for the same reason |
| Mastodon, Bluesky, Gmail alerts | Left off |

### Services

| Service | What the page says |
| --- | --- |
| Gmail | Not configured |
| GitHub | Not connected |
| Indeed, Upwork | Need the owner's sign-in |
| Adzuna, Jooble | Need a key |
| OpenRouter | Not set up. The owner enters a key under **AI models → Add key** |
| Ollama, Anthropic | Switched off, as planned |
| Database | Connected. *Test now* passed |
| Remotive | Switched off. The read-only test reached it: "API reachable (12 jobs listed)" |

Not tested: a research with AI and *Test connection and models*, because there is no OpenRouter key yet.

### Seen on the way

The first, third and fourth point were corrected on 2026-12-28: the list says how many openings the lowest score leaves out, an opening can be deleted for good, a deleted resume that no record uses is really deleted, and an open page follows its address.

- A post that scores low is not shown in the view *Hiring posts* until *Show every score* is chosen, and the counters above the list then say 0. The test post scored 8%, because this profile has no skills saved yet.
- *Start research* is off when no source is on. The reason is only shown in the plan preview ("0 switched on"), not beside the button.
- *Delete* on a job only hides it, and a deleted resume stays in the database marked as deleted. So the `TEST` records were removed in the database by their id.
- Opening `/analytics?tab=…` sets the tab when the page loads. Changing only `?tab=` on an open page does not switch it.
- Two Claude sessions ran these steps at the same time. Both made a backup, signed in and made a `TEST` resume. Only one should run the update.

### Records after the clean-up

No record of the owner is missing or changed. Compared with the count right after the update, only these grew: logs (`agent_runs`, `audit_logs`, `automation_runs`, `job_searches`), two sign-ins (`sessions`), the model list (`llm_models`, 547), eight rows that the Accounts page makes for the new sources (`connected_accounts`), and the stored result of the Remotive test (`job_sources`, still switched off).
