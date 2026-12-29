# Implementation status (v2)

Legend: ✅ implemented and verified by tests or a live run · 🟡 implemented, needs your credentials, sign-in or machine to verify live · ⏳ not finished yet · ⛔ intentionally not automated.

_Last updated: 2026-12-23. Plan: [PLAN_V2.md](PLAN_V2.md); all milestones M1–M12 are done. Tests: [TEST_REPORT.md](TEST_REPORT.md)._

## QA agent progress (branch `feature/qa-agent`, plan: [QA_PLAN.md](QA_PLAN.md))

| Step | State | What it delivers |
| --- | --- | --- |
| **QA0** base | ✅ | Command `careerways`, ten-step screen, settings, help, one lock for the whole computer |
| **QA1** private copy | ✅ | Four locks, internet guard, memory check, own database and queue; from the Docker images and from the code. Rehearsed on a stand-in for the PC |
| **QA2** project map | ✅ | 581 routes, 59 pages, four documents written from the code; same numbers as the audit, or explained in [QA_REPORT.md](QA_REPORT.md) |
| **QA3** existing tests | ✅ | All 1,513 run from the command and pass |
| **QA4** Chrome | ✅ | Every page on desktop and phone, with pictures, traces and videos of failures |
| **QA5** journeys | ✅ | All workflows pass; number 8 is the daily run itself |
| **QA6** server and database | ✅ | 581 routes called, 576 with success; every closed route without login, every record asked by another person |
| **QA7** business rules | ✅ | 36 rules, each with its source and a test; 14 unusual situations |
| **QA8** connections | 🟡 | Stand-ins for all services and job sites. Real services are NOT VERIFIED until the owner switches them on |
| **QA9** security, access, speed | ✅ | 25 security tests, access on every page, speed with `--full` |
| **QA10** findings and reports | ✅ | Reports, bug list; all ten built-in faults found, nothing else |
| **QA11** Developer Agent | ✅ | Shown with the real Claude Code from found to VERIFIED, and REOPENED |
| **QA12** daily run, documents, final report | 🟡 | Timer tried in a real systemd session; three identical complete runs; [final report](QA_REPORT.md). Not run on the PC yet |

## AI Job Researcher progress (branch `feature/ai-researcher`, plan: [AI_RESEARCHER_PLAN.md](AI_RESEARCHER_PLAN.md))

| Step | State | What it delivered |
| --- | --- | --- |
| **AR0** repair and base | ✅ | Faults 1, 2, 3, 5 and 7, each shown by a failing test before the repair. Words in a job title no longer count as skills asked for. A listing that says too little has no score, like a short post; saved scores are worked out again once, in parts. A scan that looks only for new listings reaches back 48 hours. A scan that stopped with the app is marked *Interrupted* and keeps what it found. One AI question costs at most two requests. Four sources are asked at the same time. New collections `research_runs`, `research_events`, `research_sync`, `raw_items`, `llm_models`, `llm_cache` |
| **AR1** OpenRouter | 🟡 | All AI goes through OpenRouter. Key encrypted, shown with four characters, never in a log or error. At most two tries, with the waiting time OpenRouter names. Ollama and Anthropic are no longer used; old entries stay, switched off. Tested with a fake OpenRouter; needs your key for a real answer |
| **AR2** models | 🟡 | Model list, needs per kind of work, a test for each model, replacement, own order. Free only is locked on the server in four places. **Reading quality was not measured with real models**, because no key was given. The order is the one from the plan |
| **AR3** quota | ✅ | Real numbers from OpenRouter, a budget in three parts, 18 a minute, answers from memory for the same text |
| **AR4** AI models page | ✅ | `/ai-models`: connection, limits, work, models, use and faults. Settings link there. Desktop, phone and accessibility checked |
| **AR5** research run | ✅ | Sentence to plan by rules (60 sentences tested), run in the background with live steps, cancel, go on, failed sources again, only new, own dates, original words kept apart, report counted by the program. One real research with 8 open sources on 2026-12-23: 515 listings read, 24 seconds |
| **AR6** web search | 🟡 | Brave with your own key, researches only. Nothing of its answer is stored; original pages are read under their own rules. Tested with a fake, because no key was given. The Google source is removed, because Google ends it on 1 January 2027 |
| **AR7** researcher page | ✅ | `/researcher` with sentence, plan preview, modes, sources and history; `/researcher/:id` with real steps, live results, cancel, go on, failed sources again and report; ten views on Job research. Looked at on desktop and phone while running, finished, cancelled and partly failed; no accessibility finding |
| **AR8** reading and order | ✅ | AI reads openings in groups of 10, only where rules found too little; every detail needs its quote. Hints for unclear posts and doubtful pairs, a sentence for the best ones, a short text in the report. Quota used up: nothing is lost, the rest waits with a time. 13 agent contracts in code. Tested with a **fake** model only: no key was given, so the reading quality of the real free models and the best group size are **not measured** |
| **AR9** only new, schedule | ✅ | Memory for each search and source. Up to 3 saved researches run every day at 08:00 (everything) and 15:00 (only new), changeable. Hourly scans use rules only. Missed, failed and caught-up runs are shown as what they are. A notice for each run that found something new. AI work that waited goes on by itself, also without Redis, and is given up after three days |
| **AR10** connections | ✅ | From a result card: message, email, tailored resume, cover letter, application, contact, freelance pipeline, report. New: a wrong detail can be corrected; your value stays after new scans and AI reading, and can be taken back. New message type for HR (18 types). The asked contact statuses exist: some you set, “not contacted”, “message drafted” and “follow-up required” are worked out from the records. Sending stays behind your approval |
| **AR11** finish | ✅ | Tests with attacks, 5,000 openings at once, the update and the way back in Docker, documents and the final report: [AI_RESEARCHER_REPORT.md](AI_RESEARCHER_REPORT.md). Found and repaired: a source could deliver an address that is no web address, and it was shown as a link |

