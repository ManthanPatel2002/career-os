# CareerOS v3: report by phase

_2026-12-22, branch `feature/careeros-v3`. The phases P0–P5 are those of the v3 master prompt; the milestones are in [IMPROVEMENT_ROADMAP.md](IMPROVEMENT_ROADMAP.md). Tests by suite and kind: [TEST_REPORT.md](TEST_REPORT.md). Limits per milestone: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)._

## In numbers

| | Before v3 | Now |
| --- | --- | --- |
| Automated tests, all passing | 170 | 502 |
| Database collections | 38 | 51 |
| Agents | 10, chosen by word rules | 20, with fixed tools, three permission levels and an activity log |
| CareerOS MCP tools | 36 | 46 |
| Kinds of message | 8 | 15 |
| Automation tasks | 8 | 12 |

Nothing was removed. Every earlier page address still works.

## P0: foundation (V3-M0)

- **Already present:** sign-in with argon2id, sessions, CSRF protection, encrypted secrets, approvals, matching, tracker, 170 tests.
- **Missing:** places and career field were fixed to one person. What was sent with an application was not kept. Backups left out uploaded files.
- **Improved:** the audit, feature matrix, gap analysis and roadmap came first. Partial updates no longer reset other fields (found in V3-M2).
- **Business logic:** home country and up to three areas of your own; 13 career fields; 128 skills, technical and not; a frozen copy of each submission; outcomes; no submission date without your confirmation.
- **Database:** `application_versions`; location preferences and outcomes on existing records, moved over once per user.
- **API:** location settings, application versions.
- **Agents, MCP tools:** the location tool follows your own areas.
- **Integrations tested:** backup and restore with throwaway containers.
- **Known issues:** applications from before this have no copy of what was sent.

## P1: professional intelligence (V3-M1, M2, M3)

- **Already present:** profile with confirmed facts, resume studio, job sources, matching, tracker, recruiters.
- **Missing:** achievements with proof, skill evidence, contacts other than recruiters, target companies, a view of what roles ask for, rates that say how many cases they rest on.
- **Improved:** recruiters became contacts of nine kinds, with `/recruiters` kept as a view. Pay is its own match factor. Role fit no longer reads "business development" as software. Navigation has ten workspaces that fold.
- **Business logic:** a number in an achievement needs a proof or a stated basis; skills count as shown only by confirmed work; nine company stages, suggested but never moved for you; a ten-point checklist before you apply; role demand counted per employer; seven listing signals that quote the post and never call an employer fraudulent; ranges on rates and none below 10 applications.
- **Database:** `achievements`, `companies`; new fields on documents, skills, certificates and contacts.
- **API:** `/evidence`, `/companies`, `/contacts`, `/skill-intelligence`, job insights, document versions.
- **Agents:** evidence, job intelligence and contacts are new. **MCP tools:** contacts and location tools adjusted, none added.
- **Integrations tested:** ten company boards live (393 listings).
- **Known issues:** companies join to jobs by name. Relations between skills come from a small list written for CareerOS.
- **Blocked by:** ESCO and O*NET cannot be reached from the cloud; the import is planned for your PC.

## P2: AI and automation (V3-M4, M5, M9)

- **Already present:** an assistant with word-based routing, search over your own records, six MCP servers, schedules, an application assistant, eight kinds of message.
- **Missing:** agents with defined tools and limits, a record of what they did, company research, messages built from interview and contact records, one history of communication, run history with details, your own time zone.
- **Improved:** the smallest set of agents answers a question; a model routes only when rules cannot decide; answers are checked for sources and figures that do not exist.
- **Business logic:** three tool levels (look up, draft, needs your approval); company findings are kept or dismissed by you; a message names what is missing instead of guessing; approvals list attachments; a monthly report once per month; resume and portfolio notices only when something changed; changing the time zone keeps every schedule at its clock time.
- **Database:** `agent_runs`; company findings; links from messages to interviews; time zone and monthly reports.
- **API:** agent activity, company research, `/communications`, `/dashboard/briefing`, `/automation/time-zone`.
- **Agents:** all rebuilt on one catalogue. Company research, communication and MCP are new. **MCP tools:** `draft_message`, `get_daily_briefing`, `get_career_report`.
- **Integrations tested:** live: six job boards, Dice MCP, a Greenhouse board and one company website. With fakes: Gmail, all AI providers, Wikidata, Wikipedia, GitHub.
- **Known issues:** without an embedding model, search matches words and not meaning.
- **Blocked by:** a Google sign-in for Gmail; Ollama or an AI key; your sign-in for Indeed and Upwork; free keys for Adzuna, Jooble and others.

