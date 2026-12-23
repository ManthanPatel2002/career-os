# Plan: AI Job Researcher with OpenRouter

Status: **approved by the owner on 2026-12-23**, with the recommended answers of section 9. Written on 2026-12-23 on top of `main` (`56314c4`), which holds the redesign, the hiring posts and the Resume Studio. All 1,265 tests passed there before this plan was written.

"CareerWays" means this app, CareerOS.

## 1. In short

You open **AI Job Researcher**, write what you want ("Find remote MERN jobs in India from the last 24 hours"), and press **Start researching**. CareerOS then:

1. reads your career profile,
2. turns your sentence into clear search rules, which you can see and change,
3. asks all your switched-on job sources at the same time,
4. sorts, reads, joins duplicates, compares with your profile, checks risks,
5. shows results while it is still working, and a report at the end.

All AI goes through **OpenRouter**. "Free models only" is on, and the server enforces it. When the free quota is used up, the search goes on without AI, and the open AI work waits.

This is not a second system. About two thirds of your request already exists in CareerOS (section 2). New are the OpenRouter part, the research run with live progress, web search, and your own search sentences.

## 2. What the audit found

### Already there, will be reused

| Area | Today |
| --- | --- |
| Job sources | 26 readable sources: 9 open APIs, Mastodon and Bluesky, 2 feed readers, 7 kinds of company job boards (Greenhouse, Lever, Ashby and others), 6 with a key (Adzuna, Jooble and others). 14 sites such as LinkedIn, Naukri and Indeed only as links, because they forbid automatic reading |
| Hiring posts | Reader for posts, hiring feed, browser button ("Share to CareerWays"), Gmail job alerts, pictures and files |
| Joining | Duplicates, reposts, updates, closing, undo |
| Match and risk | Score in eight visible parts, risk in four levels with reasons |
| Around it | Career profile, Resume Studio, letters, messages, contacts with statuses, applications, approvals, Gmail sending, schedules, reports |
| Agents | 24, with a log of every run and every model call |
| Safety | Encrypted keys, protection against internal addresses, robots.txt, marking of foreign text, AI privacy settings |

### Missing

Research from your own sentence, live progress, cancel and resume, research history with a report, several AI models for different work, model list, quota, cache for AI answers, web search, sync state per saved search.

### Faults found on the way

