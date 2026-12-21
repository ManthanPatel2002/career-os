# Message Generator (v2 M8)

`/messages` writes eight kinds of message, each in three versions: **Recommended**, **Formal** and **Concise**. Every version comes with a one-line reason it fits. It also opens from the **Draft message** and **Draft email** links on job cards.

| | Type | Channels | Notes |
| --- | --- | --- | --- |
| A | LinkedIn recruiter message | LinkedIn message | |
| B | Connection note | LinkedIn connection | 300 characters; the concise version stays under 200 because some accounts have a lower limit |
| C | Hiring-manager message | LinkedIn or email | Says "I've applied" only if an application for that job is recorded as submitted |
| D | Founder / startup note | LinkedIn or email | |
| E | Freelance proposal | Paste on platform, or email | Approach and questions; **never states a price or timeline** |
| F | Recruiter email | Email | Subject, your verified links, and "resume is attached" only if you have an approved resume |
| G | Follow-up | Email or LinkedIn | **Refused when there is no recorded conversation**; cites the date of your last message; warns if they replied last or it is under a week |
| H | Job-specific message | Email or LinkedIn | Needs a job; uses the skills the job asks for that your profile verifies |

## Where the words come from

- **You:** your name, headline and years of experience, plus **verified or user-entered** skills, projects and links. Items extracted from a CV and not yet reviewed are not used: verify them in Career Profile first.
- **The job:** title, company and URL as published. Skills and projects come from the deterministic match.
- **The person:** only from the Recruiter CRM (name, role, company, email, LinkedIn URL). With no person chosen, the greeting is neutral ("Hello," / "Dear Acme team,"). An email address may also come from the job posting's own text.
- **History:** the CRM's recorded messages (logged by hand, marked sent, or sent through Gmail).

If an AI provider is allowed to see personal data, it writes the three versions from the same facts. Otherwise templates do, and the page says so.

## Checks on every version (and on your edits, as you type)

| Check | Level |
| --- | --- |
| Over the channel's character limit | must fix |
| Email without a subject | must fix |
| Placeholders such as `[Company]` | must fix |
| A link not in your profile, the job or the contact | warning |
| An email address not in your profile or the contact | warning |
| A number or metric (`45%`, `2M users`, `₹10 LPA`) that does not appear in your profile | warning |
| A greeting that names someone other than the recipient on record | warning |

Do Not Contact recruiters are refused. A warning appears after 15 messages sent in 24 hours.

## Sending

- **LinkedIn and platform messages are never sent by CareerOS.** Use **Copy** or **Copy & open**, which opens the person's LinkedIn profile or the job page in your browser. After you send it yourself, click **I sent it myself → Yes, I sent it**. The CRM logs it and sets a 7-day follow-up.
- **Email:** save the draft, then **Review approval & send**. The server rechecks the draft (it must have no must-fix issues), needs Gmail connected and a recipient email on record, then opens the central approval for that exact email. Recruiter emails attach your approved resume. Only your approval issues the one-time token, and Gmail then sends exactly that content. The draft is marked sent and the CRM is updated only after Gmail accepts it.

## API

`GET /messages/types` · `POST /messages/compose` · `POST /messages/check` · `POST /messages/drafts` · `POST /messages/drafts/:id/send-email`. Drafts are stored in `outreach_messages` with `messageType`, `variant` and `issues`.

## Verified on 2026-12-21

- Unit (`packages/ai/src/messages.test.ts`, 11 tests, no model): every type × channel × version passes its own checks; limits; no names guessed; no prices; follow-up refused without history; invented numbers, links, emails, placeholders and names are flagged; no project is mentioned when none is verified.
- API e2e (`apps/api/test/v2.e2e-spec.ts`): compose A, B, C, F and G; a follow-up is refused, then allowed after a recorded send; LinkedIn mark-sent needs approval; email sending is refused without Gmail and for a draft that fails the checks; Do Not Contact is respected.
- Browser E2E: generate from a job card, an invented "77%" is flagged live, save, confirm sent, and recruiter email without an address.
- Live, with your real profile and a real Databricks posting: the drafts used JavaScript, Python and TypeScript and your GitHub link, with no issues. No project was mentioned because your six projects are still "extracted" (unreviewed).
- **Not verified live:** Gmail sending, because Gmail OAuth is not configured here. AI-written versions, because no AI provider is allowed to see personal data on this machine.