## Resume & CV Studio progress (branch `feature/resume-studio`, plan: [RESUME_STUDIO_PLAN.md](RESUME_STUDIO_PLAN.md))

| Step | State | What it delivered |
| --- | --- | --- |
| **CV0** repair and base | ✅ | Faults 2, 3, 4 and 8, each shown by a test before the repair. `resume_versions` (complete, append-only), facts copied into each resume, changes of the profile shown and taken over on request, source per field, entry kind `extra`, upgrade that can run twice |
| **CV1** files | ✅ | Faults 1, 5 and 6, each shown by a test before the repair. PDF with embedded free fonts, clickable links, headings, lists and language; Word with real heading styles, lists and links; text in every section. Letters and plain documents use the same fonts. Six invented sample persons, and `read-back.ts`, which reads each file again and compares it with its content. Also repaired: a skill was printed under a related name ("GitHub Actions" as "CI/CD"), and a download failed for names such as "Łucja". Known limit: some readers show the Hindi vowel sign ि before its consonant |
| **CV2** templates | ✅ | 13 templates from one engine (8 ATS-first, 5 for people). “ATS-first” is written only after the reading test passed with all six sample persons, as PDF and Word. Gallery with your own resume in each template, font, colour, size, spacing, margins, page breaks, order and hiding of sections, photo and project pictures (re-encoded, position data removed) |
| **CV3** builder | ✅ | `/resume-studio` with cards, filters and defaults; `/resume-studio/[id]` with ten steps, autosave (a second window is refused, nothing is overwritten), undo and redo, the pages of the real PDF beside the form, profile changes on request, version history with open, compare, restore, name and copy. Review by rules without AI. `resume-check.ts`, `resume-draft.ts`, `components/resume/*`, browser test `resume.e2e.mjs`. The preview is a picture of the real PDF made by the server, so `pdf.js` was not added |
| **CV4** import | ✅ | Text files beside PDF, Word and JSON Resume; macros, packed bombs and password files refused with a reason. Languages, awards, publications and similar are read, also German, French and Spanish headings. Doubtful values marked with the reason, each entry can be corrected, conflicts with the profile shown side by side: a confirmed value is only replaced when you choose that field. The file can become an editable resume at once. An AI answer may only hold what stands in the file. `resume-import.ts`, `extract.ts`, `resume-import.e2e-spec.ts` |
| **CV5** the check | ✅ | Four parts, each a list: reading the file, layout, content, fit for a job. The PDF and the Word file are made, read back and compared. Each point has its place; a word can be put right and a skill you have can be shown at once, a gap never. Leaving a point needs a reason and is remembered. Files from elsewhere are checked without being stored. English spelling and grammar offline (`harper.js`, in its own thread). New agent *Resume Check*, apart from the writing one. `resume-check.ts`, `resume-fit.ts`, `file-check.ts`, `checks.ts`, `spelling.ts`, `resume-check.e2e-spec.ts`, `e2e/resume-check.e2e.mjs`. Known limit: skills are found by a list of names, so a rare one in a job text may not be noticed |
| **CV6** writing help | ✅ | Suggestions with old text, new text and reason for the summary, each line and the whole resume. You take over, change or refuse each one; a refusal is remembered. Rules work without AI. A text of a model with a figure, skill, name, level, degree or result that the records do not hold is dropped, and you are told. Name, email, phone and address never go to a model. Achievement builder. Fault 7 repaired: a model no longer writes into a resume. `resume-suggest.ts`, `suggestions.ts`, collection `resume_suggestions`, `resume-suggest.e2e-spec.ts` |
| **CV7** tailoring | ✅ | A saved job, a hiring post or a pasted description. A new resume is made and the old one stays. Only the order changes by itself; everything else is a suggestion. Page with six views: present resume, requirements, matching skills, missing skills, suggested changes, final resume. Your own skills are also found in the words of the job, so it works for every profession. `resume-tailor.ts`, `tailoring.ts`, `e2e/resume-tailor.e2e.mjs`. AI parts were tested with a fake model |
| **CV8** letters and downloads | ✅ | Letters in four tones from the confirmed profile and the chosen resume. Earlier texts are kept, a sent letter stays as it is. A sentence of a model with a claim that nothing backs is taken out and named. PNG and JPG per page, all pages or all files as ZIP. Files are made in the background, the same file only once, with a download history. Files that belong to no application go after 30 days, the entry stays. `letter.ts`, `exports.ts`, `resume-exports.e2e-spec.ts`, `e2e/resume-files.e2e.mjs`. The model was a fake |
| **CV9** connections | ✅ | Best resume for a job, by rules and with reasons, on the job page, in the Application Assistant, on hiring posts and in messages. *Create tailored resume* on jobs and hiring posts. An approval keeps the exact file: it can be opened first, and this file is sent, also when the resume changes later. An application holds one version, and another one takes its place only after a question. Who got what, in the studio and on the contact. Answers by "made for the job" or "general". Repaired on the way: a cover letter attached in the assistant could not be sent. `connections.ts`, `resume-connections.e2e-spec.ts` (8), `e2e/resume-links.e2e.mjs` (6). Gmail was a fake |
| **CV10** finish | ✅ | Update and way back rehearsed in Docker without losing a record, security look, start page three times faster, a heading no longer stands alone at the foot of a page, all templates looked at again, documents, [report](RESUME_STUDIO_REPORT.md). 1,265 tests passed. Merged into `main` on 2026-12-23 with the owner's approval. Open: the PC (a separate question), a real AI model and the real Gmail |

