# Report: Resume & CV Studio

Branch `feature/resume-studio`, 2026-12-23. Plan: [RESUME_STUDIO_PLAN.md](RESUME_STUDIO_PLAN.md).

**In short.** All eleven steps of the plan (CV0 to CV10) are built. All 1,265 automated tests pass. The files were made for real, read back by CareerOS itself and by two other programs, and looked at as pages. Gmail and AI models were tested with fakes only. Nothing was sent to anyone, and your PC was not touched. Merged into `main` on 2026-12-23 with the owner's approval.

| How sure | What |
| --- | --- |
| Tested for real | PDF, Word, PNG, JPG and ZIP files; reading them back; spelling check; database; file storage; update from `main` and the way back in Docker |
| Tested with a **fake** | Sending by Gmail, every AI model |
| Not tested | Your PC, your real Gmail, a real AI model, Microsoft Word itself (LibreOffice was used), any company's ATS |
| Cannot be promised | That a resume passes every ATS or comes first |

## 1. What the audit found

Eight faults. Each one was first shown by a test that failed, then repaired. Fault 7 was read in the code; its test shows the new behaviour.

| # | Fault | Now | Test |
| --- | --- | --- | --- |
| 1 | PDF wrote wrong signs for names such as "Łukasz" and for ₹ | Free fonts are inside the file | document-engine `files.test.ts` "fault 1" |
| 2 | A sent application did not keep the full resume | The complete text and look are kept. Old records say: "Company, titles and dates come from today's profile." | `resume.e2e` "fault 2" |
| 3 | An approved resume changed with the profile | It stays. Changes of the profile are shown, you take them over | `resume.e2e` "fault 3" |
| 4 | Unconfirmed entries got into the file | They stay out and are named | `resume.e2e` "fault 4" |
| 5 | Links could not be clicked, PDF without structure and language | Links, headings, lists and language are in the file | `files.test.ts` "fault 5", "fault 6" |
| 6 | Word headings were only bold text | Real heading styles | `files.test.ts` "fault 6" |
| 7 | AI text went straight into the new version | Each change is a suggestion with old text, new text and reason | `resume-suggest.e2e` "fault 7" |
| 8 | Old states could not be opened, a resume in use was deleted without a word | Open, compare, restore; a warning before deleting | `resume.e2e` "fault 8" |

Found and repaired on the way: a skill was printed under a related name; a letter named in the message editor could not be attached; a heading could stand alone at the foot of a page.

## 2. What was reused

The career profile (the only place for facts), import, matching, the Application Assistant, applications, approvals, Gmail sending, contacts, messages, hiring posts, agents with their log, AI privacy settings, backup, export, *Delete everything*, the design and all old addresses. There is no second profile and no second menu entry.

## 3. What is new

- **Resume studio**, start page with cards, filters, default resume, progress and hints.
- **Guided form** in ten steps with autosave, undo and redo. You can stop and go on later.
- **Live preview**: pictures of the real PDF, beside the form. *Edit* and *Preview* on a phone.
- **13 templates** with your own font, colour, size, spacing, margins, page size and order.
- **Import** of PDF, Word, text and JSON Resume. Doubtful values are marked. A confirmed value is replaced only when you choose that field.
- **CareerOS check** in four parts, with the way to each place.
- **Writing help** and **tailoring**: suggestions that you accept, change or refuse one by one. They work by rules without AI.
- **Letters** in four tones, kept with the application.
- **Downloads** made in the background, with a history.
- **Fixed versions**: complete, numbered, never changed.
- **Connections** to jobs, hiring posts, applications, messages and contacts.

### Your 22 points

`resume*.e2e` are files in `apps/api/test`. *(browser)* means `apps/web/e2e`.

