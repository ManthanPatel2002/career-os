# CareerOS v2 plan: worldwide discovery, MCP, accounts and the apply/message/email workflow

_Status: **proposal, waiting for your approval.** Nothing in this document has been built yet._
_Date: 2026-12-21. Builds on CareerOS v1 (already on `main`: 23 pages, 73 passing tests, 5 live job sources)._

---

## 1. What you asked for, in one paragraph

One application where jobs arrive automatically from **every source that can legitimately supply them, worldwide**, sorted by your location priorities. Each job is matched against your verified profile. From the job itself you can **apply, email and message**, using whatever channel that provider genuinely supports. Everything is tracked in one place: applications, recruiters, follow-ups, interviews. External services (job boards, Gmail, GitHub, MCP servers) are connected and managed from one dashboard.

## 2. The honest constraint that shapes the whole design

The big platforms do **not** let third-party apps apply or send messages for a job seeker. This is what I verified on 2026-12-21:

| Platform | Search jobs | Read details | Apply from CareerOS | Message recruiters | What exists |
| --- | --- | --- | --- | --- | --- |
| **LinkedIn** | No official API | No | No | No | No job-seeker API or official MCP. Apply/Messaging APIs are limited to approved ATS/sales partners. Community "LinkedIn MCP" servers drive your logged-in session with a session cookie or a headless browser, which breaks LinkedIn's User Agreement §8.2 and gets accounts restricted. **Not used.** Your account's "LinkedIn Hiring Pro" connector only posts jobs as an employer. |
| **Naukri** | No official API | No | No | No | No public API or MCP. Its own API is protected by browser tokens and reCAPTCHA. Third-party "Naukri MCP" servers are scrapers. **Not used.** |
| **Indeed** | ✅ Official MCP (beta, OAuth) | ✅ | No (the MCP returns the apply URL) | No | `search_jobs`, `get_job_details` at `mcp.indeed.com/claude/mcp`. Whether a non-Claude client may use it is the **first spike in M3**. Indeed's ATS APIs are employer-side. |
| **Dice** (tech, mostly US) | ✅ Official MCP, no sign-in | ✅ | No | No | `https://mcp.dice.com/mcp`, Streamable HTTP, launched Jan 2026 |
| **ZipRecruiter** (US/CA) | ✅ Official MCP, no sign-in | ✅ | Spike: its listing says "apply without leaving Claude" | No | Capabilities are confirmed in M3 before anything is claimed |
| **Upwork** (freelance) | ✅ Official MCP (OAuth) | ✅ | Spike: proposal drafts/submission may be supported | Spike | 46 tools, including `find_jobs` and `confirm_draft`. Only verified tools are enabled, and every send needs your approval |
| **Greenhouse / Lever / Ashby boards** | ✅ Public APIs | ✅ incl. application questions | No: applying needs the **employer's** API key | No | Read the form questions, pre-answer them, and open the hosted form for you |
| **Company career pages** | ✅ schema.org `JobPosting`, robots.txt respected | ✅ | Assisted only | Via email if published | |
| **Any job with a published email** | – | – | ✅ **Apply by email through Gmail**, after approval | ✅ email | This is the one universal "send" channel that is fully legitimate |

**So "apply, send email and send message in all of them" becomes three channels, each truthful about what it does:**

1. **Send through an official channel when one exists:** Gmail for email applications and recruiter emails, and any MCP or API tool that is verified to submit (for example Upwork proposals, if the spike confirms it). Always preview, then your explicit approval, then the audit log.
2. **Assisted apply:** CareerOS opens the original application page in **your own visible browser**, next to a side panel with the tailored resume, cover letter and ready-to-copy answers to that job's questions. On company ATS forms (Greenhouse, Lever, Ashby, Workable), an optional **"Fill form" button** pre-fills fields in that visible browser. **You** review and click Submit. This is never done on LinkedIn, Naukri or Indeed pages, whose terms forbid automation.
3. **Prepared message:** LinkedIn notes, InMails and Naukri messages are written per job and per recruiter within each platform's limits. Copy-and-open puts the text on your clipboard and opens the recruiter's profile; you click Send. CareerOS then records it.

Nothing is marked *Applied* or *Sent* until the API confirms it or you confirm it.

## 3. Worldwide, dynamic job discovery