## Social hiring progress (branch `feature/social-hiring`, plan: [SOCIAL_DISCOVERY_PLAN.md](SOCIAL_DISCOVERY_PLAN.md))

| Step | State | What it delivered |
| --- | --- | --- |
| **S0** base | ✅ | `origin` (listing or post) apart from the kind of work, `source_records` for original texts, an upgrade that can run twice, 200 labelled example posts and a measuring script |
| **S1** reading posts | ✅ | Rules decide what a post is and read its details, each with its quote and sureness. A model may help when you allow it; what it says must stand in the post |
| **S2** adding posts | ✅ | *Hiring feed* with the tabs To check, In your list, Not openings and Dismissed. Add a post by text, address, picture (read on this computer), PDF, Word, text or email file. Correct every detail; the original text stays |
| **S3** judging | ✅ | Match with the number of known facts, risk level with reasons and your own report, joins, reposts, updates, closing. The job page shows every source with its text and can undo a join |
| **S4** people and messages | ✅ | Contacts from an opening, new statuses, stages and relationship counted from the records, WhatsApp text (opened by you, never sent), proposal from a post, and a second yes before documents go to a contact whose opening looks suspicious |
| **S5** one list | ✅ | *Job research* holds formal jobs and hiring posts: switch with counts, all filters, list and cards |
| **S6** job alerts by email | ✅ | `posts/alerts.ts`, `gmail-alerts.tsx`. Only Gmail labels the user chose, every 30 minutes. Tested with a fake Google; no real mailbox was used |
| **S7** browser button | ✅ | `apps/browser-button`, `posts/capture.ts`. Real extension tested in Chromium. The click in the right-click menu itself is raised by the test; Edge and Brave were not tried |
| **S8** public sources, schedule | ✅ | Mastodon, Bluesky, Hacker News and news feeds through the post reader. The first three tested live on 2026-12-23. Evening round at 21:00, service states on *Accounts* |
| **S9** finish | ✅ | Analytics for posts, final measurement, update and way back rehearsed in Docker, 1,000 tests passed, [HIRING_POSTS.md](HIRING_POSTS.md) and the [report](SOCIAL_DISCOVERY_REPORT.md). Merged into `main` on 2026-12-23 with the owner's approval. Open: the update of the PC (approved) and the real Gmail |

## Redesign progress (branch `feature/ui-redesign`, plan: [REDESIGN_PLAN.md](REDESIGN_PLAN.md))

