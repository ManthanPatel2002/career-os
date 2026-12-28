# Connect everything: keys and sign-ins, step by step

CareerOS works without any key. Each key below adds something. Do them in this order; stop where you have enough.

**Never paste a key into a chat, an email or GitHub.** Keys belong in one of two places on your own computer:

- **the file `.env`** in the CareerOS folder (this guide), or
- **the page in the app** (stored encrypted). A key entered in the app is used before the one in the file.

| # | What | Gives you | Cost | Time |
| --- | --- | --- | --- | --- |
| 1 | Adzuna | Jobs in your own cities | Free | 5 min |
| 2 | Jooble | More jobs in your own cities | Free | 5 min, then wait for an email |
| 3 | OpenRouter | AI: reading unclear posts, drafts, the assistant | Free models | 5 min |
| 4 | Google (Gmail) | Send your emails; read job alerts from LinkedIn, Naukri, Indeed | Free | 20 min |
| 5 | Upwork, Indeed | Sign-in only, no key | Free | 5 min |
| 6 | GitHub | Your projects, private ones too | Free | 5 min |
| 7 | Freelancer.com | Freelance projects in your list | Free account | 5 min |
| 8 | Brave Search | Web search for the researcher | Payment card needed | Optional |

Findwork, Reed (United Kingdom), USAJobs (United States) and The Muse can be added too, but they bring almost nothing for a search in India.

## A. Make the file

Open a terminal. This goes to the folder from which CareerOS runs:

```bash
cd "$(docker inspect careeros-api-1 --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}')"
```

This makes the file if it is not there, and lets only you read it:

```bash
touch .env && chmod 600 .env
```

```bash
nano .env
```

**You have a file with your keys already?** Then this one command does the rest: it takes the keys CareerOS knows, takes away commas and quotes, keeps your other settings, and starts CareerOS with them. It shows names only, never a value. Put the place of your file at the end:

```bash
bash infrastructure/scripts/setup-keys.sh ~/Downloads/Keys.txt
```

Delete that file afterwards. Each name goes once, as `NAME=value`, for example `GOOGLE_CLIENT_ID=…`. Run it again whenever you add a key.

**Or by hand.** Paste this, and fill in the values as you get them. If the file already has lines, keep them and add only what is missing. No spaces around `=`, no quotes. An empty line after `=` is fine.

```
ADZUNA_APP_ID=
ADZUNA_APP_KEY=
JOOBLE_API_KEY=
OPENROUTER_API_KEY=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_TOKEN=
FREELANCER_TOKEN=
BRAVE_SEARCH_API_KEY=
```

Save with `Ctrl+O`, `Enter`, `Ctrl+X`. Git ignores this file, so it is never uploaded.

See which keys are filled in. This shows names only, never a value:

```bash
grep -E '^[A-Z_]+=.+' .env | cut -d= -f1
```

Give the keys to CareerOS. Repeat this after every change of the file:

```bash
docker compose up -d
```

Do not touch `~/.config/careeros/master.key`. Without it, everything stored encrypted is lost.

## B. Get the keys

### 1. Adzuna: jobs in your cities

