# Integrations

Each integration's status in the UI (**Integrations** page) is based on a real check. A source shows *Connected* only after its health check reached the provider; otherwise it shows *Enabled, not verified*, *Needs credentials*, *Error* or *Manual only*. Credentials are entered in the UI and stored encrypted; they are never returned to the browser (only masked).

## Current verification status (this build)

| Integration | Status | What is needed |
| --- | --- | --- |
| Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy | **Live-verified** on 2026-12-21: health checks passed and a real run fetched 152 listings (126 new, 26 duplicates). Also unit-tested with labelled fixtures | Nothing. Enable in Integrations → Test. |
| Greenhouse / Lever / Ashby boards, RSS | Implemented, fixture-tested; live not verified | Company board tokens / feed URLs |
| Mastodon (`mastodon.social`), Bluesky, Hacker News | **Live-verified** on 2026-12-23: "Test now" passed and a real run fetched 242 posts: 155 new openings, 53 to check, 62 put away (one post can hold several openings) | Nothing. Off until you switch them on |
| Gmail job alerts | Tested with a fake Google only | Your Google client, your sign-in, a label |
| Browser button | The real extension in Chromium, in a test; the menu click is raised by the test. Edge and Brave not tried | Install it, see [HIRING_POSTS.md](HIRING_POSTS.md) |
| Brave web search (AI Job Researcher only) | Tested with a fake only | Your own key; Brave asks for a payment card |
| Jooble | **Live-verified** on 2026-12-28 with a key for India: test passed, a research for Ahmedabad and Gandhinagar brought 25 openings | Free API key (below) |
| Adzuna | Implemented; live not verified | Free API key (below) |
| Freelancer.com | Implemented on 2026-12-28 after the real answers of its API; not tested with a real token yet | Access token of your account |
| **v2 (M4)** Working Nomads, We Work Remotely | **Live-verified** on 2026-12-21: health checks passed; a real run fetched 173 listings (170 new, 3 duplicates) | Nothing |
| **v2 (M4)** Greenhouse (gitlab), Lever (palantir), Ashby (linear), SmartRecruiters (Visa) | **Live health checks passed** on 2026-12-21 with those public boards; the test slugs were then removed | Follow companies in Job Sources → Company boards found, or type slugs |
| **v2 (M4)** Workable, Recruitee, Personio boards | Implemented, fixture-tested (Personio XML parser included); live not verified | Company slugs. Board suggestions are detected from apply URLs of jobs you already have |
| **v2 (M4)** The Muse | **Blocked**: the API returned a Cloudflare bot-challenge page from this cloud network. CareerOS reports this and does not try to get around it | Try from your own network; optional API key |
| **v2 (M4)** Bundesagentur für Arbeit (Germany) | **Refused** (HTTP 403, empty body) from this cloud network, even with plain curl | Try from your own network |
| **v2 (M4)** Findwork, Reed (UK), USAJobs (US), Adzuna worldwide (`countries` option) | Implemented, fixture-tested; live not verified | Free API keys; USAJobs also needs the email you registered with (sent as its required User-Agent) |
| **v2 (M3)** Dice official MCP (`mcp.dice.com`) | **Live-verified**: connected, 3 read tools, real search used as a custom source (30 jobs). On 2026-12-21 one call got Dice's own "rate limit exceeded for client anonymous" error; the circuit breaker counts such failures | Nothing (no sign-in) |
| Gmail (sending; reading answers optional) | Implemented with OAuth, token encryption, refresh, revoke. Preview, approval-token checks and the not-connected refusal are tested; a real send has not been verified (no OAuth client in the build environment) | Google OAuth client (below) |
| GitHub | Implemented (public repos; optional token for private repos/higher limits) | Optional personal access token |
| OpenRouter | **Live-verified** on 2026-12-28 with a free key: key test, model tests, reading of real adverts, the text of a report, hints for pairs. Private texts: the only free model that keeps nothing was overloaded in every try, so templates wrote them | A free key |
| LinkedIn, Naukri, Indeed, Wellfound, Glassdoor, Foundit, Cutshort, Instahyre, Hirist, Internshala, Upwork, Fiverr | **Manual only**, by design: no permitted personal-use API | Use deep links, Import job, Hiring posts |

