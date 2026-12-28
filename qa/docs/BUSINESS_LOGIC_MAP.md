<!-- Written by "pnpm --filter @careeros/qa run docs". Do not change it by hand. -->
# Business logic map

36 rules. Each names the document or code it comes from, and has a test in `qa/tests/rules/` that carries its number. A unit test fails when the quoted words are no longer there.

## Resume studio

| Rule | What must be true | Source |
| --- | --- | --- |
| RES-1 | A save from an older window is refused, so nothing is lost silently. | docs/ARCHITECTURE.md: “`rev` refuses a save from an older window.” |
| RES-2 | An approved version is never rewritten. | docs/ARCHITECTURE.md: “writes a complete `resume_versions` record that nothing rewrites” |

## Hiring feed

| Rule | What must be true | Source |
| --- | --- | --- |
| POS-1 | A person who looks for work is not an opening. | docs/HIRING_POSTS.md: “"I am looking for a job", advice and closed positions never become openings.” |
| POS-2 | The original text of a post never changes, also when you correct details. | docs/HIRING_POSTS.md: “the original text is never changed” |
| POS-3 | An address of LinkedIn, Naukri or Indeed is never opened. | docs/HIRING_POSTS.md: “It does not open LinkedIn, Naukri, Indeed and similar sites” |

## Matching

| Rule | What must be true | Source |
| --- | --- | --- |
| MAT-1 | The match is a sum of eight parts, from 0 to 100, with the documented weights. | docs/ARCHITECTURE.md: “default 25/20/15/15/10/5/5/5: skills, experience, projects, responsibilities, seniority, location, pay, other” |
| MAT-2 | What a listing does not say has no weight and gives no points. | packages/shared/src/listing-match.test.ts: “gives a part that is not mentioned no points and no weight” |
| MAT-3 | A confirmed skill counts fully, an unconfirmed one 60 %. | docs/ARCHITECTURE.md: “unverified (extracted) matches count at 60%” |
| MAT-4 | A job outside your field scores low, also when the years fit. | docs/ARCHITECTURE.md: “scores low even if its years match” |
| MAT-5 | The same data always give the same number. | docs/ARCHITECTURE.md: “`computeMatch` in `@careeros/shared` is a pure function” |

## Applications

| Rule | What must be true | Source |
| --- | --- | --- |
| APP-1 | “Applied” needs your own confirmation, and sets a follow-up in 7 days. | docs/ARCHITECTURE.md: “requires `confirmSubmittedByUser: true`, which sets `appliedAt` and a 7-day follow-up” |
| APP-2 | The same job is not tracked twice, unless you say so. | docs/ARCHITECTURE.md: “duplicate → 409 unless forced” |
| APP-3 | A day in the future cannot be the day you applied. | apps/api/src/modules/applications/applications.ts: “The submission date cannot be in the future.” |

## Messages and email

| Rule | What must be true | Source |
| --- | --- | --- |
| MSG-1 | A message says “I applied” only when the application is recorded as sent. | docs/MESSAGE_GENERATOR.md: “Says "I've applied" only if an application for that job is recorded as submitted” |
| MSG-2 | A connection note has at most 300 characters. | docs/MESSAGE_GENERATOR.md: “300 characters; the concise version stays under 200” |
| MSG-3 | LinkedIn messages are never sent by the app; only you can say that you sent one. | docs/MESSAGE_GENERATOR.md: “LinkedIn and platform messages are never sent by CareerOS.” |
| MSG-4 | What a resume file says is not used in a message before you confirm it. | docs/MESSAGE_GENERATOR.md: “Items read from a CV and not yet reviewed are not used.” |
| MSG-5 | No message is written to somebody marked “Do not contact”. | apps/api/src/modules/messages/messages.ts: “This contact is marked Do Not Contact.” |

## Freelance

