# CareerOS redesign: final report

Date: 2026-12-23. Branch: `feature/ui-redesign`. Plan: [REDESIGN_PLAN.md](REDESIGN_PLAN.md). Test details: [TEST_REPORT.md](TEST_REPORT.md).

## 1. Result

| Question | Answer |
| --- | --- |
| Are all 37 screens built and connected to the backend? | Yes |
| Do they show sample data? | No. Real records, or a clear empty state |
| Automated tests | 869 of 869 pass, 138 of them in a real browser |
| Update from version 2 or 3 to the redesign | Rehearsed in Docker: no record lost, still signed in, going back works |
| Tested with your own account on your PC | Yes, on 2026-12-23, as far as possible without connected services. No record lost. See section 8 |
| Tested with real Gmail, GitHub, Indeed, Upwork, Claude or Ollama accounts | **Not yet.** They need your sign-in or key. Until then they were tested with fakes |

Words used below:

- **Passed**: tested in a real browser against the real API and a real database, in the cloud test machine.
- **Passed with a fake**: the outside service was replaced by a stand-in. This shows how CareerOS behaves, not that the service works.

## 2. The 37 screens

Each screen was also compared with its design picture, opened on a phone width of 390 pixels, checked with the keyboard, and checked by the accessibility tool axe (no finding).

| # | Screen | Address | Result | What it needs from you to do everything |
| --- | --- | --- | --- | --- |
| 01 | Today | `/dashboard` | Passed | |
| 02 | Job research | `/jobs` | Passed with a fake job board; the public boards were read live in version 3 | Free keys for Adzuna and Jooble |
| 03 | Job detail | `/job/…` | Passed | |
| 04 | Apply composer | `/apply/…` | Passed; email with a fake Gmail | Gmail |
| 05 | Freelance leads | `/jobs/freelance` | Passed | Upwork sign-in for its search |
| 06 | Pipeline | `/applications` | Passed | |
| 07 | Outreach inbox | `/inbox` | Passed; reading answers with a fake Gmail | Gmail, and the switch for reading |
| 08 | Message templates | `/templates` | Passed | |
| 09 | Career profile | `/profile` | Passed | |
| 10 | Resume studio | `/resume-studio` | Passed | |
| 11 | Portfolio & GitHub | `/portfolio` | Passed with a fake GitHub | GitHub token |
| 12 | Insights | `/analytics` | Passed | |
| 13 | Automation | `/automation` | Passed | Gmail for the daily email |
| 14 | Accounts & capabilities | `/accounts` | Passed with fakes | The sign-ins themselves |
| 15 | First-time setup | `/onboarding` | Passed; accounts step with fakes | |
| 16 | Career timeline | `/timeline` | Passed | |
| 17 | Skills & gaps | `/skills` | Passed | |
| 18 | Evidence vault | `/evidence` | Passed | |
| 19 | Record an achievement | `/evidence/new` | Passed | |
| 20 | Goals & plans | `/goals` | Passed | |
| 21 | Work journal | `/journal` | Passed | |
| 22 | Review & promotion | `/reviews` | Passed | |
| 23 | Target companies | `/companies` | Passed | |
| 24 | Company research | `/companies/…` | Passed with saved example pages | |
| 25 | Contacts | `/contacts` | Passed | |
| 26 | Freelance work | `/freelance` | Passed; email with a fake Gmail | Gmail |
| 27 | Notifications | `/notifications` | Passed | |
| 28 | Learning & certifications | `/learning` | Passed | |
| 29 | Interview coach | `/interviews` | Passed; voice with a fake recogniser | A microphone, in Chrome or Edge |
| 30 | Personal brand | `/brand` | Passed with a fake GitHub | |
| 31 | Document vault | `/documents` | Passed | |
| 32 | AI assistant | `/assistant` | Passed with rules and with a fake model | Claude API key or Ollama |
| 33 | Approvals | `/approvals` | Passed | |
| 34 | Agent activity | `/agents` | Passed | |
| 35 | MCP manager | `/mcp` | Passed with a real MCP server that has made-up tools | Indeed and Upwork sign-in |
| 36 | Career reports | `/reports` | Passed | |
| 37 | Settings | `/settings` | Passed, with backup, restore and delete | |

Pages without a place of their own in the design (matches, location lists, message generator, email centre, GitHub, job sources) still work and have the new look.

## 3. The main scenarios, in both directions

A change on the screen reaches the database and the other pages. A change by a scan, a planned task or a connected program appears on the screen.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | New account: setup, resume, first scan, first match | Passed |
| 2 | Job found, resume, applied by email, LinkedIn and portal, interview, offer, rejection | Passed |
| 3 | Email approved, rejected, edited, planned, missed because the computer was off | Passed with a fake Gmail |
| 4 | Freelance post, proposal, project, hours, invoice, payment | Passed |
| 5 | Achievement without and with proof, in a resume, in a review | Passed |
| 6 | Goal, plan, learning, certificate, skill confirmed | Passed |
| 7 | Service missing, sign-in ended, job board down, no AI | Passed |
| 8 | Backup, delete, restore: the same records | Passed; backup and restore also inside Docker |
| 9 | A second account sees nothing of the first | Passed |
| 10 | Double clicks, two tabs, server stopped while typing, hostile and very long text, empty lists | Passed |

