# Message Generator

`/messages` writes eighteen kinds of message. Each comes in four versions: **Recommended**, **Formal**, **Concise** and **Detailed** (connection notes have no detailed version, because of the 300-character limit). Every message opens with a line that says what it is for, and every version with a reason it fits.

| | Type | Channels | What it needs on record |
| --- | --- | --- | --- |
| | **Introduce yourself** | | |
| A | LinkedIn recruiter message | LinkedIn message | |
| B | Connection note | LinkedIn connection | 300 characters; the concise version stays under 200 because some accounts have a lower limit |
| C | Hiring-manager message | LinkedIn or email | Says "I've applied" only if an application for that job is recorded as submitted |
| D | Founder / startup note | LinkedIn or email | |
| R | Message to HR | Email, LinkedIn or WhatsApp | Asks for the next step or the right person |
| | **About a job** | | |
| F | Recruiter email | Email | Says "resume is attached" only if you have an approved resume |
| G | Follow-up | Email or LinkedIn | A recorded conversation, or an application you marked as sent. Names the date; warns if they replied last or it is under a week |
| H | Job-specific message | Email or LinkedIn | A job or application |
| | **Around an interview** | | |
| I | Thank-you note | Email or LinkedIn | An interview that has taken place, or a call or reply you logged |
| J | Interview follow-up | Email or LinkedIn | An interview that has taken place; warns if it is less than four days ago |
| K | Confirm an interview | Email or LinkedIn | An interview still ahead. Asks for the link, address or interviewer only when they are missing |
| L | Move an interview | Email or LinkedIn | An interview still ahead, and your availability in your own words |
| | **Keep in touch** | | |
| M | Referral request | LinkedIn or email | A contact. Says "I know you work there" only if the contact's company on record is that company; otherwise asks whether they know someone there |
| N | Networking message | LinkedIn or email | A contact |
| | **Freelance and working together** | | |
| E | Freelance proposal | Paste on platform, or email | Approach and questions; **never states a price or timeline** |
| O | Collaboration proposal | Email or LinkedIn | A contact, and your idea in your own words |
| P | Message to the person behind a post (`lead_dm`) | Direct message or email | A saved hiring post or freelance listing. Email only when the post itself gives an address |
| Q | Public comment on a post (`post_comment`) | Copied by you | A saved post. Holds no contact details, because everyone can read it |

When something is missing, CareerOS refuses and names the record it needs. It does not fill the gap with a guess.

A resume goes along only when you choose one in the message editor. The studio suggests the best one for the job. The approval holds the exact file, which you can open first.

## Where the words come from

- **You:** your name, headline and full years of experience, plus **verified or user-entered** skills, projects and links, and achievements marked ready and shareable. Items read from a CV and not yet reviewed are not used.
- **Your own words:** the text you add is placed in every version as you wrote it. If a length limit or an AI model changes that, a warning says so.
- **The job:** title, company and URL as published.
- **The person:** only from your contacts. With no person chosen, the greeting is neutral. For interview messages, a single interviewer who is also in your contacts is filled in.
- **History:** messages and talks on record, and the interview's date, type and length.

If an AI provider is allowed to see personal data, it writes the versions from the same facts. Otherwise templates do, and the page says so.

## Checks on every version (and on your edits, as you type)

| Check | Level |
| --- | --- |
| Over the channel's character limit; email without a subject; placeholders such as `[Company]` | must fix |
| A link or email address not in your profile, the job or the contact | warning |
| A number or metric that does not appear in your profile | warning |
| A past date that is not on record | warning |
| A greeting that names someone other than the recipient on record | warning |
| Stock phrases such as "I hope this finds you well" | warning |

Contacts marked Do Not Contact are refused, by record and by email address. A warning appears after 15 messages in 24 hours, and when a thank-you for the same interview was already sent.

## Drafts, sending and history

- **Drafts** can be edited. Up to ten earlier versions are kept and shown under "Earlier wording".
- **LinkedIn and platform messages are never sent by CareerOS.** Use **Copy** or **Copy & open**, send it yourself, then click **I sent it myself → Yes, I sent it**.
- **Email:** **Review approval & send** rechecks the draft and opens an approval for that exact text, recipient and attachments (listed by name). Gmail sends only that, once.
- **After a send**, the contact's log and the application's activity get one line each, and a follow-up is set for seven days later unless you already planned one.
- **One history** of emails, messages and logged talks appears on contact, application and company pages.
- **Email Center** links an email to a contact by exact address, lets you file it under an application, and can search and re-file earlier emails. Answers come in by themselves only when reading answers is on ([INTEGRATIONS.md](INTEGRATIONS.md)). Otherwise add them in the inbox.
- **Outreach inbox** (`/inbox`): one conversation per person, or per application when no contact is saved. *Needs reply* means that they wrote last. Suggested answers use your saved facts and leave the rest in [brackets].
- **Templates** (`/templates`): eight built in, plus your own. Editing a built-in one saves your copy beside it. A reply counts when an answer is in the conversation; a percentage shows from 10 uses on, plain counts before that.
- **Reminders:** the daily follow-up rule suggests a thank-you within three days of an interview, and asks after seven days without an outcome.

## Verified on 2026-12-22

- Unit (`packages/ai/src/messages.test.ts`, no model): every type × channel × version passes its own checks and keeps its limits; no guessed names, prices, places or availability; refusals; flagged dates and phrases.
- API E2E (`apps/api/test/v3.e2e-spec.ts`, "M5"): all of the above from real records, sending through a **fake** Gmail, history without duplicates, re-filing, reminders, privacy between users. AI versions with a **fake** model.
- Browser E2E: thank-you note from an interview, edit, record as sent, history on both pages.
- **Not verified live:** Gmail sending and AI-written versions. Neither Gmail nor an AI provider is set up here.
