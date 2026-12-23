# Application Assistant (v2 M7)

`/apply` walks one job through ten steps. CareerOS **never submits a form, never clicks Apply, and never marks an application submitted** because a page was opened. An application becomes *Applied* only when Gmail confirms an email you approved was sent, or when you tick “I submitted this application myself”.

Start it from a job card or the job page (**Apply with assistant**). One session per job; it can be resumed or stopped.

## Three ways to apply

The page suggests the way that fits: **email** when the post or a contact gives an address, **LinkedIn** when the post is there, otherwise the **portal**.

- **Email and LinkedIn** share one editor. The first text is written from your profile and the post. *Concise*, *Warm* and *Formal* write it again; *Start from a template* fills one of your templates. What CareerOS does not know stays in [brackets], and an open bracket blocks sending. Text you changed is not replaced without asking.
- **Before you submit** checks resume, attachments, address, duplicates and whether the job is still open. A LinkedIn message carries no file, so the resume lines do not count there.
- **Email** goes out through Gmail after you approve the exact text, now or at a planned time. Without Gmail you copy it and confirm that you sent it.
- **LinkedIn**: the text is copied and the page opens. The job moves to *Applied* only when you say that you sent it.
- **Portal**: the ten steps below.

| # | Step | What happens |
| --- | --- | --- |
| 1 | Job still open? | Greenhouse, Lever and Ashby: asked of the company's public board API (**open** / **closed**). Other sites: the page is only fetched, so the answer is **reachable** (not proof it is open) or **unknown** (e.g. the site blocks automated checks). A passed deadline means closed. |
| 2 | Evidence | Matched, missing and unverified skills, relevant projects and experience, experience gap, location fit, from the deterministic match. |
| 3 | Recommendation | Excellent / Strong / Possible / Low / Not recommended from fixed score bands (80/65/50/35), with reasons and risks. Not a hiring probability. |
| 4 | Resume | The best resume is suggested with its reasons. Use it, another one, or tailor one: only the order changes by itself, every other change is a suggestion you accept or refuse. You must approve the resume. Taking another one instead of an attached one asks first. |
| 5 | Documents & questions | Cover letter and answer drafts (approve each). **The form's real questions** are read from Greenhouse's public Job Board API (`?questions=true`); other ATSs do not publish their forms, so standard fields are used. Answers come only from your profile (name, email, phone, location, links, notice period, expected salary, years) or from you. **Sensitive questions are never answered for you**: work authorization, visa sponsorship, citizenship, demographic (EEOC) questions, disability/accommodations, criminal history, age, and similar. File fields are attached by you. |
| 6 | Message | Optional application message for that channel (email, LinkedIn message or connection note). LinkedIn messages are copied and sent by you. |
| 7 | Validation | Blocks on: closed job, no or unapproved resume, unapproved cover letter/answers, unanswered required non-sensitive questions, an existing application for the same company and role (from any platform) unless you confirm it is different. Warns on: unconfirmed open state, unsupported claims found by the grounding check, required sensitive questions. |
| 8 | Method | **A** official API (including **email through Gmail** when the posting gives an application email and Gmail is connected) → **B** verified official MCP tool → **C** assisted fill on company ATS forms → **D** manual. A company form wins over an email found in the text. The reason is shown. |
| 9 | Confirmation | Lists platform, company, role, destination, files and every answer being shared, and what is left for you. A: opens an approval for the exact email (see below). C: gives the fill bookmarklet. D: the link and copy buttons. |
| 10 | Record | Gmail path: recorded only if the email for this session's approval is stored as sent with a Gmail id. Other paths: your explicit confirmation, optional reference number. The application gets the resume and cover letter, and a follow-up in 7 days. |

## Assisted fill (method C)

A bookmarklet you drag to your bookmarks bar and click **on the company's application page, in your own browser**:

- runs only on `greenhouse.io`, `lever.co`, `ashbyhq.com`, `workable.com`, `smartrecruiters.com`, `recruitee.com` (on LinkedIn, Naukri, Indeed or any other site it shows a message and fills nothing);
- fills text fields and dropdowns by field name or label, outlines them in purple, and lists required fields still empty;
- does not fill fields that already have a value, never touches file inputs, never clicks a button or submits;
- contains only the answers shown on the confirmation screen (sensitive answers are left out).

Tested in a real Chromium against local fixture pages served under a Greenhouse hostname and under `linkedin.com` (`packages/integrations/src/apply.browser.test.ts`).

## Email applications (method A)

`prepare` creates the email (subject “Application: role — company”, body = the approved cover letter, the approved resume attached as PDF) through the central approval service. The approval keeps the exact files: you can open them first, and these files are sent. Approving in the dialog gives a one-time token; the email is sent through the Gmail API with exactly that content; then the session is confirmed `via: gmail`.

## Verified on 2026-12-21

- Live: a real GitLab posting on Greenhouse. Open state confirmed by the Greenhouse API; method C; 19 real form questions imported. Name, email and phone were filled from the profile. Visa sponsorship, the accommodations question, veteran status, race and gender were marked sensitive and left empty. Other questions were left for the user.
- API e2e (`apps/api/test/v2.e2e-spec.ts`): the whole flow with method D; blocking rules; refusing to record without confirmation or with an unsent Gmail claim; duplicate detection on a second attempt.
- Browser E2E: the wizard renders all steps; confirmation and record are disabled until validation and the checkbox.
- Not verified live: method A, because Gmail OAuth is not configured in this environment.
