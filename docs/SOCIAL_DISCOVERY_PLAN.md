# Plan: hiring posts from social feeds, in one place with formal jobs

Status: **approved by the owner on 2026-12-23**, with the defaults of section 9. Progress is tracked in `IMPLEMENTATION_STATUS.md`. Based on `feature/ui-redesign` (`b91e2a9`).

The request calls the product "CareerWays". No repository or text with that name exists, so this plan takes it to mean this app, CareerOS.

## 1. In short

CareerOS already finds formal jobs, scores them, keeps contacts, drafts messages and tracks applications. Hiring posts by people are the weak part: you can paste one, but the app reads it poorly and files it under "Freelance leads", even when it is a permanent job.

After this plan:

- You add a hiring post in seconds: paste it, send it from the browser with one click, drop a screenshot, or let CareerOS read the job alerts in a Gmail label you choose.
- CareerOS says what the post is, reads the details with a quote for each one, scores it against your profile, and warns about risky wording.
- The person who posted becomes a contact. A message is drafted for you. You send it.
- Formal jobs and hiring posts stand in one list, with the same filters, and duplicates are joined.

**One thing cannot be built:** reading your LinkedIn, Naukri or Indeed feed automatically. These sites give no such access and forbid tools that copy it (section 3). You choose the posts; CareerOS does the rest.

## 2. What the audit found

### Already there, will be reused

| Area | Today |
| --- | --- |
| Formal jobs | 24 built-in sources, among them Remotive, Remote OK, Himalayas, Greenhouse, Lever, Ashby, Workable, Adzuna, Jooble, RSS and Hacker News threads, plus Dice by its official connector. Per-source pacing, retries and a pause after repeated errors |
| Matching | Eight factors with your own weights, reasons, missing skills, concerns. Works without AI |
| Contacts | Nine categories, history, follow-ups, duplicates joined with undo |
| Messages | 17 message types, checks against your confirmed profile, your own templates, sending only after approval |
| Applications | Tailored resume, letter, email, portal steps, board, frozen copies of what was sent |
| Automation | Full scan at 08:00, shorter scans during the day, runs missed while the computer was off are caught up |
| Safety | Encrypted keys, approvals, change log, protection against internal addresses, imported text treated as data only, backup and restore |
| Agents | 20 agents with a run log, tool permissions and prompt versions |

### Missing or wrong for hiring posts

| # | Finding | Effect |
| --- | --- | --- |
| 1 | Every pasted post is taken as a hiring post | "I am looking for a new job", "Hiring is broken, here are 5 lessons" and "position closed" would all be saved as openings |
| 2 | Titles are cut at a dot | "Node.js developer" becomes "Node" |
| 3 | "MERN" is not read as MongoDB, Express, React and Node.js; "three months", "freshers", "DM me" are not read | Weak match, no contact way |
| 4 | A post with three roles becomes one opening | Two roles are lost |
| 5 | With AI on, the saved text is the AI's summary | The original post is lost |
| 6 | Where a post came from and what kind of work it is are one field | A permanent job from a post lands under freelance |
| 7 | A post that says almost nothing still gets a middle score | The number looks more certain than it is |
| 8 | The author is only a name on the job | No contact is made, no history per person |
| 9 | Duplicates need company, title and place | Posts often name no company, so reposts are not joined |
| 10 | Risk checks give warnings, but no level | No clear "check this first" |
| 11 | Gmail reads only answers in conversations started here | Job alerts are not used |
| 12 | No way to send a post from the browser, and pictures are not read | Everything is copied by hand |

Findings 1 to 4 come from running today's reader, without AI, on nine example posts, including your five.

## 3. What the platforms allow