## 4. Faults found and fixed in the last test round

| Fault | Now |
| --- | --- |
| An alert about a match opened a page that does not exist | Opens the job. A test checks every link the server makes |
| "Approve" could be pressed before the email was on the screen; it counted, but nothing was sent | The button waits for the content |
| An approved email that could not leave had no way to go on | It says so, and *Prepare again* works |
| "Run scan" said only "server error" when every job board was down | It names the boards |
| One post found by two search words was counted twice | Counted once |
| Discover hid a match that an alert had just announced | It shows it |
| A second tab kept old data; a reload could wipe unsaved text | Pages read again when you come back; your text stays |
| When the server stopped, a page lost its content | The page stays and says that it may be old |
| One very long word made eight pages wider than a phone | It breaks |
| Lists with equal numbers changed their order on every visit | The order is fixed |

## 5. The update, rehearsed

Done in Docker with the same setup as on your PC, once from version 3 and once directly from version 2:

- Records before and after: none lost. From version 2, four new automatic tasks are added to the list. Session, settings, switched-off tasks and uploaded files: kept.
- 40 pages opened with that account: no crash, no failed request.
- From version 3 also tested: scan through the separate worker, PDF and Word export, backup, check and restore: work.
- Going back to the old version from the backup: the same counts as before.
- The backup script of version 2 leaves out uploaded files. The backup must be made with the new script; the steps for the PC do that.
- Memory of all five parts together: about 520 MB when idle.

With 3,000 jobs, 300 applications and 500 contacts a page takes 0.33 s in the middle and 1.5 s at most on the test machine. Your PC will differ.

## 6. What works differently from the picture

These points were in the plan you approved:

- LinkedIn, Naukri and Indeed are not controlled by CareerOS. It prepares and copies the text and opens the page; you send and confirm.
- "Keyword match" instead of an ATS score. Percentages appear from ten cases on; below that you see plain counts.
- Google Calendar is not connected. Interviews can be downloaded as a calendar file.
- Reading answers from Gmail is off until you switch it on. Google's permission covers the whole mailbox; CareerOS asks only for messages of your contacts and of conversations started here.
- A planned email leaves only while CareerOS runs. If it was off, you are asked again.
- Texts by a real AI service could not be judged yet. Without AI, CareerOS uses rules and templates.

The complete list of limits is in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## 7. What is left

| # | Step | Who |
| --- | --- | --- |
| 1 | Update the PC | Done on 2026-12-23, section 8 |
| 2 | Test with your account | Done on 2026-12-23, section 8. Open: what needs a connected service or a job source |
| 3 | Switch on job sources: *Automation*, then *Job sources*. None is on, so a scan finds nothing | You |
| 4 | Set your own target roles and places, and fill in the career profile | You, under *Career profile* |
| 5 | Sign in to Gmail, Indeed and Upwork; add keys for GitHub, Adzuna, Jooble and AI | You, in CareerOS under *Accounts* and *Settings*. Gmail first needs a Google client ID and secret, see [INTEGRATIONS.md](INTEGRATIONS.md) |
| 6 | Your final review, then the branch goes into `main` | You decide |

## 8. Tested on the owner's PC

Date: 2026-12-23. In a visible browser, with the owner's own account; the owner signed in personally. All test records were named `TEST` and are removed. Nothing was sent to anyone.

### The update

| Step | Result |
| --- | --- |
| Start | Commit `d3257a1`, 13 commits before version 3. So the PC went to version 3 first, then to the redesign |
| Backup | Two: before version 3 and before the redesign. Both archives are readable |
| Records after version 3 | None lost. 4 automatic tasks added, as expected (6 to 10) |
| Records after the redesign | None lost, no count changed. Only new empty collections |
| Start of API and worker | Healthy, no error in the logs |
| Going back | Not needed, so not tried on the PC |

### The 37 screens

Each screen was opened at 1440 and 390 pixels wide. None had an error or a failed request, and none was wider than the phone. This account has few records, so most pages first showed their empty state. No invented data was seen. "Also used" means that `TEST` records were made or changed there.