| Step | State | What it delivered |
| --- | --- | --- |
| **R0** new look | ✅ | Light design for every page: colours, Inter and Space Grotesk stored in the app, cards, buttons, pills, dialogs that keep the keyboard inside. Black sidebar with ten workspaces, live counts, next scan and waiting approvals (`GET /home/nav`). Ctrl K opens a page or asks the assistant. Notifications page. Browser tests split into files that run side by side |
| **R1** find work | ✅ | **Today** (`/dashboard`): new matches by lane, applications this week, replies waiting, follow-ups that can be ticked off, the last scan by source. **Discover** (`/jobs`): lanes with counts, filters kept in the address, saved searches with a count of what is new, saving, hiding and drafting for several jobs at once; an imported job opens at once. **Job page**: score breakdown, each requirement next to your records, the keyword match of the resume you would send, who to contact. **Freelance leads** (`/jobs/freelance`): budget and time quoted from the post, one card per project however many places list it, reply and public comment side by side; a reply counts as sent only when you say so, and the pipeline follows. **Automation**: scan time, repeat scans, days off, search phrases, places in order, rules that leave posts out, sources, run history. `/hiring-posts` now opens the leads page |
| **R2** apply and communicate | ✅ | **Apply** (`/apply/:id`): email, LinkedIn or portal; the draft comes from your profile and the post, in three tones or from a template; words in [brackets] block sending; checklist; send now or at a planned time. The ten portal steps are kept. **Approvals**: what goes where, from which account, with which files; edit, reject, or prepare again. **Templates** (`/templates`): eight built in, plus your own, with use counts and a reply rate from 10 uses on. **Applications**: board with the next step on each card, list, calendar. **Outreach inbox** (`/inbox`): one conversation per person or application, suggested answers, follow-ups due, planned emails. **Resume studio**: what each version was built for, where it was used, which skills your best open jobs ask for and whether the version shows them, plain-text export. Reading answers from Gmail is a switch, off until you allow it |
| **R3** profile and setup | ✅ | **Setup** (`/onboarding`): four steps for a new account: resume, accounts, preferences, first scan; each step can wait and Home says where it stopped. **Career profile**: everything on one page, *Edit profile* for the rest; what was read from a file stays marked until you confirm it. The resume reader now follows headings and understands common layouts of other professions. **Portfolio & GitHub** in one page: per project *On portfolio* and *Use in applications*, the second only after you confirm the text. **Accounts & capabilities**: what each account may read and do, *Test now* makes a real call, daily limits for emails and LinkedIn messages, a rule that keeps all data on this computer, a one-day pause for a source that shows a CAPTCHA. **Notifications**: each alert has its own switch and way: app, desktop or the daily email. **Insights** (`/analytics`): pipeline, reply rate by channel, where matches come from; percentages from 10 on |
| **R4** career and evidence | ✅ | **Career timeline** (`/timeline`): roles, projects, education, certificates, promotions and achievements in order, each marked *Verified*, *Demonstrated* or *Self-reported*, with its source; checks for gaps, missing proof and certificates that end soon; the profile as JSON Resume, Word or PDF, and back in. **Skills** (`/skills`): one table with your rating next to the evidence, what backs a skill, when it was last used, and the gap for a role counted from saved posts. **Evidence vault** (`/evidence`): a rough note is sorted into situation, task, action and result; a number stays out of every document until something shows it; claims in your documents that no record supports; a weekly question, off until you switch it on. **Goals**: goals and the development plan on one page, plan as a file. **Work journal**: a form for the day that saves while you type. **Review & promotion** (`/reviews`): drafts with a source for each point, shorter or more specific wording, versions, Word and PDF, counts per promotion area, points for a 1:1 |
| **R5** companies, contacts, freelance | ✅ | **Target companies** (`/companies`): a tile per stage that counts and filters, the stack from its posts, one next step from your own records, companies that posted three or more fitting roles in 60 days as suggestions. **Company page**: research summary with sources and dates, an interview angle (what to bring, what to prepare, what to ask) with the reason for each point, which roles are already in the pipeline. **Contacts** (`/contacts`): list and person side by side, groups with counts, follow-ups due, linked applications, leads and projects; two records of one person can be joined, with undo. **Freelance CRM** (`/freelance`): seven stages on one board; a proposal has scope, milestones, payments and price, keeps every version, compares two of them, exports as PDF and Word, and goes out by email only after your approval, or you send it yourself on the platform; a won lead starts a project with the same scope, dates and payments; hours and invoices beside it |
| **R6** growth and presence | ✅ | **Learning** (`/learning`): a plan from the gaps of a role, counted from saved posts; you tick the steps you want; only official documentation is linked, no course is named. Study days fill the week, logged time counts, revision after 7, 21, 60 and 120 days, certificates with their end dates. **Interview coach** (`/interviews`): a prep pack per interview (company facts with sources, what the post asks next to your records, questions, one exercise, your own stories, questions to ask), feedback of the round before, a calendar file; practice with a rubric, by keyboard or voice. **Personal brand** (`/brand`): six public texts beside what is live, with the records behind them, checks, history; you approve, copy and publish. **Documents** (`/documents`): resumes, letters, uploads, texts, reviews and proposals in one list, searchable by their text, with versions, where each is used, and a warning before deleting |
| **R7** AI, reports, settings | ✅ | **Assistant** (`/assistant`): answers show which agents were used, whether a model was, and the sources; people who are due a message get a card, a draft only when you ask for it, and a sending step that needs your yes; what the conversation shares is on the page. **Agent activity** (`/agents`): what each agent may do, its prompt versions, a log that can be filtered and saved. **MCP manager**: list and details side by side, a permission per tool (*Allowed*, *Ask every time*, *Blocked*), connection test, token shown only as its last characters. **Career report** (`/reports`): any month or week across applications, goals, skills, presence and freelance work, with what weakens the numbers and what to do next; PDF. **Settings**: AI and privacy, lock after idle time, encrypted daily backup and restore, ZIP export, deleting old records, deleting everything with a backup first ([BACKUP_AND_PRIVACY.md](BACKUP_AND_PRIVACY.md)) |
| **R8** Test and fixes | ✅ | Nine new browser journeys go through the whole product in both directions, also when something goes wrong: job board down, Gmail sign-in ended, computer off at the planned time, server stopped while typing, hostile and very long text, two tabs. Every page says it when a part did not load, stays open when only a refresh fails, keeps text that is not saved, and reads its data again when you come back to it. Nothing can be approved before its content is on the screen. All faults found are listed in `TEST_REPORT.md`. |
| **R9** PC, your account, report | 🟡 | The update from version 3 was rehearsed in Docker without losing a record. The report is in [REDESIGN_REPORT.md](REDESIGN_REPORT.md). The PC runs the redesign since 2026-12-23, no record lost, tested with the owner's account (section 8 there). Open: tests that need connected services or a job source, and the owner's review |