| # | Point | Shown by |
| --- | --- | --- |
| 1 | Open the studio | resume (browser) "start page: rename, copy, archive, delete with a question, download" |
| 2 | Guided form | resume (browser) "a new resume is made in the guided form…", "roles: own lines, order, undo and redo…", "skills in own groups, more sections…" |
| 3 | Continue later | resume (browser) "…the next visit goes on where it stopped"; `resume-builder.e2e` "autosave keeps the step…" |
| 4 | Import | `resume-import.e2e` "text files are read; what is doubtful and what differs from the profile is named" |
| 5 | Edit what was read | resume (browser) "import: conflicts wait for you, a doubtful entry is corrected, and the file becomes an editable resume" |
| 6 | ATS-first template | document-engine `templates.test.ts`: 13 templates × 6 persons, PDF and Word, read back; `resume-files.e2e` "13 templates, 8 of them ATS-first with their test…" |
| 7 | Live preview | resume (browser) "look: template, size and order change the real page…" |
| 8 | PDF with text | `resume-files.e2e` "PDF and Word hold everything the preview shows, with links, signs, language and headings" |
| 9 | Word | the same test; `templates.test.ts` |
| 10 | PNG and JPG | `resume-exports.e2e` "PNG and JPG of each page, and ZIP…"; resume-files (browser) "PDF, one picture, all pages as ZIP…" |
| 11 | Check | `resume-check.e2e` "makes both files, reads them back…"; `file-check.test.ts` with badly made files |
| 12 | Findings and fixes | resume-check (browser) "a word is put right at once…", "the card leads to the check…" |
| 13 | Paste a job description | resume-check (browser) "a pasted job: what you have can be shown, a gap cannot be added" |
| 14 | Resume for a job | resume-tailor (browser) "a pasted job: a new resume, six views, and a gap is never written into it" |
| 15 | Accept or refuse AI changes | resume-tailor (browser) "help with one line…", "…a refusal is remembered"; `resume-suggest.e2e` "with a FAKE model: an invented figure, skill, role or company is never offered…" |
| 16 | Several versions | `resume.e2e` "versions: complete, numbered, with their changes…" |
| 17 | Attach to an application | `resume-connections.e2e` "an application holds one exact version…"; resume-links (browser) "application: another resume, or a newer version, only after a question" |
| 18 | The sent version is kept | `resume.e2e` "fault 2"; `resume-connections.e2e` "the email that goes out carries exactly the file that was approved…" (fake Gmail) |
| 19 | Use in messages to recruiters | `resume-connections.e2e` "a message to a recruiter takes the resume that was chosen, and none when none was" |
| 20 | Everything else still works | All older test files pass, section 13 |
| 21 | Tests pass | Section 13 |
| 22 | Documentation | This report and the documents it names |

## 4. Screens

| Address | What |
| --- | --- |
| `/resume-studio` | Resumes and downloads, import, templates, check (also of a file from elsewhere), cover letters and answers, settings for new resumes |
| `/resume-studio/:id` | Form, preview, look, check, writing help, versions, who got it |
| `/resume-studio/:id/tailor` | Present resume, requirements, matching skills, missing skills, suggested changes, final resume |
| `/jobs/:id`, `/hiring-posts`, `/apply/:id`, `/applications/:id`, `/approvals`, `/messages`, `/contacts/:id`, `/analytics` | New parts: best resume with reasons, tailored resume, exact version, open the exact file before approving, who got what, answers per kind of resume |

## 5. API

Everything is in [API_DOCUMENTATION.md](API_DOCUMENTATION.md). New groups: templates and preview, drafts and versions, import, check, suggestions, tailoring, exports, connections, letters. All old routes still answer. Only `GET /jobs/:id/recommended-resume` can also be read with a connection token (`read`). Files need your sign-in; there are no public file addresses.

## 6. Database

Only additions. Fields: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

| Collection | Change |
| --- | --- |
| `resumes` | `facts` (copy of the entries it shows), `rev`, `step`, `tailoring`, `archivedAt`, look in `content` |
| `resume_versions` | New. Complete text and look of each fixed version. Records are only added |
| `resume_exports` | New. Files made, with size, checksum, state and downloads |
| `resume_checks`, `resume_suggestions` | New. Results of the check, and suggestions with your decision |
| `career_profiles`, `profile_items` | City, state, country, more links, photo, entry kind `extra`, details per entry, source of each field |
| `applications`, `application_documents`, `email_messages` | Exact version; tone, chosen resume and earlier texts of a letter; exact files of an email |