| # | Screen | Result here |
| --- | --- | --- |
| 01 | Today | Passed, also used |
| 02 | Job research | Passed with a job entered by hand. Real listings: not testable, no job source is on |
| 03 | Job detail | Passed, also used |
| 04 | Apply composer | Passed for the way over a portal, computer width only. Email: not testable without Gmail |
| 05 | Freelance leads | Passed, also used (pasted post) |
| 06 | Pipeline | Passed, also used |
| 07 | Outreach inbox | Page passed. Messages: not testable without Gmail |
| 08 | Message templates | Passed, also used |
| 09 | Career profile | Passed; shows a role added on the timeline |
| 10 | Resume studio | Passed; a resume for a `TEST` job was made and approved |
| 11 | Portfolio & GitHub | Page passed. Projects: not testable without GitHub |
| 12 | Insights | Passed, also used |
| 13 | Automation | Page passed. No setting was changed |
| 14 | Accounts & capabilities | Passed; says honestly what is not connected |
| 15 | First-time setup | Page passed. Not run, because the account is already set up |
| 16 | Career timeline | Passed, also used |
| 17 | Skills & gaps | Passed, also used. Gaps: not testable without saved job posts |
| 18 | Evidence vault | Passed, also used |
| 19 | Record an achievement | Passed, also used |
| 20 | Goals & plans | Passed, also used |
| 21 | Work journal | Passed, also used |
| 22 | Review & promotion | Passed, also used |
| 23 | Target companies | Passed, also used |
| 24 | Company research | Passed with a note of your own. Reading public pages: not run here |
| 25 | Contacts | Passed, also used |
| 26 | Freelance work | Failed and fixed: see below |
| 27 | Notifications | Passed. One alert written by the old version shows a raw time; new ones do not |
| 28 | Learning & certifications | Passed, also used. Certificates: not run here |
| 29 | Interview coach | Passed, also used. Voice: not tested |
| 30 | Personal brand | Page passed. Writing a text: not run here |
| 31 | Document vault | Passed, also used |
| 32 | AI assistant | Passed with rules. No AI service is connected |
| 33 | Approvals | Page passed. A real approval: not testable without a connected service |
| 34 | Agent activity | Page passed |
| 35 | MCP manager | Page passed. No server is added |
| 36 | Career reports | Passed, also used |
| 37 | Settings | Page passed. No setting was changed |

### The scenarios of section 3

| # | Result here |
| --- | --- |
| 1 | Not testable: new accounts are switched off on this PC, and the owner's account is already set up |
| 2 | Passed: job, resume, applied over a portal, interview, offer, and a rejection. By email: no Gmail. The LinkedIn way: not run |
| 3 | Not testable: Gmail is not connected. Checked: the page says so, and offers no button to send |
| 4 | Passed: post, proposal, project, hours, invoice, part payment |
| 5 | Passed: a figure without proof is kept out, a linked page counts as proof, a journal entry reaches the review with its source |
| 6 | Partly passed: goal, learning, logged time; finished learning is not counted as proof. Certificate and confirmed skill: not run |
| 7 | Partly passed: missing services are named, and it works without AI. An ended sign-in and a job board that is down: not testable, nothing is connected |
| 8 | Not run in the app on purpose, to protect the real records. The backup script worked twice |
| 9 | Not testable: it needs a second account |
| 10 | Passed: double click, two tabs, server out of reach while typing (requests blocked in the browser, the server itself kept running), hostile and long text, empty lists |

Both directions: a change on one page appeared on the others (job, application, interview, project). A real scan, started on *Today*, ran in the separate worker and appeared on *Today* and *Job research*. It checked 0 postings, because no source is on. That a scan brings new jobs to the screen is therefore not shown here.

### Services

| Service | What the page says | Where to enter it |
| --- | --- | --- |
| Gmail | Not set up | Google client ID and secret in the configuration, then *Accounts* |
| GitHub | Not connected | *Accounts* |
| Indeed, Upwork | Not connected | *Accounts* |
| Adzuna, Jooble | Not set up | *Accounts*, with a free key |
| Claude | None set up; CareerOS uses rules and templates | *Settings*, AI services |
| Ollama | Not connected, although its container runs | *Settings*, AI services |

### Fault found and fixed

| Fault | Now |
| --- | --- |
| A proposal saved with a price but no currency said "not set", as if the price was lost | It shows the number and "no currency chosen". Covered by a test |

The fixed web part runs on the PC. The fix was checked by the automated test, not again on the signed-in page. All 33 component tests of the web part pass. The large browser tests were not repeated on the PC.

One warning for the next update: the first rebuild of the web part met very slow downloads and filled the memory. The PC was very slow for some minutes, and the health check of the API failed for a while. It recovered by itself, and the second try worked. Close other large programs before an update.

### Clean-up

All `TEST` records and their file are removed. Deleting in the app works for applications, companies, templates, goals, learning and documents. The app keeps some records on purpose (for example a sent invoice, or a job, which it only hides). Those `TEST` records were removed directly in the database, by their exact IDs.

Every record that was there before the tests is still there. The counts that differ from the count after the update:

| Collection | Before | After | Why |
| --- | --- | --- | --- |
| `sessions` | 1 | 2 | The sign-in for the test |
| `audit_logs` | 1 | 32 | The change history of the test. It is kept |
| `agent_runs` | 0 | 9 | The log of the test. It is kept |
| `job_searches`, `automation_runs` | 12, 15 | 13, 16 | The real scan |
| `connected_accounts` | 0 | 16 | One status row per service, made when *Accounts* is opened. No sign-in |