1. Open <https://developer.adzuna.com/> and register.
2. After the sign-in, open the page with your access details. It shows an **Application ID** and an **Application Key**.
3. Put them in `.env` as `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`, then `docker compose up -d`.
4. In CareerOS open **Job sources** (press `Ctrl K` and type it, or <http://localhost:3000/integrations>). At Adzuna press **Enable**, then **Test**.

One scan makes at most 12 requests, one research 36. Your limit stands in your Adzuna account.

If you cannot get an Adzuna key, go on without it. Jooble covers your cities too.

### 2. Jooble: more jobs in your cities

1. **Use the site of your own country.** India: <https://in.jooble.org/api/about>. A key from `jooble.org` works [only for the United States](https://help.jooble.org/en/support/solutions/articles/60000922689-how-to-connect-to-the-jooble-rest-api).
2. Fill in the form: name, position, email, website, phone. As website give your portfolio. As purpose say the truth: personal job search.
3. The key comes by email. Look in the spam folder too.
4. Put it in `.env` as `JOOBLE_API_KEY`, then `docker compose up -d`.
5. **Job sources → Jooble → Enable**, then **Test**. It must say "Key accepted by in.jooble.org".

Limit: [100 requests a day](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation). One scan makes at most 4, one research 12.

Tested with a real key on 2026-12-28: "Find MERN stack developer jobs in Ahmedabad and Gandhinagar" brought 25 openings in about one second, 22 of them fitting or worth a look. Jooble gives only a short part of each text, so open the listing before you apply.

### 3. OpenRouter: the AI

1. Open <https://openrouter.ai/keys>, sign in, press **Create key**. No card is needed for free models.
2. Copy the key (it starts with `sk-or-`). It is shown once.
3. Put it in `.env` as `OPENROUTER_API_KEY`, then `docker compose up -d`.
4. **AI models → Test connection and models.** Only a passed test counts.

Leave **Free models only** on. Free means [50 requests a day](https://openrouter.ai/docs/api-reference/limits); after buying 10 dollars of credits once, 1,000 a day. The day starts at 05:30 Indian time.

Tested with a real key on 2026-12-28: reading adverts works (10 adverts in 15 to 30 seconds). For your **private** texts, such as a letter or a message, CareerOS uses only models whose service keeps nothing. Among the free ones that is a single model, and it is often overloaded. Then a template writes the text, and AI is tried again later.

### 4. Google: Gmail

This is the longest one. Google changes these pages now and then, so a name can differ a little.

1. Make a project: <https://console.cloud.google.com/projectcreate>. Any name, for example `careeros`. Use the Google account whose Gmail you want to connect.
2. Switch on the Gmail API: <https://console.cloud.google.com/apis/library/gmail.googleapis.com> → **Enable**.
3. Open <https://console.cloud.google.com/auth/overview> → **Get started**. App name `CareerOS`, your own email twice.
4. Audience:
   - If **Personal** is offered, choose it. It is [for the one Google account that made the app, and the connection does not end after 7 days](https://support.google.com/cloud/answer/15549945). It cannot be changed later, which is fine here.
   - Otherwise choose **External** and add your own address under *Test users*. Google then ends the connection every 7 days, and you sign in again.
5. **Data access → Add scopes**: `openid`, `email`, `https://www.googleapis.com/auth/gmail.send`, and for job alerts `https://www.googleapis.com/auth/gmail.readonly`.
6. **Clients → Create client → Web application**. Under *Authorized redirect URIs* add exactly:

   ```
   http://localhost:3000/api/v1/email/gmail/callback
   ```

7. Copy **Client ID** and **Client secret** into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then `docker compose up -d`.
8. In CareerOS: **Accounts & capabilities → Gmail → Connect Gmail**. If Google warns that the app is not verified: it is your own app, so go on under *Advanced*.

**Job alerts from LinkedIn, Naukri and Indeed.** These sites do not let programs search them. Their own alert emails are the allowed way in:

1. On each site, make a job alert by email for your role and each of your cities, once a day.
2. In Gmail make a label `Job alerts`, and a filter that puts these emails there. For Naukri use `from:(naukri.com)`. For the others, open an alert you received and copy its sender.
3. **Accounts & capabilities → Gmail → Job alerts → Allow at Google**, choose the label, switch it on. CareerOS reads that label every 30 minutes and nothing else.

### 5. Upwork and Indeed: sign in, no key

1. **MCP manager → Upwork → Sign in.** Sign in on upwork.com and allow it. The same with **Indeed**.
2. Then press **Test connection** and look at the list of tools.

**LinkedIn and Naukri have no such sign-in.** Neither has an official connection for people who look for work, and programs that sign in with your password break their rules and can cost you the account. Use the job alerts by email (section 4) and the browser button (section C, step 6).

Checked on 2026-12-28: both registered CareerOS, and Indeed went on to its login page. Not proven yet: what they say after you sign in. If one refuses, that is the decision of the service. Upwork proposals still cost Connects, and you send them on upwork.com.

### 6. GitHub: your projects

Only needed for private repositories, or when GitHub says that you ask too often.

1. Open <https://github.com/settings/personal-access-tokens/new>.
2. Expiration 90 days. Repository access: the ones you want to show. Permissions: **Contents: Read-only** (Metadata comes with it). Nothing else.
3. Put the token in `.env` as `GITHUB_TOKEN`, then `docker compose up -d`.
4. **Portfolio & GitHub**: enter your user name and read the repositories.

### 7. Freelancer.com: projects

1. Sign in at <https://accounts.freelancer.com/settings/develop> and make a personal access token. If the page asks for an app first, call it `CareerOS`; as address give `http://localhost:3000`.
2. Put it in `.env` as `FREELANCER_TOKEN`, then `docker compose up -d`.
3. **Job sources → Freelancer.com → Enable**, then **Test**. It must say "Token accepted by Freelancer.com".

CareerOS reads open projects that name your skills. You bid on freelancer.com yourself. [Its API terms](https://www.freelancer.com/about/apiterms) apply to your token: only for your own use, and a copy is refreshed or removed within 24 hours. So CareerOS removes a project that it could not confirm for a day, except the ones you saved or used; of those the title and link stay. The texts never go to an AI service while a research reads adverts.

### 8. Brave Search (optional)

<https://api-dashboard.search.brave.com/> → subscribe to the search plan → **API keys**. It asks for a payment card, and use above the monthly free credit costs money. Skip it at first.

## C. Set up CareerOS once

1. **Career profile → Import from resume**: your newest resume. Confirm each skill, role and project. This matters most: in a test with the same 1,860 openings, a profile with skills only gave 2 matches of 60 % or more, a complete one 208.
2. **Career profile → Edit profile**: your roles, your cities in order, remote, expected pay, notice period.
3. **AI Job Researcher → Switch on the free job sites.**
4. **Job sources → Greenhouse, Lever, Ashby → Configure**, then **Enable**: companies you like, with a comma between them. These had developer jobs in India on 2026-12-28:
   - Greenhouse: `okta, rubrik, mongodb, gitlab, sigmoid, druva, stripe, highradius, hackerrank`
   - Lever: `brillio-2, jobgether, gohighlevel, ion, coupa, weekdayworks, meesho`
   - Ashby: `sarvam, harvey, atlan`
5. After a research that gave good results press **Save**. Under **AI Job Researcher → Saved** switch on **Run every day** and the two times, 08:00 and 15:00.
6. **Accounts & capabilities → Browser button**: adds a post from any page with one click ([steps](HIRING_POSTS.md#set-up-the-browser-button)).

## D. Every day

1. 08:00: open **Daily briefing**.
2. **AI Job Researcher**: write one sentence, for example "MERN stack developer jobs in Ahmedabad, last week" or "Freelance React and Node.js projects".
3. Open a job → **Apply with assistant** → choose or adapt a resume → read it → send it yourself.
4. **Pipeline**: move the application along. **Email & messages**: follow-ups.
5. Freelance: **Freelance leads** → proposal → send it on the platform.

CareerOS never sends, applies or messages without your yes.
