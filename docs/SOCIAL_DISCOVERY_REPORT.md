# Report: hiring posts

Branch `feature/social-hiring`, 2026-12-23. Plan: [SOCIAL_DISCOVERY_PLAN.md](SOCIAL_DISCOVERY_PLAN.md). How to use it: [HIRING_POSTS.md](HIRING_POSTS.md).

**In short.** All ten steps of the plan are built. All 1,000 automated tests pass. Reading public posts was tried on the real Mastodon, Bluesky and Hacker News. Gmail, Google sign-in and AI models were tested with fakes only. Nothing was sent to anyone, and nothing was changed on your PC.

| How sure | What |
| --- | --- |
| Tested with the real service | Mastodon, Bluesky, Hacker News |
| Tested with a **fake** | Gmail alerts, answers and sending, Google sign-in, AI models |
| Tested in part | Browser button: the real extension in Chromium, but the test raises the menu click. Edge and Brave were not tried. Pictures: read with real text recognition, on a picture made for the test |
| Cannot be built | Automatic reading of LinkedIn, Naukri, Indeed and similar sites. They forbid it |

## 1. What the audit found

The full list is in section 2 of the plan. The main points: every pasted text was taken as an opening, titles were cut at a dot, posts with several roles became one, and a permanent job from a post stood under *Freelance leads*. On the example posts the old reader took all 39 posts that were no opening for one.

## 2. What was built

- **Hiring feed**: add a post by text, address, picture, PDF, Word, text or email file. See what it is and why, correct it, add it, put it away.
- **Reader**: rules decide the kind and read the details, each with its quote and how sure it is. One post can give several openings.
- **One list** in *Job research* for formal jobs and posts, with new filters, cards and a compact list.
- **Match and risk** apart from each other. No score when a post says too little. Four risk levels with reasons, and your own report.
- **Same opening**: copies joined, reposts and updates noted, "position closed" closes it. Every source stays, joins can be undone.
- **People**: contact from an opening, 11 statuses, relationship counted from your records, WhatsApp text that you open and send yourself.
- **Job alerts** from Gmail labels you choose. **Browser button.** **Mastodon, Bluesky, Hacker News and news feeds.**
- **Evening round** at 21:00, a last good scan for each source, growing pauses after failures.
- **Analytics**: how many posts came, from where, and how applications to them did.
- **Services page** says for each service what it is for you now.

### Your 18 points

`posts` and `sources` are files in `apps/api/test`; `hiring`, `sources`, `find-work` and `communicate` with *(browser)* are in `apps/web/e2e`.

| # | Point | Shown by |
| --- | --- | --- |
| 1 | Add a LinkedIn post by link or text | posts "a LinkedIn address alone is kept without opening the page, and takes the text later"; hiring (browser) "a pasted post is read, corrected, checked and added" |
| 2 | Announcements from permitted services | sources "posts are read one by one: clear ones are listed, unclear ones wait, the rest is filed"; real run, section 8 |
| 3 | Job alert emails | sources "an alert gives formal listings, a hiring email a post, everything else leaves only its number"; sources (browser) "job alerts". Fake Google |
| 4 | Right type | shared `posts.test.ts` "the owner's five example posts", "what is not an opening"; measured in section 8 |
| 5 | Details in fields | posts "every detail has its quote and the text stays as it was" |
| 6 | Author in the contacts | posts "the author becomes one contact with only what the post says, and is recognised again" |
| 7 | Match | posts "scores only what a post says and tells how much that is; too little gives no score" |
| 8 | Reasons | the same test; find-work (browser) "job page: what the post asks for against the records" |
| 9 | Duplicates | posts "the same opening again", five tests, among them join and undo without a loss |
| 10 | One list | posts "one list: each switch counts what the other leaves"; hiring (browser) "one list" |
| 11 | Open the original | hiring (browser) "the job page: risk with reasons and your report, original text" |
| 12 | Personal message | posts "people and messages"; communicate (browser) "apply by email: draft from the profile" |
| 13 | Prepare an application | communicate (browser) "resume studio … tailor for a job"; `apply.e2e` "draft, checklist, approval, sent once". Fake Gmail |
| 14 | Track it | `app.e2e` "tracks an application; applied requires the user to confirm they submitted it" |
| 15 | Warnings | posts "names what is worth checking, keeps it apart from the match, and never calls anybody a fraud" |
| 16 | Permissions | sources "its key adds posts and opens nothing else", "is off until reading is allowed"; posts "documents go to a contact whose opening looks suspicious only after an extra yes" |
| 17 | Schedule within the limits | sources "a server that is closed, busy or down is said as it is, and the pauses grow", "the evening round"; `v2.e2e` pacing |
| 18 | Everything else still works | All older test files pass, section 8 |

## 3. Changes in the structure

No second system. A new module `modules/posts` is the one door for all ways in. `modules/jobs/lifecycle.ts` holds joins, reposts and closing. The reader (`packages/shared/src/posts.ts`) is a pure function and works without AI. `apps/browser-button` is new and has no build step. One new menu entry. Older addresses still work.

## 4. Changes in the database

New collections `source_records` and `opportunity_merges`; new fields, listed in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Nothing is removed. Both collections are in backup, export and *Delete everything*.

**Rehearsed in Docker** with the real images of both versions, a database made for it and 122 records in it:

