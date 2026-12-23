# Hiring posts

Formal jobs and openings that people announce in posts stand in one list. This page says how posts come in, how to set each way up, what CareerOS does with them, and what it cannot do. Why it was built this way: [SOCIAL_DISCOVERY_PLAN.md](SOCIAL_DISCOVERY_PLAN.md). What was tested: [SOCIAL_DISCOVERY_REPORT.md](SOCIAL_DISCOVERY_REPORT.md).

## How a post comes in

| Way | Needs | How |
| --- | --- | --- |
| Paste the text | Nothing | **Hiring feed → Add a post** |
| Picture, PDF, Word, text or email file | Nothing. Pictures are read on this computer, English text only | The same window, *File* |
| Address only | Nothing | The address is kept and CareerOS asks for the text. It does not open LinkedIn, Naukri, Indeed and similar sites |
| Browser button | Chrome, Edge or Brave | Set-up below |
| Job alerts in Gmail | Your Google client and your sign-in | Set-up below |
| Mastodon, Bluesky, Hacker News, news feeds | Nothing, all public | **Automation → Sources**, off until you switch them on |

## What happens with it

1. **What is it?** Opening, project, referral, closed, no opening, or not clear. Clear openings go to your list. Not clear ones wait under *To check*. "I am looking for a job", advice and closed positions never become openings.
2. **Details.** Title, company, place, years, pay, skills, contact and more. Each has the words it comes from. What the post does not say stays empty. You can correct everything; the original text is never changed.
3. **The same opening again.** Copies are joined, a later post by the same person counts as a repost, doubt is left to you. Every source stays, and a join can be undone.
4. **Match and risk, apart from each other.** The match compares the post with your confirmed profile. It is not a chance of being hired. With too few facts there is no number. The risk level says what is worth checking, with a quote, and never calls anybody a fraud.
5. **People.** When a post says who wrote it, you can keep that person as a contact. Messages are drafts; you send them.

It works without AI. If you allow a model, it may only add details whose quote stands in the post, and it cannot put a post into the list. Email addresses and phone numbers are hidden before a post goes to an online model.

## Set up job alerts from Gmail

1. Create the Google client as described in [INTEGRATIONS.md](INTEGRATIONS.md#gmail), and add the permission `gmail.readonly` to the consent screen.
2. In Gmail make a label, for example `Job alerts`, and a filter that puts the alert emails there. Example search for the filter: `from:(jobalerts-noreply@linkedin.com OR alert@indeed.com OR naukri.com)`. Look at your own alerts for the right senders.
3. In CareerOS open **Accounts & capabilities → Gmail → Job alerts**, allow reading, choose the label and switch it on.

Google gives this permission for the whole mailbox; there is none for a single label. CareerOS asks Google only for the labels you chose. It looks every 30 minutes, never changes or deletes an email, and opens no link. Of an email that is not about jobs it keeps only the number, so that it is not read twice.

## Set up the browser button

1. **Accounts & capabilities → Browser button → Make a key.** Copy the key; it is shown once.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), switch on *Developer mode*, press *Load unpacked* and choose the folder `apps/browser-button`.
3. Paste the key into the page that opens and press *Save and test*.
4. Select the text of a post, right-click, *Send selected text to CareerOS*.

It puts no code into pages and cannot read cookies, passwords, messages or other tabs. Its key can only add posts. LinkedIn does not like extensions in general; copy and paste stays the safest way there.

## Schedule

| When | What |
| --- | --- |
| 08:00 | Full scan of all sources, posts included |
| Every hour until 20:00 | Short scan. Mastodon and Bluesky at most every 2 hours, Hacker News every 12 hours |
| Every 30 minutes | Job alerts, when switched on |
| 21:00 | Round: join what is the same, mark posts older than 30 days as uncertain, close those older than 90 days, report of the day. Saved openings are not closed |

You can change the scan times under **Automation**. When a source fails, the pause before the next try grows, and the page shows the error and the last good scan. Scans missed while the computer was off are caught up.

## API

All need a browser session. The column *Key* says which access token works too.

| Method | Path | Key | Notes |
| --- | --- | --- | --- |
| GET | `/posts?state=check\|listed\|filed\|dismissed&platform=&q=&page=` | `read` | The hiring feed, with counts |
| POST | `/posts` | `prepare` | `{text?, url?, platform?, authorName?, authorUrl?, postedAt?}`. Needs a text of 20 letters or more, or an address |
| POST | `/posts/file` | | Picture, PDF, Word, text or `.eml`, up to 10 MB |
| GET, PATCH | `/posts/:id` | `read` for GET | One post; your corrections |
| POST | `/posts/:id/accept`, `/dismiss`, `/reread` | | Add its openings, put it away, read it again |
| POST | `/recruiters/from-job/:id` | | Keep the person behind an opening as a contact |
| GET | `/jobs/:id/sources` | `read` | Every place where an opening was seen |
| POST | `/jobs/:id/merge`, `/split`, `/report` | | Join two openings, take them apart, write down what you found out |
| GET, PUT | `/email/gmail/alerts` | `read` for GET | `{enabled, labels}` |
| POST | `/email/gmail/alerts/run` | | Read alerts now |
| GET, POST | `/capture/check`, `/capture` | `capture` only | For the browser button |
| GET, POST, DELETE | `/capture/keys`, `/capture/keys/:id` | | Its keys |

`POST /jobs/hiring-post/parse` still answers as before.

## Data

- `source_records`: one place where an opening was seen, with the original text, the reading, your corrections and its state.
- `opportunity_merges`: what a join changed, so that it can be undone exactly.
- `jobs` has new fields. `origin` says listing or post, `kind` says what work it is; the older kind stays in `wasKind`.

Both collections are part of backup, export and *Delete everything*. The text of posts that you dismissed or that were no openings is deleted after 30 days; change it in **Settings → Export & retention**.

No new environment variable is needed. Gmail uses `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` as before.

## Limits

- Your LinkedIn, Naukri or Indeed feed cannot be read automatically. These sites give no such access and forbid tools that copy it. You choose the posts.
- The reader knows English only. A post in another language is usually put away as *not an opening* or waits.
- It makes mistakes, most often with the company, and it misses some openings. Look into *Not openings* now and then. The measured numbers are in the report.
- Posts older than 90 days are closed because of their age, not because CareerOS knows that the position is filled.
- "Unusual pay" is only said with at least ten comparable openings in your own list.