| # | Fault | Effect | How found |
| --- | --- | --- | --- |
| 1 | Skills in a job title count as requirements | "React and Node.js Developer. We are hiring." counts as 2 of 2 skills. You asked that title words alone never give skill points | Tested |
| 2 | A listing with almost no text still gets a score | "Developer. We are hiring." gets 44 of 100. Hiring posts correctly get no score in that case | Tested |
| 3 | The hourly scan drops a listing that is dated more than an hour before the newest one seen, even if it was never seen | Late listings are missed until the next full scan | Read |
| 4 | Sources are read one after another, and the page waits until the end | Slow. No progress, no cancel | Read |
| 5 | If the app stops during a scan, the scan stays "running" for ever | Wrong history | Read |
| 6 | Most sources are read only on their first page | Fewer results than possible | Read |
| 7 | One failed AI question can cost up to 6 requests: 3 tries, twice. "Too many requests" is tried again after half a second | With 50 free requests a day this would waste the quota | Read |
| 8 | The Google search source ends on 1 January 2027 | It stops working | [Google](https://developers.google.com/custom-search/v1/overview), [report](https://heise.de/-11152411) |

There is no Gemini or DeepSeek connection in CareerOS to remove. Today it can use Ollama, Anthropic, or any "OpenAI-compatible" service. No model is set up as a default.

## 3. OpenRouter: what is true today

Checked on 2026-12-23 in OpenRouter's live model list and its official pages. No key was used, so no model has answered a question yet.

### Limits

- Without bought credits: **50 free requests a day, 20 a minute**, for the whole account. After buying 10 credits once: 1,000 a day. More keys do not help. [Source](https://openrouter.ai/docs/api-reference/limits)
- The day starts at 00:00 UTC. That is **05:30 in India**. So the runs at 8:00 and 15:00 share one day's quota.
- OpenRouter tells the real numbers: `free_model_daily_requests` with used, limit and remaining. CareerOS will show these, not only its own count.
- A list of fallback models that holds a paid model **costs money**, even if the first one is free. [Source](https://openrouter.ai/docs/guides/routing/model-variants/free)

### Your proposed models

| Model | There today | Fixed JSON format | What happens to the text | Remark |
| --- | --- | --- | --- | --- |
| `nvidia/nemotron-3-ultra-550b-a55b:free` | Yes | **No**, only tool calls | Kept, used for training | Was answering only 37% of requests in the half hour I looked, 95% over the day |
| `nvidia/nemotron-3.5-super-vl:free` | Yes | Yes | Kept, used for training | Good for reading listings |
| `nvidia/nemotron-3.5-lightning:free` | Yes | **No**, only tool calls | Kept, used for training | Fast, 100% over the day |
| `prime-intellect/intellect-4:free` | Yes | Yes | Kept, used for training | 85% over the day |
| `perplexity/pplx-decider-v1.3:free` | Yes | Own interface | **Not kept** | Not a chat model. It answers typed questions with probabilities through `/api/v1/decisions` |
| `openrouter/free` | Yes | Picks a fitting one | Depends on the model | Picks **at random** |

Other free models that fit: `z-ai/glm-5.3:free` (fixed JSON, text **not kept**, but it ends on **7 January 2027**), `particle-ai/particle-1:free`, `liquid/lfm-3-1.7b:free`, `recursive/flint-v1.1:free`, `google/gemma-4-31b-it:free`.

### The most important point: your private data

NVIDIA writes about its free models: do not upload confidential or personal data, use is logged to improve its products. So your resume must not go there.

Today only four free text models are on OpenRouter's list of services that keep nothing: GLM-5.3, two Deciders, and one for tool calls. After 7 January there may be **no free chat model** that is fit for your resume.

The plan handles this with three classes of text:

| Class | Example | Goes to |
| --- | --- | --- |
| **Public** | Job listings, hiring posts. Emails, phone numbers and names are taken out first | Any free model |
| **Profile without identity** | "4 years, React, Node.js, remote". No name, no employer | Only services that keep nothing |
| **Private** | Resume lines, letters, messages | Only services that keep nothing, without contact details, and only after you allowed it |

OpenRouter enforces this for each request (`data_collection: deny`, `zdr: true`). If no fitting model exists, rules and templates do the work, as today, and the page says so. **The research itself needs only public text, so it works in any case.**

## 4. How it will work

```text
Your sentence -> Search plan -> Sources, 4 at a time -> Raw text kept -> Rules sort out
 -> Duplicates joined -> AI reads the unclear rest in groups -> Match -> Risk -> Order -> Report
        every step writes a real event -> live page
```

### 4.1 One door to AI

- One client in `packages/ai` for chat, decisions, model list, quota and the list of services that keep nothing. All 25 places in CareerOS that use AI today go through the same door, so they move to OpenRouter without being rewritten.
- Ollama, Anthropic and other services are no longer used. Saved entries are **switched off, not deleted**. You can delete them.
- The key is entered in the app and stored encrypted, or set as `OPENROUTER_API_KEY`. The browser only ever sees `sk-or-…last four`. Keys are cut out of logs and errors.
- The address is fixed to `openrouter.ai`, so the key cannot be sent elsewhere.
- Headers: `X-OpenRouter-Title`. `HTTP-Referer` stays empty by default, because it makes the app appear in OpenRouter's public list.

### 4.2 Model list and choice

- The list is refreshed once a day and by a button. For each model: free or paid, sizes, text or pictures, tool calls, fixed JSON, keeps text or not, end date, last success, last error, on or off, order.
- A model is used for a task only when it has what the task needs **and** passed a small test. You can change the choice in the settings. The server checks it again.
- If a model fails, the next tested one takes over. If a model has an end date, you are told 14 days before.

| Work | First choice | Then | Text class |
| --- | --- | --- | --- |
| Understand an instruction, more job titles | Nemotron 3 Ultra | INTELLECT-4, GLM-5.3, Super VL | Public |
| Read listings and posts, in groups | Nemotron 3.5 Super VL | INTELLECT-4, Particle-1, GLM-5.3 | Public |
| Sort unclear posts, doubtful duplicates | Decider V1.3 | Decider Flash, then rules or your decision | Public |
| Short texts in large numbers | Nemotron 3.5 Lightning | LFM-3, Flint, Gemma 4 | Public |
| Explain a match in words | GLM-5.3 | Rules | Profile without identity |
| Messages, letters, resume wording | GLM-5.3 | Templates and rules | Private |
| Text of the research report | Nemotron 3 Ultra | INTELLECT-4, then rules | Public |
| Last way out for uncritical public text | `openrouter/free` | Wait | Public |

This is a start, not a promise. Step AR2 measures each model on example texts, and the measured order wins.

Models without fixed JSON answer through one empty tool call. Every answer is checked against its format. This way still has to be proven in AR2.

### 4.3 Free means free: four locks

1. The server accepts only models whose price in the fresh list is 0.
2. Each request says: maximum price 0.
3. Fallback lists hold only free models.
4. If OpenRouter ever reports a cost above 0, AI stops at once and you are told.

Paid models work only after you switch off "Free models only" and set a monthly limit in dollars.

### 4.4 Using 50 requests well

- **Rules first.** They already read kind, place, pay, skills and contact. AI gets only what rules cannot decide.
- **Groups.** 8 to 15 openings in one request. Never one request per job. AR2 finds the right size.
- **Memory.** The same text is never sent twice. A new answer is made only when the text, your profile, the rules or the model choice changed, or you ask for it.
- **Order when it gets tight:** search plan, reading good candidates, comparing, hiring posts, messages, report. Everything else waits.
- **Budget,** changeable: 30 for research, 15 for other help, 5 kept back. Warnings at 70% and 90%.
- **At most 2 tries** for a request, with the waiting time that OpenRouter names. No endless tries.

| One research run, estimated | Requests |
| --- | --- |
| Understand the instruction (0 for a saved search) | 0 to 1 |
| Sort the unclear ones | 1 to 2 |
| Read about 60 good candidates | 4 to 6 |
| Explain the ten best | 0 to 1 |
| Report | 1 |
| **Together** | **6 to 11** |

**When the quota is used up:** searching, storing, rules, duplicates, match and risk go on. AI work is marked "waits for quota" with the time of the next day. It then continues by itself, best openings first. No opening is lost because of AI.

### 4.5 The research run

- **Search plan.** Rules read roles, skills, places, remote, days, kind of work, experience, pay and company from your sentence. AI helps with the rest. The page shows what was understood and **which words were not**. "Change and run again" is one click.
- **From your profile:** target roles, confirmed skills, places, pay. Nothing you already entered is asked again. Unconfirmed skills are marked and count less.
- **Modes:** everything, only new, last 24 hours, last 7 days, own dates.
- **At the same time:** 4 sources, each within its own limits. One failing source does not stop the others.
- **Own process:** the run goes on when you close the page. If the computer stops, the run is marked "interrupted" and can go on from the last finished source.
- **Cancel, continue, try failed sources again.** Results found so far stay.
- **Three times are kept apart:** published, found, updated. If a source gives no date, the page says "no date". A date is never invented.

### 4.6 Only what is new

Each pair of saved search and source has its own memory of the last good scan. A new scan reaches back 48 hours further, so late listings are found. Known ones are recognised and not shown as new. This repairs fault 3.

### 4.7 Web search

| Service | Free part | What it demands | In this plan |
| --- | --- | --- | --- |
| [Brave Search](https://api-dashboard.search.brave.com/documentation/pricing) | 5 dollars a month, about 1,000 searches | Reports say: payment card, a mention in the app, and results may not be stored | First service. Off until you add a key |
| A second one without a card, for example Tavily | Guides say 1,000 a month | Its rules must be read first | Added only if its rules allow this use |
| OpenRouter's own web search | None, from about 1 dollar per 1,000 | Costs credits | Not used |
| Google | Ends on 1 January 2027 | | Removed, with a note |

Because results may not be stored, CareerOS keeps them only during the run. It then opens the **original page**, if that page allows it, and stores what it read there. LinkedIn, Naukri and Indeed pages are not opened. You get them as links, and the browser button takes over what you select.

A model never "searches the internet" here. Only real search services do, and every result shows its address.

### 4.8 What AI may and may not do

- It fills in fields, sorts, and words texts. It has no tool that does anything.
- Every field needs a quote from **its own** listing. Without the quote the field stays empty. This also catches a mix-up inside a group.
- Emails, phone numbers and links are read by rules only.
- The match score, the risk level and all numbers in the report are calculated by the program. AI can only explain them.
- Text from outside is data. Orders inside it are never followed.

### 4.9 Screens

| Screen | What |
| --- | --- |
| **AI Job Researcher** (`/researcher`), new, first in *Find work* | Input, examples, start, mode, sources, places, dates, kind, experience, lowest match, saved searches, quota, state of the sources |
| **Running research** (`/researcher/:id`), new | Real steps, each source with its state, counts, model in use, requests used, log, results as they come, report |
| **History**, tab in the researcher | All runs, with "run again" and "only new" |
| **Job research**, extended | Ten views on the same list: all, formal, remote, hiring posts, freelance, contract, recruiter posts, high match, saved, to check |
| **AI models** (`/ai-models`), new | Connection, key, test, model list, choice per task, order, quota, tokens, cost, errors, "Free models only" |
| Job page, contacts, applications, Resume Studio | Already do what you describe. Links from the results are added |

Progress shows "7 of 12 sources done", never an invented percentage. No second menu entry for things that exist. The look follows the approved redesign, also on a phone. There is no Figma file in the repository.

### 4.10 Agents

| Your agent | In CareerOS |
| --- | --- |
| 1 Main orchestrator | *Career Researcher* gets the research run |
| 2 Research planner | **New** |
| 3 Structured job research | *Job Discovery*, now with parallel work and paging |
| 4 Social hiring research | *Hiring Posts* |
| 5 Web research | **New** |
| 6 Extraction | *Job Intelligence* and *Hiring Posts*, now in groups |
| 7 Matching | *Job Matching* |
| 8 Deduplication | *Opportunity Lifecycle* |
| 9 Company and recruiter | *Company Research* and *Contacts* |
| 10 Trust | *Risk Check* |
| 11 Outreach | *Outreach* |
| 12 Resume recommendation | *Resume* |
| 13 Final report | **New** |

Each of the 13 gets a written contract in code: task, input format, output format, tools, model need, replacement, time limit, tries, log, behaviour on failure. A test fails if one part is missing.

### 4.11 Database

Only additions, with a tested way back.

| New | For |
| --- | --- |
| `research_runs` | Sentence, plan, mode, sources with state, counts, models, tokens, report |
| `research_events` | Live steps. Removed after 90 days |
| `research_sync` | Last good scan for each saved search and source |
| `raw_items` | Original text, address, time and run, apart from the cleaned opening. Only where the source allows it |
| `llm_models`, `llm_cache` | Model list, answers by content |

Extended: `ai_usage` (real model, group size, waiting work), `saved_searches` (sentence and rules), `job_searches` (run), settings. Existing records already cover opportunity, sources of an opportunity, match, risk, company, recruiter, interactions, messages, applications and notifications. All new collections go into backup, export and *Delete everything*, except the model list, which holds nothing personal.

MongoDB has no foreign keys. Unique indexes, checks in the code and the owner's ID in every query do that work, as today.

### 4.12 API

New groups `research` (create, list, get, events, results, cancel, resume, retry sources, saved searches) and `ai` (state, key, test, models, refresh, tasks, quota, use, health). Live events use Server-Sent Events. If they are blocked, the page asks every 3 seconds. All old routes stay.

### 4.13 Schedule

- **08:00** full research, **15:00** only new, India time, changeable. These two use AI.
- The hourly scans stay and work with rules only, so they cost no quota.
- If the PC was off, the missed run is shown as missed or caught up after the start. Never as done.

## 5. Steps

| Step | What | Your phases | Size |
| --- | --- | --- | --- |
| **AR0** Repair and base | Faults 1, 2, 3, 5 and 7. Database additions. Old scores are worked out again once | 1 | M |
| **AR1** OpenRouter | Client for chat and decisions, encrypted key, errors, waiting times, fake OpenRouter for tests. All AI in CareerOS moves over | 3 | M |
| **AR2** Models | List, needs per task, tests, choice, replacement, four locks. Measurement with a real key | 4, 5 | L |
| **AR3** Quota | Budget, real numbers, groups, memory, waiting work | 5 | M |
| **AR4** AI models page | Settings, use, warnings, privacy classes | 2, 3 | M |
| **AR5** Research run | Search plan, parallel sources, paging, raw text, cancel, continue, live events | 6, 7, 8, 11 | L |
| **AR6** Web search | Search services, original pages, Google source removed | 10 | M |
| **AR7** Researcher page | Input, live page, results, history, ten views | 2, 14 | L |
| **AR8** Reading and order | Group reading with quotes, match, risk, duplicates in doubt, report | 11, 12, 13 | L |
| **AR9** Only new, and schedule | Memory per saved search and source, 08:00 and 15:00, missed runs, warnings | 15 | M |
| **AR10** Connections | Contacts, messages, email with approval, tailored resume, application from a result | 9, 16, 17 | M |
| **AR11** Finish | Attacks, large amounts, accessibility, update and way back in Docker, documents, report | 18, 19 | L |

After each step: all tests, a commit, a push to the branch `feature/ai-researcher`.

## 6. Tests

- **Fake OpenRouter** that behaves like the documented one: wrong key, 402, 429 with and without waiting time, 502, 503, error inside a good answer, empty answer, broken JSON, model gone, model suddenly paid, quota used up. No test needs a key or costs quota.
- **Real tests, small and separate:** model list and limits without a key. With your key: connection, one test for each chosen model, one real research. The report names the date, the model and the number of requests.
- **Reading quality:** the 80 example posts kept apart, and new listings with invented companies. The report shows rules alone against rules with AI. If AI is not better, it is not used for that part.
- **Research:** 60 sentences for the planner, one source down, all sources down, app stopped in the middle, cancel, second run without doubles, late listing, 5,000 openings.
- **Attacks:** orders hidden in listings, addresses that point into your network, a key in an error text, results of another user, paid model sent past the page.
- **Everything old:** all 1,265 tests keep passing. A test changes only where a fault above changes the right result, and the report lists each one.

## 7. Your 29 points

| # | Point | Step |
| --- | --- | --- |
| 1 to 4 | Open, write, start, real run | AR5, AR7 |
| 5, 6 | Profile, clear rules | AR5 |
| 7 | Several sources | AR5, tested for real with open sources |
| 8 | Hiring posts | Exists, connected in AR5 |
| 9, 10 | Real data, addresses and times | AR5 |
| 11 to 13 | AI reading, models per task, replacement | AR2, AR8 |
| 14 to 16 | Free only, quota, goes on without quota | AR2, AR3 |
| 17, 18 | Match, duplicates | AR0, AR8 |
| 19 | Results while running | AR7 |
| 20, 21 | Only new, history | AR7, AR9 |
| 22 to 26 | Contacts, messages, email with approval, resume, applications | Exist, connected in AR10 |
| 27 | Honest state of connections | AR4, AR6 |
| 28, 29 | Tests, nothing broken | Every step |

## 8. Limits, said openly

- **Free models come and go.** Two of the good ones may be gone in a month. CareerOS will handle it, but quality can change.
- **Private texts may often be written by templates**, because free models that keep nothing are rare.
- **50 requests a day** are enough for two to four researches, not for everything.
- **Not every job on the internet is found.** Each report says which sources were asked, how far back, and what failed.
- **LinkedIn, Naukri and Indeed** cannot be searched automatically. Links, browser button, email alerts and pasted posts remain.
- The match score compares your profile with a text. It is not the chance of getting the job.
- Reading works best in English. Other languages are marked.

## 9. Decisions for you

"Approve" takes the **recommended** answers.

| # | Question | Recommended |
| --- | --- | --- |
| 1 | OpenRouter only. This also ends the use of Ollama and Anthropic in CareerOS | **Yes**, as you asked. Old entries stay stored, switched off |
| 2 | Private texts only to services that keep nothing | **Yes.** Templates when there is none |
| 3 | Free models only | **On** |
| 4 | Web search | **Brave**, off until you add a key. A second one only if its rules fit |
| 5 | Schedule | **08:00 and 15:00 with AI**, hourly scans without AI |
| 6 | Merge into `main` | **You are asked once**, after the final report |

**What you do:** make a free key on [openrouter.ai/keys](https://openrouter.ai/keys). The new session shows a secure form for it. Never write the key in the chat. Everything except the real AI tests also works without it.

## 10. What your approval covers

A new session works through AR0 to AR11 without asking between the steps. It may push **only** the branch `feature/ai-researcher`.

It may use an OpenRouter key you enter in the secure form, for free models only and with invented or public texts only.

Not covered: merging into `main`, any change on your PC, buying anything, creating accounts, sending anything to anyone. For these you are asked separately.

## 11. Details of the request that must not get lost

**Input examples that must work:** new MERN jobs in Ahmedabad and Gandhinagar; remote React in India; Node.js backend from the last six hours; freelance React and Node.js projects; hiring posts from HR managers and founders; matching my resume; since my last scan; international remote full-stack; recruiters currently hiring for my skills.

**Live page:** run number, instruction, start time, chosen sources, present step, sources done, open and failed, found, processed, matches, AI requests, present model, quota. Steps: profile, plan, search words, formal sources, public posts, reading posts, reading details, duplicates, match, risk, order, report.

**Card:** title, company, author, source, original address, published, found, place, work mode, kind, experience, skills, pay, match, risk. **Actions:** open source, details, save, dismiss, application, tailored resume, cover letter, message, email, add to contacts, report wrong details. A post by a person is always labelled as a hiring post, never as a checked vacancy.

**Shown apart, never as one number:** profile match with its parts, freshness, how sure the source is, risk, readiness to apply.

**Fields read:** role, company, description, skills, experience, place, remote, pay, kind, contact email, public phone, author, company address, application address, date, quotes. Missing means empty.

**Kept for each run:** request, rules, mode, times, state, sources, errors, new, updated, duplicates, AI use, models, tokens, report.

**Report:** sources asked, done, failed; found, new, updated; best matches, remote, freelance, hiring posts, recruiters, records to check. Every recommendation leads to its original text.

**Each source tells:** ID, name, group, sign-in, abilities, filters, limits, delay, attribution, storage rule, state. What it cannot do is said openly. Sources: connect, disconnect, test, switch on and off, details, next page, limit state, sync state.

**Contact statuses asked for:** new, not contacted, message prepared, connection requested, contacted, replied, interested, follow-up required, rejected, archived. Add only what is missing.

**Messages:** LinkedIn connection and direct message, recruiter, HR, founder, freelance proposal, referral, follow-up, WhatsApp. Copy and open the original page. No automatic sending outside approved Gmail.

**Applications:** the statuses from the request, the exact resume version, original address, follow-up. Submission only on the official page by the owner, or through an official interface after approval.

**MCP** stays optional: known servers only, least rights, foreign output is data, approval for sensitive actions.

**Variables in `.env.example`:** `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, optional `OPENROUTER_APP_TITLE` and `OPENROUTER_APP_URL`, `BRAVE_SEARCH_API_KEY`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`. The existing names for Google, MongoDB, Redis and time zone stay, so that no installation breaks. The documents map them to the names in the request.

**Final report (22 points):** audit, structure, screens, modules, database, agents, OpenRouter setup, model table, quota plan, model list results, connected sources, sources that need a key, that need approval, that have no public interface, how research works, how "only new" works, schedule, contacts and email, tests with real results, security, limits, exact commands.

**Rules from the request:** OpenRouter is the only way to AI. No Gemini or DeepSeek directly. No paid model without a word. Free is not unlimited. No invented jobs, connections, dates or contacts. No forbidden reading of websites. No keys in the open. Nothing sent without approval. No old resume version overwritten. No data destroyed. No push, merge or deployment beyond section 10. What works today keeps working.