Known limits after R1 to R8:
- A backup on the same disk does not help when the disk breaks. Download one now and then.
- A backup without a password opens only on this installation. A forgotten backup password cannot be recovered.
- The answers of the assistant were tested with rules and with a **fake** model. No real AI service was used yet.
- Sending, planned sending and reading answers were tested with a **fake** Gmail. No real mailbox was used yet.
- CareerOS never sends on LinkedIn and cannot read LinkedIn messages. You paste, send and confirm.
- A planned email goes out only while CareerOS runs. If it was off for more than ten minutes at that time, the email is not sent; you are asked again.
- The daily email with new matches needs Gmail. It writes only to your own address and was tested with a fake Gmail.
- The keyword match counts words. It does not know how a company's own system reads a resume.
- Budget and time are read by wording. When a post says neither, the page says so.
- Rules that leave posts out apply to new posts only. Saved listings stay.
- The LinkedIn limit stops CareerOS from copying a text and opening LinkedIn. It cannot count messages you write there yourself; a message you did send can always be written down.
- The resume reader works by rules when no AI is set up. It can misread an unusual layout, so every entry must be confirmed. Scanned pictures of a resume are not read.
- GitHub and Gmail in the setup and in *Test now* were tested with **fakes**, not with real accounts.
- *Verified* on the timeline means that you linked a document, certificate or page. CareerOS does not check what it says.
- Which claims have no evidence is found by wording: numbers, and words such as "expert". Other claims are not checked.
- LinkedIn and other profiles cannot be read or changed. You paste what is live, and you paste the new text there. The README of a public GitHub profile can be read when you press the button; it was tested with a **fake** GitHub.
- Voice input uses the browser's own speech recognition. Chrome and Edge send the sound to Google or Microsoft; the page says so and asks first. It was tested with a **fake** recogniser, not with a microphone. The button is missing in browsers that cannot do it.
- Uploaded files are stored on this computer without encryption. Backups are encrypted.
- The profile as JSON follows the JSON Resume format. Other tools may leave out fields they do not know.
- Possible duplicates among contacts are found by email, LinkedIn address, phone and name. CareerOS never joins two people by itself.
- The risks in a proposal are found by wording and by what is missing. They are hints, not legal advice.
- Sending a proposal was tested with a **fake** Gmail. The Upwork connection still needs your sign-in.

## v3 progress (branch `feature/careeros-v3`, plan: [IMPROVEMENT_ROADMAP.md](IMPROVEMENT_ROADMAP.md))

All ten milestones are done and were merged into `main` on 2026-12-22 with the owner's approval.