The upgrade runs at the start of the API. It copies today's facts into each resume and makes a first fixed version of each approved one. It can run twice. The new collections and files are part of backup, export and *Delete everything*.

**Rehearsed in Docker** with the unchanged Dockerfiles, invented data, 133 records and one stored file:

| Step | Result |
| --- | --- |
| Update from `main` | No collection has fewer records. The 5 resumes got their facts, 2 fixed versions were added. 47 of 47 pages without a failed request |
| Second start | Nothing changes |
| Old version on the new data | 39 of 39 pages |
| Damaged backup | Refused, nothing touched |
| Way back with the backup | Every collection exactly as before, compared by checksum; the old file is there |
| Forward again | 47 of 47 pages, all exports work, no resume text in the logs |

After the way back, files made by the new version stay on the disk until they are deleted. They do no harm.

## 7. Agents

*Resume* reads files, helps with wording and builds versions. *Resume Check* is new and works apart from it, so the writer does not judge its own work. Both are optional: without a model the rules do the work. Models write suggestions only. Whether a file exists, opens or was downloaded is decided by the program, never by a model. Prompts: `resume_wording`, `resume_clarity`, `cover_letter` version 2.

A text of a model with a figure, skill, name, degree, higher role or result that your records do not hold is dropped, and you are told.

## 8. Templates

| ATS-first (8) | For people (5) |
| --- | --- |
| Classic professional, Modern single column, Software developer, Technical specialist, Entry level, Experienced professional, Senior engineer, Minimalist | Modern professional, Creative, Portfolio, Freelance profile, Executive |

*ATS-first* stands only on a template whose files were read back complete and in the right order for all six sample persons, as PDF and Word. The persons are invented: a business graduate, two developers, a principal engineer, a photographer and an academic with several pages. Their names and texts hold French, Polish, German, Greek and Hindi signs. All 13 templates were looked at as page pictures, with one and with several pages.

Second opinion: `pdftotext`, a program that CareerOS does not use, found every text in all 78 PDF files. The 78 Word files were turned into PDF by LibreOffice first: 76 complete. In the other two the sign ₹ was read on a line of its own. It is written correctly in the Word file, and both templates are not in the ATS-first group.

## 9. The check

Four parts, always visible: **reading the file, layout, content, fit for a job**. The total is called *CareerOS check*. It is no promise about any company's system.

- The PDF and the Word file are made, read back and compared with the resume.
- Repeating a keyword never raises the result. A missing skill is a gap, never something to add.
- Leaving a point needs a reason and stays visible.
- English spelling and grammar run on your computer. Other languages are not checked, and the page says so.
- A file from elsewhere is checked and not stored.

## 10. Export formats

PDF, Word, text, PNG and JPG per page, ZIP with all pages or all formats. The same file is made once. At most 60 MB and 30 pages. Files that belong to nothing go after 30 days; the entry in the history stays and the file can be made again.

## 11. Applications and contacts

- The best resume for a job is chosen by rules, with reasons.
- An application holds one exact version. Another one takes its place only after a question.
- An approval of an email keeps the exact file. You can open it first. This file is sent, also when the resume changes later. If the file on the disk is not the approved one, nothing is sent.
- The studio and the contact page show who got which version and when.
- *Analytics* compares answers for resumes made for the job and general ones. Under 10 records it shows no percentage.

## 12. Security

- Uploads: type found by content, size limit, macros, password files and packed bombs refused, at most 40 pages. Photos are written anew, so position data is gone.
- Text in files and job descriptions is data. Instructions in it change nothing (tested).
- Name, email, phone and address are taken out before text goes to an online model, and put back in the answer.
- Every query is limited to your account (tested with a second account). No resume text in the logs.
- `pnpm audit --prod` named three known weaknesses in the MongoDB driver, all of them also in `main`. One is repaired by a newer driver. Two remain (one rated critical, one moderate). They concern database addresses of the kind `mongodb+srv://` and sign-in by OIDC. CareerOS uses neither unless you set it up that way. The repair needs MongoDB driver 7, which the database library in use (Mongoose 8) does not support.