## Worldwide sources (v2)

Every source is data in the registry (`packages/integrations/src/registry.ts`): you can add RSS/JSON feeds, career pages (schema.org JobPosting) and read-only MCP tools as **Your sources** without code. Each source has a minimum interval between calls (`MIN_INTERVAL_MINUTES`, default 60). After 3 consecutive failures, a circuit breaker pauses the source for 120 minutes and sends a notification; re-enabling the source resets it. See [AUTOMATION.md](AUTOMATION.md).

| Source | Key | Access | Coverage |
| --- | --- | --- | --- |
| Working Nomads | `workingnomads` | Public JSON, no key | Remote, worldwide |
| We Work Remotely | `weworkremotely` | Public RSS (programming, devops, full-stack) | Remote, worldwide |
| The Muse | `themuse` | Public API, optional key | US/worldwide |
| Bundesagentur für Arbeit | `bundesagentur` | Public API (documented public client key) | Germany |
| Findwork | `findwork` | Free API token | Remote/worldwide tech |
| Reed | `reed` | Free API key (Basic auth) | UK |
| USAJobs | `usajobs` | Free API key + registered email | US federal |
| Adzuna | `adzuna` | Free app id/key; `countries` option (in, gb, us, de, …) | 19 countries |
| Workable / SmartRecruiters / Recruitee / Personio | `workable` … | Public company boards | Companies you follow |

## Public posts

| Source | Key | Access | Limits CareerOS keeps |
| --- | --- | --- | --- |
| Mastodon | `mastodon` | Official public hashtag list of a server you choose, no key. Some servers show it to members only; then CareerOS says so | Every 2 hours, one request per hashtag. Leaves out boosts, answers and authors who asked not to be indexed |
| Bluesky | `bluesky` | Official search, no key today | Every 2 hours, one request per hashtag. Leaves out answers and authors who want to be seen by signed-in people only |
| Hacker News | `hackernews` | Official search of the monthly hiring threads, no key | Every 12 hours |
| RSS | `rss` | Feeds you add | One request per feed and scan |

## LinkedIn

There is no LinkedIn API (or MCP connector) that allows personal job search or reading posts, and LinkedIn's terms prohibit scraping, so CareerOS does not log in to LinkedIn or fetch its pages. Instead:

1. **Integrations → Manual platforms → LinkedIn Jobs / LinkedIn hiring posts** gives saved searches for your titles × Ahmedabad, Gandhinagar, Gujarat, India and Remote (past week).
2. Copy a post and add it under **Hiring feed → Add a post**, or send it with the browser button. Copy a formal job into **Import job**.
3. Track the poster in the **Recruiter CRM**; CareerOS drafts a connection note or message within LinkedIn's length limits, and you send it yourself, then click *Mark sent*.

## Gmail