| Rule | What must be true | Source |
| --- | --- | --- |
| FRE-1 | A lead moves only to a sensible next step; a jump is refused. | docs/FREELANCE.md: “skips such as New lead → Won are refused” |
| FRE-2 | “In progress” and “Completed” follow the project and cannot be set by hand. | docs/FREELANCE.md: “They cannot be set by hand.” |
| FRE-3 | A proposal that was sent cannot be changed. | docs/FREELANCE.md: “A sent proposal is locked.” |
| FRE-4 | The same job is added to the freelance board only once. | docs/FREELANCE.md: “the same job is never added twice” |
| FRE-5 | A written proposal never names a price or a time. | docs/FREELANCE.md: “never contains a price or timeline” |
| FRE-6 | Changing an agreed scope keeps the agreed text and asks for a new agreement. | docs/FREELANCE.md: “Changing the scope afterwards keeps the agreed text and asks for a new agreement” |
| INV-1 | An invoice number is never used twice, also not by two calls at the same moment. | docs/FREELANCE.md: “A number is never used twice.” |
| INV-2 | The next number goes on with your own pattern. | docs/FREELANCE.md: “`2026-014` → `2026-015`” |
| INV-3 | A payment is never larger than the open amount, also not by two payments at the same moment. | docs/FREELANCE.md: “Payments can be partial, never more than the open amount.” |
| INV-4 | A sent invoice can only be cancelled. | docs/FREELANCE.md: “Once you record it as sent, it can only be cancelled.” |
| INV-5 | Earned = received, less the tax in it and the costs. | docs/FREELANCE.md: “*Earned so far* is what you received, less the tax in it and your costs.” |
| INV-6 | Amounts in different currencies are never added together. | docs/FREELANCE.md: “Amounts in different currencies are never added together.” |

## Growth

| Rule | What must be true | Source |
| --- | --- | --- |
| GRO-1 | A goal about a skill is reached by proven work; you cannot tick it. | docs/GROWTH.md: “You cannot tick it yourself.” |
| GRO-2 | Finishing a course does not prove a skill. | docs/GROWTH.md: “Finishing something never makes a skill proven.” |
| GRO-3 | Progress without anything to measure is not guessed. | docs/GROWTH.md: “Without either it is "Not measured yet", never a guess.” |
| JOU-1 | A sensitive entry never gets into a review text. | docs/WORK_JOURNAL.md: “in the period and not sensitive” |
| JOU-2 | Goals about another job, pay or freelance work never appear in a review. | docs/WORK_JOURNAL.md: “Goals about finding another job, pay or freelance work never appear in a draft.” |
| ANA-1 | No percentage is shown under 10 records. | docs/ARCHITECTURE.md: “no percentage under 10 records” |

## Areas without a rule of their own here

- Login: tested by routes, pages, journeys and the existing tests
- Home: tested by routes, pages, journeys and the existing tests
- Career profile: tested by routes, pages, journeys and the existing tests
- AI Job Researcher: tested by routes, pages, journeys and the existing tests
- AI models: tested by routes, pages, journeys and the existing tests
- Job sources: tested by routes, pages, journeys and the existing tests
- Contacts: tested by routes, pages, journeys and the existing tests
- GitHub and portfolio: tested by routes, pages, journeys and the existing tests
- Connections and settings: tested by routes, pages, journeys and the existing tests
- Schedule and notices: tested by routes, pages, journeys and the existing tests

## The main way of the data

```
Research run → opening → match → application → fixed resume version → message or email → answer → interview → offer
Freelance post → lead → proposal → client project → hours and costs → invoice → payment
```

Both ways are followed in Chrome and looked up in the database (`qa/tests/journeys/`).

## Questions for the owner

- An application message says “5 years” because your profile says so in another place, and the check of the same message then warns that “5 years” is not in your profile. Which is right: should the check know the years of your profile, or should the message not name them?
- The line BACKUP_DIR= without a value in .env makes the folder of the program the backup folder. Should an empty value mean the normal folder instead?