| Milestone | State | What it delivered |
| --- | --- | --- |
| **V3-M0** foundation | ✅ | Configurable home country and priority areas; 13 career fields used by role fit, source filters and search keywords; 128-skill taxonomy with non-technical skills; frozen submission snapshots, confirmation evidence and outcomes; `researching` status; backup and restore of the Docker uploads volume |
| **V3-M1** Evidence Vault | ✅ | `/evidence` page: achievements as STAR records, skill evidence, career timeline. A number needs a linked proof or a stated basis before a record can be marked ready. Records are private by default; only ready and shareable ones reach documents, AI prompts or the knowledge base. Skill rating 1–5, last used and covering work derived from confirmed items. Certification credential ID and expiry. Document versions, tags and nine categories |
| **V3-M2** companies, contacts, applications | ✅ | Target Companies (`/companies`): nine stages, sourced or own research notes, open roles, skills, stated pay and posting counts from the posts CareerOS has seen, comparison of up to four, one alert per company and scan. Contacts (`/contacts`) with nine categories; `/recruiters` is the recruiter view. Pay is its own match factor with a rewritten salary reader. Ten-point quality checklist, saved with each submission. Ten navigation workspaces |
| **V3-M3** skill and job intelligence | ✅ | Skill Gap Analysis (`/skills`): what a role asks for, counted per employer from saved posts, next to your confirmed work; skill matrix with your own rating; rising skills. Job pages show listing quality (seven signals), a suggested approach, questions to ask, and what the post says about team, growth and stability, quoted. Analytics read each application's history and show rates only from 10 applications, with a 95% range. "Business development" and "Developer Relations" titles no longer count as software development (matching v6) |
| **V3-M4** agents, knowledge base, company research | ✅ | 19 specialists with 32 listed tools at three levels (look up, draft, needs approval). Lookups have output schemas, time limits and one retry. Activity log without questions or answers. 14 versioned prompts. Model routing only when word rules cannot decide. Answers are checked for sources and figures that do not exist. Company research from public pages, kept only when you accept it, with a summary that rests on kept notes. Ten knowledge sources with switches and automatic refresh |
| **V3-M5** messages and email | ✅ | 15 message types in four versions, from records only: thank-you, interview follow-up, confirm and move, referral, networking and collaboration are new. Each states its purpose and refuses to guess what is missing. Drafts keep earlier wording. Emails are filed under contacts and applications, approvals name the attachments, and contact, application and company pages share one history. Reminders after interviews |
| **V3-M6** goals, learning, interviews | ✅ | [GROWTH.md](GROWTH.md). Goals with criteria; a skill counts only when confirmed work or a certificate shows it. Development plan per role from saved posts and your records, without course recommendations. Learning log with time, notes, proof and revision; certificates with end dates. Mock interviews with difficulty, a four-point rubric, every try kept, and no hiring prediction. A page per interview with what they asked and a follow-up date. Daily growth reminders. Questions no longer assume software work |
| **V3-M7** work journal | ✅ | [WORK_JOURNAL.md](WORK_JOURNAL.md). Journal with results, evidence and a sensitive mark; meeting notes typed or sorted from pasted text, with actions and reminders; objectives with key results; six kinds of review draft where every point names its record and AI wording is opt-in; promotion expectations with linked examples and no score. Private by default: tokens can add but not read |
| **V3-M8** professional presence and freelance work | ✅ | [PROFILE_TEXTS.md](PROFILE_TEXTS.md), [FREELANCE.md](FREELANCE.md). LinkedIn, biography, freelance and portfolio texts, case studies and README sections from confirmed records, with sources, versions, comparison and export; nothing is posted. Portfolio health on seven checks. Client projects with scope, agreement, estimate, milestones, hours, costs, invoices and payments; totals per currency; reminders. Three new MCP tools (44). One rule for finding invented figures, which closes a gap in the earlier checks |
| **V3-M9** automation, dashboard, analytics, hardening | ✅ | One dashboard with a daily list of what is due across all areas. Analytics tabs for applications, jobs, growth and freelance, each chart also as a table, with a section on what the numbers miss. Weekly and monthly reports from every area. Run history with planned time, tries and execution ID. Your own time zone for days, reminders, schedules and every time shown. Two monthly automations, two MCP tools (46 in all). Indexes for jobs and applications by date. A browser test of a whole journey for a second person in another field and country. Full report: [V3_REPORT.md](V3_REPORT.md) |

Known limits after V3-M9:
- Google Calendar was left out by decision. The Applications calendar shows CareerOS's own dates.
- Skill growth uses the date a skill was confirmed in CareerOS. Skills without one count from the first month shown.
- Applications from before V3-M0 are grouped by today's match score, because the score at the time was not kept. The page says how many.
- A new account still starts with the first owner's target roles and places, as editable defaults. The dashboard says so until you set your own.
- Nothing from v3 has run on the owner's PC yet.

Known limits after V3-M8:
- Invoices are simple records: one tax rate per invoice, no credit notes and no numbering rules per country.
- "Today" for invoices and hours follows your own time zone since V3-M9.
- Briefs are read by wording, in English.
- AI wording of texts and scopes, and the GitHub checks, were tested with fakes only.

Known limits after V3-M7:
- Pasted meeting notes are sorted by English headings. Notes without headings stay in the notes field.
- Areas and suggestions under Promotion are found by wording, in English.
- AI wording of reviews was tested with a fake provider only.
- There is no import from calendar or meeting tools. An MCP client can add notes with your token.

