# CareerOS redesign plan

Status: **approved by the owner on 2026-12-22.** Progress is tracked in `IMPLEMENTATION_STATUS.md`.

Goal: put the new design (5 sections, 37 screens) into the web app, with every screen connected to the backend, the database and the outside services, then test everything and write a report.

## 1. What was checked

- All 37 screens of the design, including the states behind tabs and steps. The empty "Artboard 1" is ignored.
- The code: 39 signed-in pages, the login page, every API route and the database records behind them.

| Work needed | Screens | Meaning |
| --- | --- | --- |
| **A: new look, data exists** | 10 | The backend already does this. The page is rebuilt in the new design. |
| **B: new look and a small backend addition** | 23 | Most of it works. A few fields, filters or exports are missing. |
| **C: new look and a larger new part** | 4 | Apply composer, Outreach inbox, Message templates, Settings. |

The database, API, matching, approvals and automation stay. Nothing that works today is removed.

## 2. What changes for the whole app

- **Look:** the app is dark purple today. It becomes the light design: off-white page, white cards, black sidebar, green accent, Inter and Space Grotesk fonts. Fonts are stored in the app, so no page calls Google. The design has no dark version, so the dark look goes away.
- **Sidebar:** the 10 groups of the design, with only the active group open, "Ask CareerOS" (Ctrl K), and the two cards at the bottom (actions waiting for you, next scan).
- **Phones:** the design shows desktop only. I will make the phone layout in the same style.
- **No sample data:** every name and number in the design is an example. The app shows your real records, or a clear empty state.
- **Old addresses keep working**, so links in notifications and bookmarks do not break.

Pages of today that have no place of their own in the design:

| Today | New place |
| --- | --- |
| AI Job Matches, 7 location and type sections, LinkedIn hiring posts | Lanes, filters and an import button in Job research |
| Application Assistant (10 steps) | Opens from Apply and from a Pipeline card |
| Message Generator | "New message" in Email & messages |
| GitHub page | Part of Portfolio & GitHub |
| Job Sources | Opens from Automation |
| Knowledge sources, MCP access tokens, sessions, match weights | Assistant and Settings |

## 3. The 37 screens

### Section 1: Job search and apply

| # | Screen | Work | Exists today | To add |
| --- | --- | --- | --- | --- |
| 01 | Today | B | Daily list, counts, last scan with numbers per source | Three lanes with top matches, one-click actions on the daily list |
| 02 | Job research | B | List, lanes, source, date and score filters | Text search, experience filter, hide applied, saved searches, selecting many jobs to save or draft |
| 03 | Job detail | A | Score with 8 weights, reasons, listing quality, evidence, contacts | New layout |
| 04 | Apply composer | **C** | Email with approval, 10-point checklist, screening answers, assisted steps | One page for the three channels, tone and rewrite, scheduled email |
| 05 | Freelance leads | B | Leads, paste a post, proposal draft | Two drafts per post (message and public comment), hide, filters |
| 06 | Pipeline | A | Board with all statuses, add by hand | Board/List switch, new cards |
| 07 | Outreach inbox | **C** | Sent messages, follow-ups, replies you log by hand | Threads in one place, suggested replies, optional reading of Gmail replies |
| 08 | Message templates | **C** | 15 built-in message types | Your own templates, copies, use for a job, uses and reply rate |
| 09 | Career profile | A | All sections | New layout |
| 10 | Resume studio | B | Versions, tailoring, PDF and DOCX | Keyword coverage against your matches, where each version was used, plain text export |
| 11 | Portfolio & GitHub | B | Sync, health checks, publishing by pull request | Contribution chart, "use in applications" switch, one joined page |
| 12 | Insights | A | Funnel, reply rates with sample sizes, skill gaps | New layout |
| 13 | Automation | B | Schedules, run history, pause, run now | Skip days, digest email to yourself, desktop alert, search settings on one page |
| 14 | Accounts & capabilities | B | Honest status per service, permissions | Daily limits that are enforced, "last tested" |
| 15 | First-time setup | B | Resume import, accounts, preferences, schedules as separate pages | One guided flow in 4 steps for new accounts |

### Section 2: Career and evidence

