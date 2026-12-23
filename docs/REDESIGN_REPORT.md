# CareerOS redesign: final report

Date: 2026-12-23. Branch: `feature/ui-redesign`. Plan: [REDESIGN_PLAN.md](REDESIGN_PLAN.md). Test details: [TEST_REPORT.md](TEST_REPORT.md).

## 1. Result

| Question | Answer |
| --- | --- |
| Are all 37 screens built and connected to the backend? | Yes |
| Do they show sample data? | No. Real records, or a clear empty state |
| Automated tests | 869 of 869 pass, 138 of them in a real browser |
| Update from version 2 or 3 to the redesign | Rehearsed in Docker: no record lost, still signed in, going back works |
| Tested with your own account on your PC | **Not yet.** The PC was not connected to this session. Section 7 says how |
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
| 1 | Update the PC: backup first, then the redesign, compare the counts ([PC_UPDATE_STEPS.md](PC_UPDATE_STEPS.md)) | A Claude session on your PC |
| 2 | Test with your account. Records marked `TEST`, removed at the end; nothing is sent to anyone | You sign in, the session on your PC tests |
| 3 | Sign in to Gmail, Indeed and Upwork; add keys for GitHub, Adzuna, Jooble and AI | You, in CareerOS under *Accounts* and *Settings* |
| 4 | Your final review, then the branch goes into `main` | You decide |

Results of steps 1 and 2 are added here when they are done.