### 3.1 Sources (all free unless noted; each one is verified live before it is called "connected")

| Region | Sources |
| --- | --- |
| Worldwide aggregators | **Adzuna** (~20 countries incl. India, free key), **Jooble** (~70 countries, free key), **Indeed MCP**, Google Programmable Search over career sites (free key) |
| Remote, worldwide | Remotive ✅, Arbeitnow ✅, Remote OK ✅, Himalayas ✅, Jobicy ✅ (already live), We Work Remotely RSS, Working Nomads, HN "Who is hiring" |
| Tech-focused | **Dice MCP**, Findwork.dev (free key), The Muse API |
| Country-specific public APIs | USAJobs (US, free key), Reed (UK, free key), Bundesagentur für Arbeit (Germany, public) — each added only after its terms are checked |
| Company ATS boards (any country) | Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Personio. **Auto-discovered:** when any source shows a company using one of these boards, CareerOS offers to follow that company's board |
| Freelance and contract | **Upwork MCP**, Freelancer.com public API (spike), RSS freelance feeds, HN "Freelancer? Seeking freelancer?", startup posts |
| India local (Ahmedabad, Gandhinagar, Gujarat) | Adzuna India, Jooble India, followed company boards, career pages of Ahmedabad/GIFT City companies you pick, pasted LinkedIn/Naukri posts |
| **Your own** | Add any **RSS/Atom/JSON feed**, any **company careers URL**, or any **MCP server** from the UI. CareerOS maps its fields, and it becomes a source like the built-in ones |

"Dynamic" means sources are data, not code. Each one is a registered adapter (built-in, feed, career page or MCP tool) with its own credentials, rate limits, enabled locations, health and run history. You can add, test, enable and disable sources without a release.

### 3.2 Location priorities (changed to your new order)

1 Ahmedabad → 2 Gandhinagar → 3 other Gujarat → **4 Remote India → 5 other India** → 6 international remote → 7 freelance/contract. Optional, off by default: **8 international onsite** (relocation or visa sponsorship mentioned).

A job is **remote** only when the source sets an explicit remote flag or the description states it. A missing location is never treated as remote. You can also set countries, a radius around a city (where the source supports it), and time zones you accept for remote roles.

### 3.3 Schedule (Asia/Kolkata, all configurable)

- **08:00 full scan**, in 22 steps as specified: profile, then every source × every category, then normalise, de-duplicate, verify, match, recommend, notify.
- **08:00–21:00 incremental scans** every N minutes, with a separate interval per source within its rate limits. These scans use conditional requests and `since` cursors, skip unchanged jobs, and re-match only when a description changes.
- **21:00 daily report.** Every run records an execution ID, scheduled and actual start, sources, successes, failures, retries and errors, and the next run. A run where all providers failed is reported as **failed**, never as a success. Per-source circuit breakers apply.
- **Missed runs** are recorded when the machine was off, and caught up according to your policy.

## 4. MCP as a first-class part of CareerOS

### 4.1 `packages/mcp-client`: the MCP Client Manager (official TypeScript SDK)