1. In Google Cloud Console create a project → *APIs & Services* → enable **Gmail API**.
2. [*Google Auth platform*](https://console.cloud.google.com/auth/overview) → *Get started*. Choose the user type **Personal** if Google offers it: it is for the one Google account that made the app, needs no verification, and cannot be changed later ([Google's help](https://support.google.com/cloud/answer/15549945)). Otherwise choose External and add your account as a test user; Google then ends the connection after 7 days, and you connect again. Scopes: `gmail.send`, `openid`, `email`.
3. *Clients* → *Create client* → Web application. Authorized redirect URI: `http://localhost:3000/api/v1/email/gmail/callback` (or your domain).
4. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` in `.env`, restart the API.
5. **Accounts & capabilities → Gmail → Connect** (or step 2 of the setup). This asks for sending only: CareerOS cannot read your inbox. Disconnect revokes the token at Google.

Every email: compose → **Preview** (exact recipients, subject, body, attachments) → **Approve & send**. A request waits up to 24 hours for your decision. The approval works once, for 15 minutes, and only for exactly the previewed content.

**Planned emails.** You approve the text, the address and the time together. Any change ends the approval. CareerOS sends within the minute if it is running; if it was off for more than ten minutes, nothing is sent late and a new request waits for you. Planned emails can be cancelled in the Outreach inbox under *Sent*.

**Reading answers (optional, off by default).** *Allow in Google* asks for one more permission, `gmail.readonly`; add it to the consent screen first. Google gives this permission for the whole mailbox. CareerOS uses it only to search for emails from your saved contacts and in conversations it started, keeps those emails in your own database, and never changes or deletes anything. Switch it off at any time; to take the permission back, disconnect Gmail.

**Job alerts (optional, off by default).** With the same permission CareerOS can read job alerts, only from the Gmail labels you choose, every 30 minutes. Steps and limits: [HIRING_POSTS.md](HIRING_POSTS.md#set-up-job-alerts-from-gmail). Allowing alerts does not switch on reading answers.

## GitHub

Set your username in **Portfolio & GitHub** and click *Sync*. Without a token the public API allows 60 requests/hour; a fine-grained token with read-only *Metadata* and *Contents* raises it and allows private repositories (opt-in). Repositories are imported as *extracted* projects until you include and verify them.

## OpenRouter (all AI)

1. Make a free key on [openrouter.ai/keys](https://openrouter.ai/keys). No payment is needed for free models.
2. **AI models → Add key**. The key is stored encrypted. Only its last four characters are shown. `OPENROUTER_API_KEY` in the settings file works too.
3. **Test connection and models**. Only a passed test is called "Connected".

- **Limits** (read on 2026-12-23): 50 free requests a day, 1,000 after buying 10 dollars of credits once, 20 a minute. The day starts at 00:00 UTC, which is 05:30 in India.
- **Free models only** is on. To allow paid models you must set a monthly limit.
- **Private texts** need your yes on the same page, and a free model that keeps nothing. There are few. When there is none, templates write the text.
- Ollama, Anthropic and other services are no longer used. Old entries stay stored, switched off, until you delete them.
- Search in your own records works by words, without a model.

## Job sources

**Keys in one file.** Every key can be entered in the app under *Job sources*, where it is stored encrypted, or stand in `.env` beside `docker-compose.yml`: `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`, `JOOBLE_API_KEY`, `BRAVE_SEARCH_API_KEY`, `FINDWORK_API_KEY`, `REED_API_KEY`, `USAJOBS_API_KEY` and `USAJOBS_EMAIL`, `THEMUSE_API_KEY`. Run `docker compose up -d` after a change. What is entered in the app comes first. A key alone switches nothing on: switch the source on and press *Test*.

### Remotive (`remotive`)

| | |
|---|---|
| Access | public_api |
| Website | https://remotive.com |
| Authentication | None |
| Credentials | none |
| Rate limit | Remotive asks clients to call the API at most a few times per day (max ~4 requests/day recommended). |
| Free tier | Free. Listings are delayed 24h vs. the website. |
| Coverage | International remote (tier 6), some India-eligible remote (tier 5). |
| Terms | Must link back to Remotive and credit it as the source. No redistribution to other job boards. |

### Arbeitnow (`arbeitnow`)

| | |
|---|---|
| Access | public_api |
| Website | https://www.arbeitnow.com |
| Authentication | None |
| Credentials | none |
| Rate limit | Not published; CareerOS fetches at most 3 pages per run. |
| Free tier | Free. |
| Coverage | International remote (tier 6) and EU onsite (ignored unless remote). |
| Terms | Attribution to Arbeitnow requested. |

### Remote OK (`remoteok`)

| | |
|---|---|
| Access | public_api |
| Website | https://remoteok.com |
| Authentication | None (a descriptive User-Agent is sent). |
| Credentials | none |
| Rate limit | Not published; CareerOS calls it once per run. |
| Free tier | Free. |
| Coverage | International remote (tier 6). |
| Terms | Remote OK terms require linking back to the original job URL and mentioning Remote OK as the source. |

### Himalayas (`himalayas`)

| | |
|---|---|
| Access | public_api |
| Website | https://himalayas.app |
| Authentication | None |
| Credentials | none |
| Rate limit | Max 20 results per request; CareerOS requests a few pages per run. |
| Free tier | Free. |
| Coverage | Remote India (tier 5) and international remote (tier 6). |
| Terms | Must link back to Himalayas job pages; no re-hosting of listings on other job boards. |

### Jobicy (`jobicy`)

| | |
|---|---|
| Access | public_api |
| Website | https://jobicy.com |
| Authentication | None |
| Credentials | none |
| Rate limit | Jobicy asks for no more than ~1 request per hour. |
| Free tier | Free. |
| Coverage | Remote India (tier 5), APAC and worldwide remote (tier 6). |
| Terms | Attribution and link to the original listing required. |
| Options | Region filter — e.g. india, apac, anywhere (default: india) |

### Hacker News hiring threads (`hackernews`)

| | |
|---|---|
| Access | public_api |
| Website | https://hn.algolia.com/api |
| Authentication | None |
| Credentials | none |
| Rate limit | 10,000 requests/hour per IP (Algolia HN API). |
| Free tier | Free. |
| Coverage | Remote/international, founders, freelance (tiers 5-6). |
| Terms | Public posts; CareerOS keeps a link to the original comment. |

### RSS job feeds (`rss`)

| | |
|---|---|
| Access | feed |
| Website | https://weworkremotely.com/remote-job-rss-feed |
| Authentication | None |
| Credentials | none |
| Rate limit | One request per feed per run. |
| Free tier | Free. |
| Coverage | Depends on feeds you add. |
| Terms | Respect each feed’s terms; CareerOS stores the link and summary only. |
| Options | Feed URLs — One per line. Default: We Work Remotely full-stack + back-end feeds. |

### Greenhouse job boards (`greenhouse`)

| | |
|---|---|
| Access | company_board |
| Website | https://developers.greenhouse.io/job-board.html |
| Authentication | None for GET endpoints |
| Credentials | none |
| Rate limit | Not strictly limited for GET; CareerOS fetches each board once per run. |
| Free tier | Free. |
| Coverage | Whatever companies you add (any tier). |
| Terms | Public job board data; link to the company job page. |
| Options | Board tokens — Comma-separated, e.g. "gitlab, postman" (the part after boards.greenhouse.io/) |

### Lever postings (`lever`)

| | |
|---|---|
| Access | company_board |
| Website | https://github.com/lever/postings-api |
| Authentication | None |
| Credentials | none |
| Rate limit | Not strictly limited; once per company per run. |
| Free tier | Free. |
| Coverage | Companies you add. |
| Terms | Public postings; link to hosted job page. |
| Options | Company slugs — Comma-separated (the part after jobs.lever.co/) |

### Ashby job boards (`ashby`)

| | |
|---|---|
| Access | company_board |
| Website | https://developers.ashbyhq.com/docs/public-job-posting-api |
| Authentication | None |
| Credentials | none |
| Rate limit | Once per company per run. |
| Free tier | Free. |
| Coverage | Companies you add. |
| Terms | Public postings; link to the job page. |
| Options | Board names — Comma-separated (the part after jobs.ashbyhq.com/) |

### Adzuna (India) (`adzuna`)

| | |
|---|---|
| Access | api_key |
| Website | https://developer.adzuna.com |
| Authentication | app_id + app_key query parameters |
| Credentials | App ID, App key |
| Rate limit | Free developer tier: limited calls per day/month (see your Adzuna dashboard). |
| Free tier | Free registration at developer.adzuna.com. |
| Coverage | Ahmedabad, Gandhinagar, Gujarat and all-India (tiers 1-4). |
| Terms | Adzuna terms require attribution ("Jobs by Adzuna") and linking to Adzuna redirect URLs. |

### Jooble (`jooble`)

| | |
|---|---|
| Access | api_key |
| Website | https://in.jooble.org/api/about (India), https://jooble.org/api/about (United States), and so on: [one key for each country](https://help.jooble.org/en/support/solutions/articles/60000922689-how-to-connect-to-the-jooble-rest-api) |
| Authentication | API key in the URL path, at the address of its country (POST https://in.jooble.org/api/{key} for India) |
| Credentials | API key |
| Rate limit | [100 requests a day for each key](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation). CareerOS makes at most 4 in a scan, 12 in a research. |
| Free tier | Free key by email, after the form on the Jooble site of your country. |
| Option | `country`: the country of your key. Default: your home country |
| Coverage | Cities of your home country and remote (tiers 1-5). |
| Terms | Attribution to Jooble; use Jooble links. |

### Web search (Brave) (`brave_search`)

| | |
| --- | --- |
| Sign-in | Your own Brave Search API key, entered in *Job sources* or as `BRAVE_SEARCH_API_KEY` |
| Used by | A research in the AI Job Researcher. Never by planned scans, so they cannot use up your searches |
| Limits | At most 6 searches and 25 opened pages in one research |
| Storage | Results are not stored. CareerOS opens the original page, if its `robots.txt` allows it, and stores only the job details that the employer put there for machines (schema.org JobPosting) |
| Links only | LinkedIn, Naukri, Indeed and similar pages are never opened. Their addresses are shown for an hour and not written to the database |
| Cost | Above the free part Brave charges money. Set a limit at Brave |

**Google Programmable Search is removed.** Google ends this service on 1 January 2027. A key you stored for it stays in the database, encrypted and unused.

### LinkedIn Jobs (`linkedin`)

| | |
|---|---|
| Access | manual |
| Website | https://www.linkedin.com/jobs |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | LinkedIn prohibits scraping and offers job APIs only to approved partners. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### LinkedIn hiring posts (`linkedin_posts`)

| | |
|---|---|
| Access | manual |
| Website | https://www.linkedin.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No API for searching posts. Use the post search, then paste the post into "Import hiring post". |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Indeed (`indeed`)

| | |
|---|---|
| Access | manual |
| Website | https://in.indeed.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | Indeed retired its public Job Search API; scraping is prohibited. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Naukri (`naukri`)

| | |
|---|---|
| Access | manual |
| Website | https://www.naukri.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | Naukri has no public search API; its terms prohibit automated access. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Wellfound (AngelList Talent) (`wellfound`)

| | |
|---|---|
| Access | manual |
| Website | https://wellfound.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Foundit (Monster India) (`foundit`)

| | |
|---|---|
| Access | manual |
| Website | https://www.foundit.in |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Glassdoor (`glassdoor`)

| | |
|---|---|
| Access | manual |
| Website | https://www.glassdoor.co.in |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | Glassdoor’s partner API is closed to new users. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Cutshort (`cutshort`)

| | |
|---|---|
| Access | manual |
| Website | https://cutshort.io |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Instahyre (`instahyre`)

| | |
|---|---|
| Access | manual |
| Website | https://www.instahyre.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Hirist (`hirist`)

| | |
|---|---|
| Access | manual |
| Website | https://www.hirist.tech |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Internshala (`internshala`)

| | |
|---|---|
| Access | manual |
| Website | https://internshala.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | No public job-search API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Upwork (`upwork`)

| | |
|---|---|
| Access | manual |
| Website | https://www.upwork.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | Upwork’s API requires an approved application; job scraping is prohibited. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |

### Freelancer.com (`freelancer`)

| | |
|---|---|
| Access | api_key, switched on by you only |
| Website | https://www.freelancer.com |
| Authentication | Access token of your own account (https://accounts.freelancer.com/settings/develop), sent in the header `freelancer-oauth-v1` |
| Credentials | token (`FREELANCER_TOKEN` or in the app) |
| Rate limit | 200 requests a minute and 1,000 an hour; CareerOS makes at most 4 in a scan, 7 in a research |
| Free tier | Free with an account |
| Coverage | Open freelance projects that name your skills, in the languages you choose (default English) |
| Terms | [API terms](https://www.freelancer.com/about/apiterms): own use, no passing on, a copy is refreshed or removed within 24 hours |
| How it works | Every scan asks again about the projects in the list, in one request. One that takes no bids any more is closed. One that was not confirmed for 24 hours is deleted; if you saved it or a record of yours uses it, the title and link stay without the text. The texts are left out when a model reads adverts. |
| How to use | Job sources → Freelancer.com → Enable → Test. You bid on freelancer.com yourself |

### Fiverr (`fiverr`)

| | |
|---|---|
| Access | manual |
| Website | https://www.fiverr.com |
| Authentication | Not applicable |
| Credentials | none |
| Rate limit | n/a |
| Free tier | n/a |
| Coverage | Manual: you open the search, then import jobs by URL or by pasting the description. |
| Terms | Fiverr is a gig marketplace with no public buyer-request API. |
| How to use | Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site. |