## 13. Tests

Run on 2026-12-23 on commit `9ff362b`. After it only documents changed.

| Suite | Result |
| --- | --- |
| `config` 1, `shared` 412, `ai` 68, `document-engine` 138, `integrations` 50, `mcp-client` 4, `mcp-servers` 8 | **681 / 681** |
| API on a real MongoDB, workflows on a real Redis | **363 / 363** |
| Web components | **35 / 35** |
| Browser (Chromium), 17 files | **186 / 186** |
| Lint, types, production builds | clean |
| **Total** | **1,265 passed**, none skipped (1,000 before this work) |

Browser tests of the studio include desktop, 390 pixel phone width and an accessibility check without a finding.

**Fakes in these tests:** the AI model is a small local server that also gives invented figures, to prove that they are refused. Gmail is a fake inside the test; the attached file is taken out of its email and compared byte by byte.

### Speed

Measured here with 40 resumes of 8 roles with 12 lines each:

| Action | Time |
| --- | --- |
| Start page of the studio | 0.33 s (0.99 s before CV10) |
| Open a resume / autosave | under 0.02 s |
| New page picture after a change | 0.5 s |
| PDF, first time / again | 0.46 s / 0.01 s |
| Check, first time / again | 1.3 s / 0.19 s |

## 14. Known limits

- No real AI model, no real Gmail and no company's ATS was used. Microsoft Word itself was not available.
- Hindi and Gujarati look right, but a program can read a vowel sign in the wrong place. The check warns, and *ATS-first* does not count for such text.
- Chinese, Japanese, Korean, Arabic, Hebrew and emoji cannot be written yet. The check names these signs.
- Templates with columns or photos can be read badly by some systems. The gallery says so.
- A picture of a resume, without text, is recognised as one, but not read.
- Spelling is checked in English only. Headings are read in English, German, French and Spanish.
- Old records of sent applications cannot be completed, because the text was never stored. They carry a note.
- The image of the API grew from 619 to 899 MB: fonts, the page pictures and the spelling check.
- Your PC still runs its present version. Its update is a separate step: [PC_UPDATE_STEPS.md](PC_UPDATE_STEPS.md).

## 15. Settings

No new environment variable. These existing ones matter here: `STORAGE_DIR` (files), `MAX_UPLOAD_MB` (default 5), `BACKUP_DIR`, `CAREEROS_MASTER_KEY`, `MONGODB_URI`, `REDIS_URL`. AI services and Gmail are set in the app. All: [LOCAL_SETUP.md](LOCAL_SETUP.md).

## 16. Commands

From the folder of the project, on a computer with Node 22, pnpm 10 and Docker:

```bash
git fetch origin && git switch feature/resume-studio
pnpm install

# Run it for development
cp .env.example .env                  # set CAREEROS_MASTER_KEY: openssl rand -hex 32
docker run -d --name careeros-dev-mongo -p 127.0.0.1:27017:27017 mongo:7
docker run -d --name careeros-dev-redis -p 127.0.0.1:6379:6379 redis:7-alpine
pnpm build
pnpm --filter @careeros/api start     # http://127.0.0.1:4000
pnpm --filter @careeros/web start     # http://localhost:3000, in a second window

# Or everything in Docker; needs ~/.config/careeros/master.key, see docs/PRODUCTION_DEPLOYMENT.md
docker compose up -d --build

# Tests; need MongoDB, some need Redis
pnpm lint && pnpm typecheck
pnpm test
pnpm --filter @careeros/web test:e2e

# Look at every template with every sample person as files
cd packages/document-engine && KEEP_FILES=/tmp/templates npx vitest run src/templates.test.ts
```

Then open *Resume studio* in the menu.