| # | Screen | Work | Exists today | To add |
| --- | --- | --- | --- | --- |
| 16 | Career timeline | A | Timeline data, verification states | Its own page with filters and profile checks |
| 17 | Skills & gaps | A | Skill matrix, gaps per role, rising skills | New layout |
| 18 | Evidence vault | B | STAR records, privacy, proof rules | List of claims without proof, weekly reminder |
| 19 | Record an achievement | B | Editor, evidence links, number rules | File upload as proof, wording versions (shorter, technical, manager) |
| 20 | Goals & plans | B | Goals, tasks, reviews, development plan | Export of the plan, milestones with proof in one view |
| 21 | Work journal | B | Entries, meetings, objectives | One form for the day, automatic saving of the draft |
| 22 | Review & promotion | B | Drafts with sources, promotion examples | Versions, shorter or more specific wording, DOCX export, talking points |

### Section 3: Companies, contacts and business

| # | Screen | Work | Exists today | To add |
| --- | --- | --- | --- | --- |
| 23 | Target companies | A | 9 stages, comparison, suggestions | New layout |
| 24 | Company research | B | Sourced notes, summary, open roles, people, posts per month | Interview angle, short overview at the top |
| 25 | Contacts | B | 9 categories, history, duplicate check when adding | Finding and merging duplicates, with undo |
| 26 | Freelance work | B | Projects, scope, hours, invoices, PDF | 7-stage board, proposal versions and comparison |
| 27 | Notifications | B | Bell list, switches per type | Its own page, a channel per alert (app, desktop, digest) |

### Section 4: Growth and presence

| # | Screen | Work | Exists today | To add |
| --- | --- | --- | --- | --- |
| 28 | Learning & certifications | B | Time, progress, revision, certificates | Plan for the week, steps linked to a goal |
| 29 | Interview coach | B | Interviews, mock interviews, rubric | One prep pack per interview from your own records |
| 30 | Personal brand | A | All text types, sources, versions, comparison | Tabs, copy and open the edit page |
| 31 | Document vault | B | Upload, versions, tags, categories | Preview, "used in", search inside the text |

### Section 5: AI, integrations and reports

| # | Screen | Work | Exists today | To add |
| --- | --- | --- | --- | --- |
| 32 | AI assistant | A | Chat, sources, specialists, tools | New layout with "what this conversation shares" |
| 33 | Approvals | B | Approve and reject, exact content, expiry | List and detail view, edit before approving, history |
| 34 | Agent activity | B | Specialists and run log | Prompt versions, filter, export of the log |
| 35 | MCP manager | A | Servers, health, tools, permissions, call log | New layout |
| 36 | Career reports | B | Weekly and monthly reports from all areas | Period choice, PDF export |
| 37 | Settings | **C** | AI providers, privacy, sessions, JSON export, delete all | ZIP export, encrypted daily backup and restore in the app, lock after idle time, deleting old records |

## 4. Parts that cannot work exactly as drawn

| In the design | What I will build | Why |
| --- | --- | --- |
| LinkedIn, Naukri and Indeed controlled through your browser session, LinkedIn feed reading, LinkedIn messages sent by the app | Text is prepared, copied and the real page opens. You send there, then confirm in CareerOS. Posts come in by pasting. Indeed uses its official connector after your sign-in | These sites forbid automated use and can close your account. You also set the rule not to bypass them |
| Gmail reads only a "Jobs" label | If you switch it on, CareerOS shows only threads with your contacts and applications. The Google permission itself covers the whole mailbox | Google has no permission for a single label |
| Google Calendar card | Card says "Not connected". Interviews can be downloaded as a calendar file | You decided earlier to leave it out |
| "ATS score 84" | "Keyword match", counted from the job text | No common ATS score exists |
| Reply rates and percentages | Shown from 10 cases on. Below that, plain counts | Your rule against misleading numbers |
| Voice answers in mock interviews | Only if your browser supports it. Otherwise typing | It depends on the browser |

## 5. Outside services

Without a sign-in or key, the screen says "Not connected" and the rest works.