Known limits after V3-M6:
- Competencies and answer structure are found by wording, in English. They show that the words are there, not how good someone is.
- Without AI, practice feedback judges how an answer is built, not whether it is right.
- AI feedback and the week-by-week plan were tested with a fake provider only.
- Official documentation links are a fixed list for common technologies. They were not opened from this cloud, which blocks most of those sites.
- There is no voice recording or speech recognition. Questions can be read aloud by the browser.

Known limits after V3-M5:
- Sending was tested with a fake Gmail and AI versions with a fake model. Neither is set up in the sandbox.
- CareerOS has send-only access to Gmail, so replies are not shown. Log them on the contact.
- An email is filed by exact address only. The same person writing from another address has to be linked by hand.
- Templates are in English.

Known limits after V3-M4:
- AI answers, routing and summaries were tested against a fake provider only. No real provider is set up in the sandbox.
- Company research was run live for a Greenhouse job board, saved job posts and one company website (about.gitlab.com). Wikidata refused this cloud address with "too many requests", so Wikidata, Wikipedia and GitHub were tested on saved examples only.
- It reads the home page, an about page and structured data. Sites that render everything in the browser give little.
- Without an embedding model the search matches words, not meaning.
- `checkAnswer` recognises numbers and source marks. It cannot tell whether a sentence without figures is true.
- Remote OK delivers some posts with broken characters. They are repaired on arrival, and saved ones once at start (40 posts in the test data).

Known limits after V3-M3:
- Role profiles describe the posts CareerOS has saved, not the whole market. Your sources and searches decide what is in them.
- Skills are found by name in the post. A post naming a skill shows demand, not how much of it the job needs.
- Which skills build on or resemble each other comes from a small list written for CareerOS, not from ESCO or O*NET. A full taxonomy import is planned for the PC.
- Listing quality never calls an employer fraudulent. It quotes wording worth checking (payments, chat-only contact, personal email, bank or identity details). None of the 746 saved posts triggers it, so it has been proven on test texts only. It reads English.
- "Last seen open" means a source listed the job then. CareerOS does not open every link.
- "Learn next" gives no course links. Progress is tracked under Learning since V3-M6.
- After an update, jobs scored by older rules are scored again in the background at the first start.

Known limits after V3-M2:
- Companies join to jobs, contacts and applications by name. If a company posts under another name, add it under "Other names".
- A company followed only by board slug can appear in lower case ("gitlab"); rename it on its page.
- Figures such as posts per month count what CareerOS has seen, not the company's full hiring.
- Pay is compared only in the same currency and only when the post states it. CareerOS does not convert currencies. Hourly, daily, weekly and monthly pay is converted to a full-time year.
- The checklist sees required questions only when the form was read from the job board; otherwise it asks you to check them.
- Contacts stay in the `recruiters` collection, so no copy of personal data was made. The planned separate `interactions` collection was not needed: interactions stay inside each contact.

Known limits after V3-M1:
- Skill evidence matches skill names in confirmed text. It shows that the work mentions the skill, not how well you know it, and the period is the length of that work.
- "Last used" and covering work are calculated on read, not stored, so they cannot go out of date.
- Evidence links are stored as given and never opened by CareerOS: it does not check that a page exists or says what you claim.
- The AI version of the Achievement Assistant was tested against a fake provider only. Without a provider it sorts your own sentences by keywords, in English.
- Certifications show as expired. Reminders came with V3-M6.

Known limits after V3-M0:
- Matching reads the new fields, but several templates are still software-oriented. The interview question bank was widened in V3-M6.
- Applications marked applied before V3-M0 have no snapshot: what was sent then cannot be reconstructed.
- Dates and analytics follow your own time zone since V3-M9.
- The Locations editor and the backup scripts were tested in the cloud sandbox, not on the owner's PC.

## Feature matrix