## P3: career growth (V3-M6, M7)

- **Already present:** interview preparation with a question list, mostly for software work.
- **Missing:** goals, development plans, learning, certificate reminders, mock interviews, work journal, meetings, reviews, promotion.
- **Business logic:** a skill goal counts only when work or a certificate shows it; plans come from saved posts and your records, without course suggestions; spaced revision; a four-point rubric that says nothing about being hired; sensitive journal entries stay out of search, AI and drafts; every review point names its record; no promotion score.
- **Database:** `goals`, `learning_items`, `journal_entries`, `meeting_notes`, `review_drafts`, `promotion_cases`.
- **API:** `/growth`, `/journal`, meetings, reviews, promotion, interview rounds.
- **Agents:** growth and journal are new; the interview agent no longer assumes software work. **MCP tools:** `get_career_goals`, `get_development_plan`, `add_journal_entry`, `add_meeting_note`. No tool can read the journal.
- **Integrations tested:** none are needed. AI feedback was tested with a fake provider.
- **Known issues:** wording checks read English. Links to official documentation were not opened from the cloud. No voice.

## P4: professional business (V3-M8, with companies from M2 and M4)

- **Already present:** freelance leads and proposals, portfolio pull requests that you approve.
- **Missing:** clients, projects, scope, hours, invoices, texts for LinkedIn and biographies, case studies, a portfolio check.
- **Business logic:** a brief is read in the client's own words; scope with recorded agreement and kept versions; part payments; profit per currency, never converted; texts only from confirmed records, copied by you and never posted; seven checks on how a project is presented.
- **Database:** `client_projects`, `invoices`, `presence_texts`.
- **API:** `/freelance/projects`, `/freelance/invoices`, `/presence`, `/portfolio/health`.
- **Agents:** freelance and portfolio are new. **MCP tools:** `get_portfolio_health`, `draft_profile_text`, `log_project_time`.
- **Integrations tested:** GitHub with a fake only.
- **Known issues:** one tax rate per invoice, no credit notes. Invoices are records, not legal or tax advice.
- **Blocked by:** a GitHub token for your portfolio repository.

## P5: advanced intelligence (V3-M3, M6, M9)

- **Already present:** a funnel and simple counts.
- **Missing:** trends, comparison between groups, growth and freelance figures, monthly reports.
- **Improved:** each chart can be read as a table; weeks start on Monday in your time zone; pages fit a phone.
- **Business logic:** answers by source, place, score and resume with ranges and a plain sentence on whether a difference means anything; what the numbers miss; jobs per target role; skills confirmed over time; companies suggested from open roles that fit; for a change of career, a gap view and plan for any role, showing what carries over.
- **Database:** indexes for jobs and applications by date.
- **API:** `/analytics/growth`, `/analytics/freelance`, monthly reports.
- **Agents:** fixed test cases for routing and answer checks run with every build. **MCP tools:** listed under P2.
- **Known issues:** the figures describe your own records, not the whole job market. Agents were not evaluated with a real model.
- **Blocked by:** an AI provider.

## Definition of done

All 28 points of the master prompt have a working page and a test. These need something from you before they work outside the tests:

| Point | Needs |
| --- | --- |
| 14 Apply through authorised workflows | You submit. No job board offers a verified channel for it |
| 16 Professional communications | Google sign-in, to send by Gmail |
| 18 GitHub and portfolio | A GitHub token for your repositories |
| 25 External integrations | Sign-in at Indeed and Upwork |
| 28 Local use | Update your PC to this version after your review |