| Platform | Reading posts automatically | What will be built |
| --- | --- | --- |
| LinkedIn | No. Its API gives a member's posts only to [the member who wrote them](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/social-access-control?view=li-lms-2024-05). LinkedIn [forbids tools and extensions that scrape or automate](https://www.linkedin.com/help/linkedin/answer/a1341387) and can restrict accounts | Paste, browser button, screenshot, LinkedIn's own alert emails |
| Naukri, Foundit, Cutshort, Instahyre, Wellfound | No public API for job seekers | The same, plus ready-made search links |
| Indeed | Its official connector searches jobs after your sign-in. No posts | Connector (exists), alert emails, paste |
| Gmail | Yes, after your sign-in | Reads only the labels you choose. Google's permission itself covers the whole mailbox. While your Google app is in test mode, [the sign-in ends after 7 days](https://support.google.com/cloud/answer/15549945) |
| Mastodon | Usually yes: [public hashtag lists](https://docs.joinmastodon.org/methods/timelines/), unless the server closes them | Source with hashtags of your choice |
| Bluesky | Official search exists. It probably needs a free app password. To be tested live first | Source, only if the live test works |
| Hacker News | Yes, official | Exists, will use the new reader |
| Company news and communities with RSS | Yes | Exists, will use the new reader |
| Reddit | Needs Reddit's approval for each app, and reports say new access is ending | Not built. Paste works |
| WhatsApp and Telegram groups | No permitted way to read groups as a member | Paste and screenshot |

The browser button is made to keep the risk low. On LinkedIn, Naukri and Indeed it gets only the text you selected and the page address, both handed over by the browser's own right-click menu. No code runs inside their page. LinkedIn may still dislike any extension, so copy and paste stays the safest way there, and the app will say so.

## 4. How it will work

```text
paste · link · screenshot · file   browser button   Gmail labels   Mastodon · RSS · HN   job boards (exists)
        └───────────────┬───────────────┴──────────────┴──────────────┘                      │
                 original text kept, unchanged (source record)  ◄────────────────────────────┘
                        │
            1. What is it?      hiring · project · referral · closed · not an opening · unclear
            2. Read details     each value with its quote, or empty
            3. Same as another? sure: joined · maybe: you decide, with undo
            4. Risk level       low · needs verification · suspicious · high, with reasons
            5. Match            your profile, plus how much the post really says
                        │
            opportunity ── contact ── message (you approve and send) ── application ── follow-up
```

**Rules decide, AI helps.** Steps 1 and 2 work without any AI. When you connect a model, it improves unclear cases. A value from the model counts only if its quote stands in the post. Email addresses and phone numbers are found by rules and hidden before text goes to an online model. Joining, risk level, permissions and sending are never left to AI.

### Main decisions

| Topic | Decision |
| --- | --- |
| Opportunity record | The existing `jobs` collection stays the one place for all openings. No second system |
| Origin | New field `origin`: *listing* or *post*, separate from the kind of work. Existing posts are moved over by a safe upgrade |
| Original text | New collection `source_records`: one record per place where an opening was seen, with text, address, author, dates and how it came in. It is never changed. One post can lead to several openings, one opening can have several records |
| Uncertain posts | Nothing unclear enters your list by itself. It waits under "To check" |
| Little information | "78 %, from 4 of 8 facts". Below three facts: "too little to score", listed after scored ones. Scores of formal jobs do not change |
| Risk | Separate from the match. A post is never called "safe" and nobody is called a fraud. Each level shows its reasons as quotes. Before a document goes to a *suspicious* or *high risk* contact, you get an extra question |
| Unusual pay | Named only when at least 10 comparable openings of yours state their pay |
| Contacts | The author becomes a contact when you accept the post. The same person is recognised by profile address or email. Only details written in the post are stored |

### Database

MongoDB stays; it has no foreign keys, so links are checked in code, as today. Your list of 20 entities maps like this:

| You asked for | Here |
| --- | --- |
| SourceProvider, SourceAccount, SourceSyncRun | Provider list in code, `connected_accounts`, `job_sources`, `job_searches` |
| RawPost, RawJobListing, SocialPost, OpportunitySource | **new** `source_records` |
| Opportunity, OpportunitySkill, UserSavedOpportunity | `jobs`, with new fields `origin`, `facts`, `trust` |
| OpportunityVerification | `jobs.trust`: level, reasons, your own check |
| OpportunityMatch | `job_matches`, plus how many facts were known |
| Recruiter, RecruiterCompany, RecruiterOpportunity, ContactInteraction | `recruiters` and `companies`, with more statuses |
| OutreachMessage, Application, Notification, DiscoverySchedule | exist |
| | **new** `opportunity_merges`, so that a join can be undone |

Upgrades only add. They can run twice without harm. The way back is the old version plus the backup, and it is rehearsed before your PC is touched. Text of posts that you dismissed is deleted after 30 days; you can change that.

### Agents

Your 14 agents, without doubles:

| You asked for | Here |
| --- | --- |
| Social Hiring Intelligence, Post Extraction, Opportunity Classification | **new** agent *Hiring posts*, with two separate logged steps, each with its own input, output and tests |
| Scam and Risk Detection | **new** agent *Risk check* |
| Duplicate Detection, Opportunity Lifecycle | **new** agent *Opportunity lifecycle*: joins, reposts, updates, closed and expired |
| Recruiter Intelligence | *Contacts*, extended |
| Orchestrator, Structured Job Discovery, Profile Matching, Company Research, Outreach, Application, Career Analytics | exist |

### Screens

One new menu entry, *Hiring feed*. The rest goes where you already look:

| You asked for | Here |
| --- | --- |
| Opportunity Dashboard, All Opportunities, Formal Jobs | *Job research*, with a switch All / Formal jobs / Hiring posts, cards or compact list |
| Social Hiring Feed, Manual Post Import | **new** *Hiring feed*: posts, "To check", *Add a post* |
| Saved Opportunities | *Job research*, filter Saved |
| Recruiter CRM | *Contacts* |
| Outreach Center | *Email & messages* |
| Application Tracker | *Pipeline* |
| Source Integrations | *Accounts & capabilities* |
| Discovery Automation | *Automation* |
| Opportunity Analytics | *Job search analytics* |

New filters: origin, platform, contact given, application link given, risk level, pay range, recruiter, skill. The others exist.

### New parts of the API (`/api/v1`)

| Route | Purpose |
| --- | --- |
| `POST /posts`, `POST /posts/file` | Add a post: text, link, picture, PDF, Word, email file |
| `GET /posts`, `GET /posts/:id`, `PATCH /posts/:id` | The feed, one post with quotes, your corrections |
| `POST /posts/:id/accept` · `/dismiss` · `/reread` | Your decision |
| `GET /jobs?origin=…` | One list for everything (extended) |
| `GET /jobs/:id/sources`, `POST /jobs/:id/merge` · `/split` · `/report` | Sources, join, undo, mark as suspicious |
| `GET` and `PUT /email/gmail/alerts`, `POST /email/gmail/alerts/run` | Labels to read, read now |
| `POST /capture` | For the browser button, with its own key that can only add posts |

All with typed requests and answers in the existing API documentation.

## 5. Steps

Each step ends with working screens, tests and a commit.

| Step | Content | Size |
| --- | --- | --- |
| **S0** Base | `origin` and `source_records`, upgrade and way back. A set of 200 labelled example posts, and a script that measures the reader. Today's result is recorded as the starting point | M |
| **S1** Reading posts | What is it, all details with quotes, several roles in one post, closed posts, contact way, short forms such as MERN. Better with AI, complete without it | L |
| **S2** Adding posts | *Hiring feed* page, *Add a post* (text, link, screenshot, PDF, Word, email file), "To check", corrections | L |
| **S3** Judging | Match with number of facts, risk levels, duplicates, reposts, updates, closing, undo | L |
| **S4** People and messages | Author becomes a contact, more statuses, relationship from recorded talks, WhatsApp text and freelance proposal from a post, path to the application | M |
| **S5** One list | *Job research* for both kinds, new filters, compact view, phone, keyboard | M |
| **S6** Job alerts by email | Choose Gmail labels, read alerts of LinkedIn, Naukri, Indeed and others, and hiring emails. The same with an email file, without Gmail | M |
| **S7** Browser button | For Chrome, Edge and Brave, loaded from the project folder. Right-click: *Send to CareerOS* | M |
| **S8** Public sources and schedule | Mastodon, Bluesky if its test works, new reader for Hacker News and RSS. Status per service: connected only after a real test. Evening round at 21:00: duplicates, expired posts, summary | M |
| **S9** Finish | Agents, analytics for posts, full test, update rehearsal in Docker, documentation, report with your ten points | L |

## 6. Tests

- All existing tests stay green (869 in the last full run). New tests for each step: rules, API, browser, and the failures you listed (ended sign-in, limits, no access, source down).
- **Accuracy is measured, not claimed.** Of the 200 example posts, 120 are for building and 80 stay untouched for the final measurement. For each field the report shows how many were right, wrong or missed, with the number of cases.
- The posts are written for this purpose, in the style of the platforms, about half of them *not* real openings. No post of a real person goes into the public repository. Self-written posts are easier than real ones, so the report says that. You can add your own real posts on your PC; they stay there and give the honest number.
- Gmail, Mastodon and Bluesky are tested with fakes first. A live test counts only when it was really done.

## 7. Safety

- Text of posts, emails and pictures is data. An instruction in it is shown as a warning and never followed.
- The browser button cannot read cookies, passwords, messages or other tabs, and does nothing without your click.
- Pictures are read on your computer, not by an online service.
- From Gmail, only job emails in the chosen labels are stored. For all others, only the message number is kept, so they are not read twice.
- No message, application or connection request leaves without your approval.

## 8. Your 18 acceptance points

| Points | Step |
| --- | --- |
| 1 Add a LinkedIn post by link or text · 4 Right type · 5 Details in fields | S1, S2 |
| 2 Announcements from permitted services · 3 Job alert emails · 17 Schedule within the limits | S6, S8 |
| 6 Author in the contacts · 12 Personal message | S4 |
| 7 Match · 8 Reasons · 9 Duplicates · 15 Warnings | S3 |
| 10 One list · 11 Open the original | S5 |
| 13 Prepare an application · 14 Track it | S4, on what exists |
| 16 Permissions · 18 Everything else still works | every step, S9 |

A LinkedIn link alone is not enough: CareerOS may not open LinkedIn pages. It keeps the link and asks you for the text.

## 9. Decisions for you

If you only say "approve", the default counts.

| # | Question | Default |
| --- | --- | --- |
| 1 | Is "CareerWays" a new name for the app? | The name stays CareerOS |
| 2 | Build the browser button, although LinkedIn could object to any extension? | Yes, in the careful form of section 3 |
| 3 | Read job alerts from Gmail? | Built, but off until you choose labels |
| 4 | Work on top of the redesign, which is not in `main` yet? | Yes, `main` stays unchanged |

## 10. What your approval covers

- The new session works through S0 to S9 without asking between the steps.
- It may push **only** the branch `feature/social-hiring` to GitHub after each step. Without that, work is lost when the cloud machine is closed.
- It may ask you to allow a few more web addresses for its cloud machine, for example `mastodon.social`, to test a source for real.
- Not covered: merging into `main`, any change on your PC or its data, sending anything to anyone. For these you are asked separately.

You need for the full result, later and never in the chat: a Google client for Gmail, and optionally a Claude key or a local Ollama model.