| Area | Status | Notes / doc |
| --- | --- | --- |
| Auth: argon2id, sessions, CSRF, lockout, session revoke | ✅ | |
| MCP access tokens (hashed, scoped, expiring, revocable, allowlist) | ✅ | [MCP_SERVERS.md](MCP_SERVERS.md) |
| Career profile with verification states | ✅ | |
| Resume upload + heuristic extraction (PDF/DOCX) | ✅ | Round trip tested; LLM parsing 🟡 |
| GitHub sync → projects + skills | ✅ tested / 🟡 live | Fake GitHub API in tests; the cloud sandbox cannot reach your repos |
| **Portfolio entries → pull request you approve** | ✅ tested / 🟡 live | [PORTFOLIO.md](PORTFOLIO.md); needs a fine-grained token for your portfolio repo |
| Job sources: Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy, Working Nomads, We Work Remotely | ✅ live | 286 fetched in today's scan |
| The Muse, Bundesagentur | ⛔ from this server | HTTP 403 (bot protection / access refused). Disabled; CareerOS does not bypass it |
| Adzuna, Jooble, Findwork, Reed, USAJobs, Google CSE | 🟡 | Need free keys. These are the main source of Ahmedabad/Gandhinagar on-site jobs |
| ATS boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Personio), RSS, custom pages | ✅ code / 🟡 | Need the companies you choose |
| Dice MCP | ✅ live | Connected; used as a source |
| Indeed MCP, Upwork MCP | 🟡 | OAuth registration verified; needs your sign-in |
| LinkedIn, Naukri, Wellfound | ⛔ | No permitted API or official MCP. Assisted mode: deep links, import, hiring-post parser, drafts, tracking |
| Location tiers v2, separate sections, international onsite off by default | ✅ | |
| De-duplication, deterministic match v2 with explanation | ✅ | |
| Scheduler v2: 08:00 full, hourly incremental until 21:00, cursors, pacing, circuit breaker, daily report | ✅ | BullMQ path tested with real Redis; [AUTOMATION.md](AUTOMATION.md) |
| Accounts & Integrations, three-tier approvals | ✅ | |
| Application Assistant (10 steps, modes A–D, ATS questions, assisted fill on company ATS pages) | ✅ / 🟡 headed browser | [APPLICATION_ASSISTANT.md](APPLICATION_ASSISTANT.md) |
| Message generator: 18 types × 4 versions | ✅ templates / 🟡 LLM | [MESSAGE_GENERATOR.md](MESSAGE_GENERATOR.md) |
| Freelance leads, client projects and invoices | ✅ | [FREELANCE.md](FREELANCE.md) |
| LinkedIn and profile texts, portfolio health | ✅ templates / 🟡 LLM | [PROFILE_TEXTS.md](PROFILE_TEXTS.md) |
| CareerOS MCP servers (6 servers, 46 tools) | ✅ | Live STDIO check against your API |
| Gmail send with approval | ✅ logic / 🟡 live | Needs a Google OAuth client |
| Resume Studio, tracker, contacts and target companies, interview prep, analytics, reports | ✅ | |
| Career AI assistant + RAG | ✅ offline / 🟡 LLM | Needs an OpenRouter key and your yes for private texts |
| Frontend component tests (Vitest + Testing Library) | ✅ | 18 tests |

## Your data in this instance (cloud build database, 2026-12-22)

- **740 jobs:** 47 Remote India, 90 other India (Bangalore, Hyderabad, Gurugram, Pune…), 442 international remote, 32 freelance/contract, and 129 international onsite (that section is hidden by default). **None in Ahmedabad, Gandhinagar or Gujarat yet:** that needs Adzuna/Jooble keys or local company boards.
- **Company boards followed** (all verified live to return open jobs):
  - Greenhouse: Twilio, GitLab, HackerRank, Druva, MongoDB, Razorpay;
  - Lever: Zeta, Hevo Data;
  - Ashby: Supabase, PostHog.

  The first scan of these boards fetched 393 listings: 383 new, 10 duplicates.
- **Profile:**
  - **55 CV items verified at your instruction** (51 skills, 2 projects, 1 experience, 1 education), each checked against the text of your uploaded CV;
  - 4 skills you entered;
  - 4 GitHub-derived projects (Retcom ×3, Users CRUD) left *extracted*, because they are not in your CV and the repositories could not be re-checked from the sandbox.

  Matches were recomputed afterwards.
- **Automation:**
  - full scan at 08:00;
  - incremental scans hourly 09:00–20:00;
  - daily report at 21:00;
  - follow-up reminders 09:45;
  - expiry check 13:30;
  - weekly report on Sundays at 18:20;
  - goals, learning and certificates at 09:15, work week summary on Fridays at 17:05;
  - monthly report on the 1st at 08:25, resume and portfolio check on the 5th at 09:35 (all Asia/Kolkata).
- **MCP:** Dice connected; Indeed and Upwork registered and waiting for your sign-in.
- No applications, recruiters or MCP tokens yet.
- **Matching v3 (fixed 2026-12-22):** role fit now checks engineering specialisations (mobile, security, support, sales/solutions, Salesforce, QA, DevOps/SRE, data/ML, hardware, product management, compliance/consulting). A specialised title counts as your field only if your target titles or skills show that specialisation. The top India matches are now all software-engineering roles.
- **Portfolio target saved:** `ManthanPatel2002/manthan-portfolio`, `content/portfolio.json`, branch `main`, JSON. CareerOS now writes in that file's strict shape; a round trip of the real file is byte-identical and passes the site's own schema. Publishing still needs your fine-grained GitHub token.

## Known limitations

- Heuristic resume parsing is approximate. Verify every extracted item; an LLM improves parsing.
- No MFA yet, and rate limiting is per node (300 requests/min per IP; 5 failed logins lock an account for 15 min).
- Behind an HTTP proxy, start Node with `NODE_USE_ENV_PROXY=1` and `NODE_EXTRA_CA_CERTS`.
- The repository is public. Docs and screenshots use fixture accounts, but `docs/PLAN.md` describes your career history.