| Service | Used for | Needed from you |
| --- | --- | --- |
| Gmail | Sending after approval, digest, reading replies (optional) | A Google OAuth client and your sign-in. In Google's test mode the sign-in runs out after 7 days |
| GitHub | Projects, contribution chart, portfolio pull request | A fine-grained token |
| AI: Claude API or Ollama | Better wording, rewriting, feedback | An API key (costs money), or a local Ollama model |
| Indeed, Upwork | Job and project search | Your sign-in |
| Adzuna, Jooble | Local jobs, including Ahmedabad and Gandhinagar | Free keys |
| Dice and public job boards | Job search | Nothing |

Keys are entered in CareerOS, never in the chat. They are stored encrypted.

## 6. Order of work

| Step | Content | Screens |
| --- | --- | --- |
| **R0** | Colours, fonts, shared parts, sidebar, Ctrl K, login. All existing pages get the new look at once | all |
| **R1** | Find work | 01, 02, 03, 05, 13 |
| **R2** | Apply and communicate | 04, 06, 07, 08, 10, 33 |
| **R3** | Profile and setup | 09, 11, 12, 14, 15, 27 |
| **R4** | Career and evidence | 16 to 22 |
| **R5** | Companies, contacts, freelance | 23 to 26 |
| **R6** | Growth and presence | 28 to 31 |
| **R7** | AI, reports, settings, backup | 32, 34 to 37 |
| **R8** | Full test, comparison with the design, fixes | all |
| **R9** | Update on your PC, test with your account, final report | all |

Each step ends with a working app, all tests passing and a short report. Approvals comes early (R2) because sending depends on it.

**Database:** only new fields and new collections (templates, saved searches, scheduled messages, backups). Existing records are not rewritten.

**Safety rules for the new parts**
- **Scheduled email:** you approve the exact text, address and time. If anything changes, the approval ends. If the PC was off at that time, nothing is sent late; CareerOS asks again.
- **Digest:** goes only to your own address.
- **Restore, merge and delete:** a backup or undo copy is made first. Restore and delete also need your password or a typed word.
- **Automatic deletion of old records:** off until you switch it on.

## 7. Testing

| Level | What is tested |
| --- | --- |
| Unit | Rules and calculations |
| API | Every new route with a real MongoDB and Redis, including wrong input and access by another account |
| Browser | The 49 existing browser tests are adapted to the new pages, none dropped. New ones are added for every new screen |
| Design | Screenshot of each screen next to the design, on desktop and phone. Keyboard use and contrast |
| Live | Services that are really connected. Test doubles are always named as such in the report |

**Main scenarios, each checked in both directions** (a change on screen reaches the database and the other pages; a change by a scan, automation or MCP client appears on screen):
1. New account: setup, resume, first scan, first match.
2. Job found, saved, resume tailored, applied by email, LinkedIn and portal, follow-up, interview, offer or rejection.
3. Email approved, rejected, edited, scheduled, and missed because the PC was off.
4. Freelance post, draft, proposal, project, hours, invoice, payment.
5. Achievement without proof, with proof, in a resume, in a review.
6. Goal, plan, learning, certificate, skill confirmed.
7. Service missing, sign-in expired, source down, no AI provider.
8. Backup, delete, restore: same records afterwards.
9. Second account cannot see anything of the first.
10. Double clicks, reloads, two open tabs, wrong input, very long texts, empty lists.

**With your account on your PC (R9)**
1. Backup of your data first.
2. Update to v3, then to the redesign.
3. You sign in yourself. No password goes into the chat.
4. Test records are marked `TEST` and removed at the end. Record counts are compared before and after.
5. No email, message or application goes to anyone. With your approval, one email to yourself.

This part needs your PC. It is not connected to this session today, so it will run in a Claude session on the PC.

**Final report:** `docs/REDESIGN_REPORT.md`, with every screen, function and scenario marked as passed, failed and fixed, or not testable with the reason.

## 8. Branch and release

- All work happens on a new branch, `feature/ui-redesign`.
- The branch is pushed to GitHub after each step.
- `main` changes only after your final review.

## 9. Choices in this plan

These apply unless you say otherwise:
1. **Reading Gmail replies:** built, and off until you switch it on.
2. **Google Calendar:** stays out. Calendar file download instead.
3. **Dark look:** replaced by the light design.