| Step | Result |
| --- | --- |
| Update from `feature/ui-redesign` | No collection has fewer records. Only `jobs` and `job_matches` changed. Still signed in. 32 of 32 pages open without a failed request |
| Start a second time | Nothing changes |
| Old version on the new data, without the backup | 31 of 31 pages open |
| Back with the backup | Every collection exactly as before, compared by checksum |
| Damaged backup | Refused, nothing touched |
| Forward again | 32 of 32 pages open |

The rehearsal found one fault: after going back, records of the new version stayed in the database. `restore.sh` now empties it first, after it has read the backup to its end. This was a small database, not your data.

## 5. Agents

20 before, 23 now. New: **Hiring Posts** (reads posts; a model is optional), **Risk Check** and **Opportunity Lifecycle** (rules only). None can send anything or approve its own action.

## 6. Finished connections

Mastodon, Bluesky, Hacker News, news feeds: no key needed, off until you switch them on. Browser button: needs a key that CareerOS makes for you. Files and pictures: nothing needed.

## 7. Connections that need you

| What | What you do |
| --- | --- |
| Gmail: job alerts, answers, sending | Make a Google client, sign in, make a label and a filter |
| Browser button | Load the folder `apps/browser-button` in the browser, paste the key |
| Claude or Ollama (optional) | Add a key or a local model in *Settings* |
| Indeed, Upwork, Dice, Adzuna, Jooble | As before: sign-in or a free key |

## 8. Tests

| Suite | Passed |
| --- | --- |
| `shared` 366, `ai` 68, `integrations` 50, `document-engine` 16, `mcp-servers` 8, `mcp-client` 4, `config` 1 | 513 |
| API with a real MongoDB; the workflows also with a real Redis | 304 |
| Web components | 33 |
| Browser, 12 files | 150 |
| **All** | **1,000 of 1,000, none skipped** |

Lint, types and all builds are clean. The new and changed pages were checked for accessibility (axe, WCAG 2.1 A and AA) at 1280 and 390 pixels: one finding, a link marked only by its colour, is fixed.

### How well it reads

**Example posts.** 200 posts written for this project with invented names. 120 were used to build the rules, 80 were kept apart and opened when the rules were done.

| 80 posts kept apart | Now | Old reader |
| --- | --- | --- |
| Kind right | 77 of 80 | 35 of 80 |
| Real openings kept | 41 of 41 | 41 of 41 |
| Taken for an opening although it is none | 0 of 39 | 39 of 39 |

Title 41 of 41, place 27 of 28, pay 24 of 26, skills 47 of 48. Company 22 of 23, and twice a company was named although the post has none. All fields: [result-final.md](../packages/shared/test-data/posts/result-final.md).

**Read this with care.** The same author wrote the posts and the rules, so these posts are easier than real ones. A few labels were corrected before the set was closed.

**Real posts** from Mastodon and Bluesky, judged by hand by the author of the rules:

| | First 50 | Second 50, other topics |
| --- | --- | --- |
| Real openings | 49 | 35 |
| Read as openings | 37 | 26 |
| Waiting for your check | 5 | 2 |
| Missed | 7 | 7, two of them not in English |
| Taken for an opening although it is none | 0 of 1 | 2 of 15 |

The first 50 were used afterwards to improve the rules, the second 50 were read after that. In the second 50, 24 of 26 titles and 12 of 13 companies were right. So expect that about one real opening in five is missed on such sites, and look into *Not openings* now and then.

### Tested for real on 2026-12-23

*Test now* passed for Mastodon, Bluesky and Hacker News. One full scan in the running app with an empty database: 242 posts, 155 new openings, 53 to check, 62 put away. One post can hold several openings.

## 9. What remains

- Not tested: your real Gmail, a real AI model, Edge and Brave.
- The reader knows English only.
- It names a wrong company now and then. The quote beside it shows where it comes from.
- Mastodon and Bluesky may close their public lists at any time. CareerOS then says so.
- Without line breaks, as some pages give selected text, titles are found less often: about 62 of 68 instead of 68 of 68 on the posts used for building.
- Joining happens at once only when the signs are clear. In doubt you are asked.
- Merged into `main` on 2026-12-23 with the owner's approval. Tested on the owner's PC on 2026-12-24: passed, see section 24 of [AI_RESEARCHER_REPORT.md](AI_RESEARCHER_REPORT.md).

## 10. Commands

From the folder of the project, on a computer with Node 22, pnpm 10 and Docker:

```bash
git fetch origin && git switch feature/social-hiring
pnpm install

# Run it for development
cp .env.example .env                  # set CAREEROS_MASTER_KEY: openssl rand -hex 32
docker run -d --name careeros-dev-mongo -p 127.0.0.1:27017:27017 mongo:7
docker run -d --name careeros-dev-redis -p 127.0.0.1:6379:6379 redis:7-alpine
pnpm build
pnpm --filter @careeros/api start     # http://127.0.0.1:4000
pnpm --filter @careeros/web start     # http://localhost:3000, in a second window

# Or everything in Docker; needs ~/.config/careeros/master.key, see docs/PRODUCTION_DEPLOYMENT.md
docker compose up -d --build

# Tests; need MongoDB, some need Redis
pnpm lint && pnpm typecheck
pnpm test
pnpm --filter @careeros/web test:e2e
cd packages/shared && node scripts/measure-posts.mjs --final
```

On your PC do not run these by hand: CareerOS already runs there with your data. The steps with backup and way back are in [PC_UPDATE_STEPS.md](PC_UPDATE_STEPS.md).