- Transports: **Streamable HTTP** for remote servers (Dice, Indeed, Upwork, ZipRecruiter) and **STDIO** for trusted local servers (your own, or CareerOS's).
- Lifecycle: register, connect, OAuth 2.1 with PKCE (tokens encrypted), discover tools, resources and prompts, inspect schemas, call with timeout and retry, validate results with zod, health check, reconnect, disconnect.
- **Trust and permissions:** each server has a trust level (official / verified third-party / untrusted). Each tool has an allow/deny switch and a **permission tier** (read / prepare / external action). External-action tools always pass through the approval service. Untrusted servers are never auto-connected.
- Every call is logged to `mcp_execution_logs` with server, tool, redacted arguments, duration, result size and outcome. Tokens never appear in logs, prompts or the browser.
- All tool output is treated as **untrusted data**: it is wrapped, scanned for injection, and can never trigger an action on its own.

### 4.2 `packages/mcp-servers`: CareerOS's own MCP servers

These are exposed over STDIO and Streamable HTTP (local only, token-protected), so **Claude Desktop, Claude Code or any MCP client can drive CareerOS**:

- `careeros-jobs`: `search_jobs`, `search_jobs_by_location`, `search_remote_jobs`, `search_freelance_projects`, `get_job_details`, `import_job_url`, `verify_job_status`
- `careeros-profile`: `get_career_profile`, `get_verified_skills`, `get_experience`, `get_projects`, `get_github_projects`, `get_resume`
- `careeros-match`: `calculate_job_match`, `explain_job_match`, `identify_skill_gaps`, `recommend_resume_version`
- `careeros-apply`: `create_application`, `prepare_application`, `validate_application`, `check_application_capability`, `generate_tailored_resume`, `generate_cover_letter`, `generate_application_answers`, `open_external_application`, `get_application_status`, `update_application_status`
- `careeros-outreach`: `draft_recruiter_message`, `draft_connection_note`, `draft_follow_up`, `create_email_draft`, `send_approved_email` (works only with an approval token you issued in the UI)
- `careeros-notify`: `create_notification`, `schedule_follow_up`, `generate_daily_report`

`submit_application_if_authorized` exists only as a router over verified official channels. It returns "not available, use assisted apply" otherwise, and never invents an endpoint.

### 4.3 MCP Manager page

Shows every server: transport, trust, auth status, tools with their schemas, per-tool switches and tiers, last success, last error, rate-limit information and execution history. Actions: add, connect, test, refresh tools, disconnect, remove.

## 5. Accounts & Integrations page

One page for **LinkedIn, Naukri, Indeed, Wellfound, Upwork, GitHub, portfolio, Gmail (plus generic SMTP/IMAP-less send), Google Calendar (optional), MCP servers and job APIs**. Each card shows: connected or not, account identifier where it is safe to show, granted scopes, *what CareerOS can actually do with it* (from the capability matrix), health, last sync, token expiry, Reconnect and **Revoke**.

LinkedIn and Naukri cards say plainly **"No official access: assisted mode"** and show your saved searches, imported posts and tracked applications. Passwords are never stored; only OAuth tokens or API keys, encrypted.

## 6. The Apply workflow (Application Assistant)

Ten steps, as you specified:

1. Refresh the job and check that it is still open.
2. Profile vs. job evidence.
3. Recommendation (**Excellent / Strong / Possible / Low / Not recommended**, from deterministic score bands) with reasons, risks and what to highlight.
4. Choose or tailor the resume, with a diff against the original.
5. Documents: cover letter, introduction, project and skills summaries, answers to the job's real form questions (read from the ATS when available), salary and notice-period answers only from what you have verified.
6. Message for that source.
7. Validation: required fields, unsupported claims, duplicate applications across platforms, job still open.
8. **Method chosen automatically by capability:** A official API → B verified MCP tool → C assisted browser → D manual link. CareerOS shows why that method was chosen.
9. Confirmation screen: platform, company, role, destination, every file and answer being shared. Then you approve.
10. Record: the API or your confirmation, reference number, documents used, follow-up scheduled.

## 7. Message generator (types A–H)

LinkedIn recruiter message, connection note (≤300 characters), hiring-manager message, founder/startup note, freelance proposal, recruiter email (subject + body + verified links + attachment suggestion), follow-up based on the thread history, and a job-specific message. Each comes in **recommended / formal / concise** variants, with "why this fits". Actions: Copy · Edit · Save draft · Send (only where a real send channel exists). No invented names, emails or achievements; recipients come only from data you entered or a public source you can see.

## 8. Other additions

- **Freelance pipeline** with its own statuses (Discovered → Interested → Proposal preparing/ready/sent → Discussion → Negotiation → Won/Lost/Archived), budgets, durations and deadlines.
- **Job cards** with all 11 actions working: View, Apply, Analyze, Generate resume, Generate cover letter, Draft recruiter message, Draft email, Save, Reject, Shortlist.
- **Navigation of 27 items** as listed: Remote India and Other India split, plus Startup opportunities, Application Assistant, GitHub (separate from Portfolio), MCP Manager, and Accounts & Integrations.
- **Portfolio:** project descriptions generated from repositories, then a review and publish workflow. Publishing to your portfolio repo happens only as a **pull request you approve**.
- **Central approval service** with three tiers (read / prepare / external) that every module and MCP tool goes through. The AI can never approve its own action.
- **New collections:** `connected_accounts`, `mcp_servers`, `mcp_tools`, `mcp_execution_logs`, `integration_permissions`, `portfolio_items`, `freelance_proposals`, and `source_cursors` (for incremental scans).

## 9. Milestones (each ends with tests, docs and a report)

| # | Milestone | Main output |
| --- | --- | --- |
| M0 | Machine and baseline | Inspect your Ubuntu machine (see §11), keep v1 green |
| M1 | Restructure | `packages/integrations`, `packages/mcp-client`, `packages/mcp-servers`, `packages/config`; source registry as data |
| M2 | Location model v2 | New tier order, countries, radius, international onsite toggle, Remote India / Other India / Startup sections |
| M3 | **MCP client + MCP Manager** | Connect Dice (no auth), then spikes for Indeed, Upwork and ZipRecruiter OAuth from a non-Claude client; tool permissions; logs |
| M4 | **Worldwide sources** | Adzuna, Jooble, Muse, Findwork, WWR, USAJobs, Reed, BA; ATS boards; auto-discovery of company boards; custom feeds and career pages |
| M5 | Scheduler v2 | 08:00 full scan, incremental scans until 21:00, cursors, circuit breakers, per-source limits, daily report |
| M6 | Accounts & Integrations + approval service | Capability matrix in the UI, revoke, three-tier approvals |
| M7 | Application Assistant | 10-step wizard, modes A–D, ATS question import, assisted browser panel |
| M8 | Message generator | Types A–H × 3 variants, copy-and-open, Gmail send with approval |
| M9 | Freelance pipeline | Upwork MCP (verified tools only), proposals |
| M10 | CareerOS MCP servers | 6 servers, usable from Claude Desktop and Claude Code |
| M11 | Portfolio publish via PR, GitHub page | |
| M12 | Hardening | Frontend component tests (Vitest + Testing Library), the 22-step E2E list (mocked where marked, live where credentials exist), security review, docs (`MCP_ARCHITECTURE`, `MCP_INTEGRATIONS`, `AUTOMATION` + updates) |

## 10. What I need from you (only when that milestone arrives)

| Item | Why | Cost |
| --- | --- | --- |
| Adzuna app ID + key, Jooble key | India and worldwide coverage | Free |
| Indeed / Upwork sign-in (OAuth) | Only if the M3 spike shows a non-Claude client may connect | Free |
| Google OAuth client (Gmail) | Sending approved emails | Free |
| GitHub token (optional) | Private repos, portfolio PRs | Free |
| Optional: USAJobs, Reed, Findwork keys | Country coverage | Free |
| Ollama on your machine | Private AI drafting | Free |

## 11. Where it runs

Your Ubuntu machine is **not connected to this session** (no Remote Control folder is shared), so I cannot inspect its RAM, GPU or Ollama yet. Two options:

- **A (recommended):** in the Claude desktop app on your Ubuntu machine, open Settings → Claude Code → Remote Control and share a folder. I then inspect it in M0, install and run CareerOS there, and the assisted-browser features use your real browser.
- **B:** I keep building and testing here in the cloud and push to GitHub; you run it locally with `docs/LOCAL_SETUP.md`. Assisted-browser apply can only be tested headless here.

## 12. Decisions for you

1. Approve this plan (or tell me what to change).
2. Include **international onsite** jobs (relocation/visa) as priority 8? Default: off.
3. Assisted "Fill form" on company ATS pages (you still click Submit): on or off? Default: on, never on LinkedIn, Naukri or Indeed.
4. Option A or B in §11.
5. The repo `ManthanPatel2002/career-os` is **public** and contains your name and career history in `docs/PLAN.md` and the screenshots. Keep it public, or make it private?

## Sources checked for §2

- Indeed MCP: https://docs.indeed.com/mcp
- Dice MCP: https://www.dice.com/about/mcp · https://www.dice.com/career-advice/how-to-connect-the-dice-mcp-server-to-your-ai-assistant
- Greenhouse Job Board API (application POST needs the employer's key): https://developers.greenhouse.io/job-board.html
- LinkedIn: no official job-seeker MCP or API found; community servers use session cookies or browser automation (e.g. https://mcp.so/server/linkedin-mcp)
- Naukri: no official API found; third-party servers are scrapers (e.g. https://brightdata.com/ai/mcp-server/naukri.md)
- Upwork, ZipRecruiter, Dice, Indeed connector listings: Claude connector directory, checked 2026-12-21
