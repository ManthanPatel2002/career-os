# Automation and scheduling (v2)

CareerOS runs job discovery on a schedule in your time zone. A new account takes the zone of the browser it was created in; change it under **Settings → Time zone**. Existing accounts keep `TZ_DEFAULT` (Asia/Kolkata unless you set another). Rules live in **Automation**; each is a cron expression with a time zone, and is run by a BullMQ worker (Redis) or, when Redis is not available, inline by an in-process scheduler.

## Default schedule

| Rule | Cron | What it does |
| --- | --- | --- |
| Full scan (`full_scan`) | `0 8 * * *` (08:00) | Calls every enabled source, normalizes and deduplicates, re-matches against your profile, notifies about strong matches. Updates each source's cursor. |
| Incremental scan (`incremental_scan`) | `0 9-20 * * *` (hourly 09:00–20:00) | Calls only sources that are **due** (see pacing), keeps only jobs that are new or changed since the cursor, and re-matches only those. Outside 08:00–21:00 it does nothing. |
| Saved researches, everything (`research_full`) | `0 8 * * *` (08:00) | Runs the saved researches you ticked with “Run every day”, at most three. Uses AI if it is set up. Nothing ticked: no source is asked and the run says so. |
| Saved researches, only new (`research_new`) | `0 15 * * *` (15:00) | The same researches, but only what came since the last time. |
| Daily report (`daily_report`) | `0 21 * * *` (21:00) | Saves a report with every scan of the day, per-source successes / failures / skips / retries / new jobs, top new matches, and the next full scan. Shown in **Reports**. |
| Evening round, part of the daily report (21:00) | same rule | Joins openings that are the same, ages posts (uncertain after 30 days, closed after 90), and counts what came in as posts. See [HIRING_POSTS.md](HIRING_POSTS.md#schedule). |
| Job alerts from Gmail | every 30 minutes, needs no rule | Only when switched on, only the chosen labels. After failures the pause doubles, up to 6 hours. |
| Goals, learning and certificates (`growth_reminders`) | `15 9 * * *` (09:15) | Due goals, reviews and steps, revision, quiet learning, certificates about to end. See [GROWTH.md](GROWTH.md). |
| Work week summary (`journal_weekly`) | `5 17 * * 5` (Fridays 17:05) | Counts the week's journal entries and those without a result. Silent if the journal is not used. See [WORK_JOURNAL.md](WORK_JOURNAL.md). |
| Monthly career report (`monthly_report`) | `25 8 1 * *` (the 1st, 08:25) | Saves the last complete month and compares it with the month before. One report per month, however often it runs. |
| Resume and portfolio check (`portfolio_review`) | `35 9 5 * *` (the 5th, 09:35) | Says when your newest resume is older than facts you confirmed since, or a shown project lacks something. Silent when nothing changed since the last notice this quarter. |
| Follow-up reminders, expiry check, weekly report | as in v1 | Follow-up reminders also cover the follow-up date on an interview or meeting, your own meeting actions, overdue invoices, client milestones due within two days, and proposals without an answer for a week. |

Rules from v1 are migrated on start-up: the v1 `daily_research` rule at its default time becomes `full_scan`; the two new rules are added if missing. This runs once per user (recorded as `scheduleVersion` in settings; version 3 adds `growth_reminders`, version 4 `journal_weekly`, version 5 the two monthly rules, version 6 the two for researches), so a rule you edit or delete later stays as you left it. Minimum interval for any rule is hourly.

Changing the time zone moves every rule that used the old one: a rule at 08:00 stays at 08:00, now in the new zone. A rule with a zone of its own is left alone.

## Scan settings (Automation page)

`GET/PUT /automation/scan` holds what the page shows. The page writes the two scan rules for you, so the rule list below it always shows the same times.

| Setting | Effect |
| --- | --- |
| Full scan time, repeat every 1–6 hours until an hour, days without scans | Rewrites the `full_scan` and `incremental_scan` rules |
| Pause scans | Stops both rules. Other reminders keep running |
| Search phrases and places in order | Your target roles and priority places, used by search and matching |
| Longest experience asked for, posted within, words to leave out | A new post is left out only for what it says. Posts without a date or years are kept. The run shows how many were left out. Saved listings are never removed |
| Daily email with new matches and what is due (`email_digest`) | Off by default. Needs Gmail. Goes to the address of the connected account only, once a day, and not at all when nothing is new and nothing is due |
| Desktop alert | Shown by the browser while CareerOS is open |

"Run scan" (`POST /automation/scan/run`) starts a full scan at once.

## Daily researches

- Tick “Run every day” at a saved research under **AI Job Researcher → History**. Change both times or switch them off there (`GET/PUT /automation/research`).
- The hourly scans use rules only, so they cost no AI request.
- A source that was asked a moment ago is not asked again. What it brought in the last 24 hours is compared, and the report says so.
- You get one notice for each run that found something new. A missed, failed or caught-up run is shown as what it is.
- When the free requests are used up, the AI part waits and goes on by itself after 05:30 India time (00:00 UTC). It is given up after three days. The openings are there from the start.

## Run history

Each run in **Automation → Run history** opens to show the planned time, start, finish, how it was started, number of tries, next run, execution ID and any error. The result is one line in plain words, such as "November 2026 · 2 interviews · 9 applications sent".

## Pacing, cursors, retries

- **Pacing.** Each source has a minimum interval between calls (`MIN_INTERVAL_MINUTES` in `packages/integrations/src/registry.ts`, e.g. Remotive 360 min as its terms ask, HN 720, most others 60–240). An incremental scan skips a source that is not due and records the reason (“rate limit: next call allowed after N min”). Full scans and manual runs are not paced, but still skip sources whose circuit is open.
- **Cursors** (`source_cursors` collection): per user and source, the signatures (hash of external id, title, company, description) of up to 3,000 recently seen listings, the newest posting date, and the times of the last full and incremental scans. Incremental scans drop listings already seen unchanged, and listings posted more than an hour before the newest seen one.
- **Retries.** One retry for transient failures (network errors, HTTP 429 and 5xx). Errors that will not change on retry (401/403, bot-protection pages) are not retried.
- **Circuit breaker.** After **3** consecutive failures a source is paused for **120 minutes** and you get a notification. Scans skip it with “circuit open until …”. Enabling the source again resets the breaker.

## Honest status

A scan's status is computed over the sources it actually called:

| Status | Meaning |
| --- | --- |
| `completed` | Every called source succeeded |
| `partial` | Some called sources failed |
| `failed` | Every called source failed. The automation run is marked failed and retried per its policy; it is never reported as a successful search |
| `skipped` | No source was due (pacing or open circuits); nothing was searched |

## Verified on 2026-12-21 (cloud build)

- Rule migration on the live database: `full_scan 0 8 * * *`, `incremental_scan 0 9-20 * * *`, `daily_report 0 21 * * *`, all Asia/Kolkata.
- Live incremental scan over 8 enabled sources: 328 fetched, 3 new; Dice MCP returned its own rate-limit error (counted as one failure). Running again at once: all 8 skipped by pacing, status `skipped`.
- E2E test (`apps/api/test/v2.e2e-spec.ts`, local MCP fixture server): incremental keeps only the new job; pacing skip; 3 failures open the breaker; re-enable resets it; the daily report lists failed and incremental scans.

## Verified again in M12 (2026-12-21)

- `apps/api/test/workflows.e2e-spec.ts` starts the scheduler against **real Redis + BullMQ** (an isolated Redis database). "Run now" on the daily report rule is queued (`queued: true`), the worker runs it, the run is recorded as `succeeded`, and a report is saved.
- Live incremental scan on the owner account over 9 sources: 286 fetched, 9 new, status `partial`. Remotive was skipped by pacing; The Muse and Bundesagentur returned 403 and were counted as failures, not hidden.
- The daily notification and the Reports banner now name failed sources by label (e.g. "The Muse"), not by key.
