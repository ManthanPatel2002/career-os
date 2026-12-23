# Plan: Resume & CV Studio

Status: **approved by the owner on 2026-12-23**, with the defaults of section 9. The hiring posts work (S0 to S9) is finished and in `main` (`32a128b`). This branch starts from there: all 1,000 tests passed on it before the first step. The audit in section 2 was made one step earlier; the resume code has not changed since, but there are now 23 agents, a *Hiring feed*, text recognition for pictures and more contact statuses to build on. Progress is tracked in `IMPLEMENTATION_STATUS.md`.

"CareerWays" means this app, CareerOS.

## 1. In short

CareerOS already has a small Resume Studio. It makes resumes from your profile, tailors them to a job and exports PDF, Word and text. This plan turns it into a complete studio, on the same data. It is not a second system.

After this plan you can:

- build a resume in ten guided steps, with the real page beside the form,
- import a PDF, Word or text file, check what was read, and edit it,
- choose from 13 templates. "ATS-first" is only written on those that pass a real test,
- check a resume and see what is wrong, where, and how to fix it,
- make a version for one job and accept or refuse each change,
- download PDF, Word, text, PNG and JPG,
- see exactly which resume went to which company and person.

**The first step is a repair.** The audit found faults in what exists today (section 2).

## 2. What the audit found

### Works today and will be reused

| Area | Today |
| --- | --- |
| Career profile | Roles, projects, education, certificates, skills, achievements with proof, each marked as confirmed or not |
| Import | PDF, Word and JSON Resume. Duplicates are skipped, you choose what is saved |
| Resumes | Master resume, copies per job, default, draft and approved, comparison, use per application |
| Tailoring | Puts matching skills, projects and lines first. With AI it also rewrites |
| Fact check | Finds figures and skills that your profile does not back |
| Letters | Cover letter and answers per job, with versions |
| Around it | Matching, application steps, pipeline, email with approval, contacts, templates for messages, agents with a run log, encrypted backup |

### Faults, each one tested or read in the code

| # | Fault | Effect | How found |
| --- | --- | --- | --- |
| 1 | The PDF cannot write letters outside Western Europe | "Łukasz Nováček" and "₹" come out as wrong signs. A reader program cannot find the name | Tested |
| 2 | The record of a sent application keeps the resume's own texts, but only links to your roles | Change a company or a line later, and nobody can say what was really sent. The page says the opposite | Tested |
| 3 | An approved resume follows the profile | Its text changes after your approval | Tested |
| 4 | Unconfirmed entries, and skills that are not in your profile, get into the export | The page says the opposite | Tested |
| 5 | Links in the PDF cannot be clicked. The file has no structure and no language | Worse for screen readers and some parsers | Tested |
| 6 | Headings in the Word file are only bold text | Word and parsers do not see sections | Tested |
| 7 | AI text goes straight into the new version | You can approve all or nothing. The comparison says "changed", but not what | Read |
| 8 | Old states are stored, but cannot be opened or restored. A resume in use can be deleted without a warning | | Read |

Fault 2 matters most. Copies made before the repair cannot be completed with certainty, because the old text was not stored. They will be marked: "Company, titles and dates come from today's profile."

### Missing

Guided form, live preview, templates, photo, undo, a real check of the file, PNG and JPG, text import, single approval of changes, languages, awards, publications and similar entries, tones for letters.

There is no Figma file in the repository. The new screens follow the approved redesign.

## 3. How it will work

```text
Career profile  (facts: company, title, dates, skills. One place, each with source and state)
      │ take over                                   ▲ new facts go back here
      ▼                                             │
Resume draft  (wording, order, template) ◄── suggestions: you accept, edit or refuse each one
      │ approve
      ▼
Fixed version  (complete text + template, never changes) ──► check ──► result with places to fix
      │
      ├──► PDF · Word · text · PNG · JPG
      └──► application · email · contact   (the exact file is kept)
```

### Main decisions

| Topic | Decision |
| --- | --- |
| Facts and wording | Facts live in the profile, wording lives in the resume. A new role typed in the form is saved in the profile too |
| Profile changes | A resume never changes by itself. It shows "2 entries changed in your profile", and you take them over or not |
| Unconfirmed facts | Visible in a draft with a mark. You confirm or remove them before approval |
| Versions | Approval makes a fixed version with the complete text. Editing later makes a new draft. Restore copies an old version, it never overwrites |
| Preview | The page you see is the real PDF, not an imitation |
| PDF | Real text, free fonts inside the file, clickable links, structure for screen readers. A trial with free tools worked, with "Łukasz", "₹", Greek and Cyrillic |
| Word | Real headings, lists and links, with Calibri, Arial or Times New Roman. The PDF uses free fonts with the same widths |
| PNG, JPG | Made from the PDF, one per page, or all as ZIP. With the note that images are not for job portals |
| AI | Optional. Every suggestion shows old text, new text and reason. If it contains a figure or skill you do not have, it is not offered |
| Score | Four separate parts, each a list of checks that you can open. The total is their weighted mean, called "CareerOS check". It says that employers use other software and that it is no chance of being hired |

### The check

It makes the PDF and the Word file, reads them back, and compares them with what should be there. It works for your own uploaded files too.

| Part | Checks |
| --- | --- |
| **Reading the file** | text selectable, nothing missing, right order, sections found, name, email, phone and links found, dates readable, lists kept, no wrong signs, not only an image |
| **Layout** | known headings, one column, no tables or text boxes, nothing important in header or footer, normal fonts, text size, same date style, page count, nothing cut off |
| **Content** | summary, complete roles, lines that name a result, repeated words, claims without proof, gaps and overlapping dates, spelling and grammar |
| **Fit for a job** (only with a job) | required and preferred skills, tasks, years, level, wording |

- Each keyword counts once. Repeating it brings nothing, and stuffing gives a warning.
- A missing keyword is shown as "you have it, but it is not in this resume" or as "gap". Only the first can be added.
- Each finding leads to its place, with *Fix*, *Suggest*, *Ignore with a reason* and *Check again*.
- Spelling and grammar run on your computer and only for English.

### Without AI and with AI

No AI model is connected on your PC yet. The parts below marked "rules" work now.

| Function | Rules | With Claude or Ollama |
| --- | --- | --- |
| Form, templates, preview, versions, all downloads | yes | |
| The check, claims without proof, missing keywords | yes | also comments on clarity |
| Tailoring: choose and order roles, projects, skills, lines | yes | also new wording |
| Better lines | weak openings, too long, repeated words | complete suggestions |
| Summary and cover letter | from fixed sentences with your facts | freely written, then checked |

Before text goes to an online model, name, email, phone and address are taken out.

### Templates

One engine, templates as settings: fonts, sizes, spacing, margins, colours, order, page breaks.

| ATS-first, one column | For people, not for portals |
| --- | --- |
| Classic professional, Modern single column, Software developer, Technical specialist, Entry level, Experienced professional, Senior engineer, Minimalist | Modern professional, Creative, Portfolio, Freelance profile, Executive |

The label "ATS-first" is the result of the test in section 6. A template that fails loses it. A photo is possible only in the second group. A4 or Letter, by target country.

### Database

MongoDB has no foreign keys, so links are checked in code, as today.

| You asked for | Here |
| --- | --- |
| CareerProfile, ProfileFieldEvidence | `career_profiles` and `profile_items`, with source, state and date for each field, and a new entry kind for languages, awards, publications and similar |
| Resume, ResumeSection, -Experience, -Skill, -Project, -Education, -Certification | `resumes`: the draft with its sections |
| ResumeVersion | **new** `resume_versions`: complete and unchangeable |
| ResumeTemplate, -Configuration | Templates in code, your settings in the resume |
| ResumeAnalysis, -Issue, ResumeJobMatch | **new** `resume_checks` |
| ResumeTailoringRecord | **new** `resume_suggestions`: old text, new text, reason, your decision |
| ResumeExport | **new** `resume_exports` |
| ResumeImport | `resumes` (uploaded files), as today |
| ResumeAttachment | `applications`, `application_versions` and emails point to the fixed version |
| CoverLetter, CoverLetterVersion | `application_documents`, as today |

The upgrade only adds and can run twice. The way back is the old version plus the backup, rehearsed in Docker first.

### Agents

| You asked for | Here |
| --- | --- |
| Resume Orchestrator, Import and Parsing, Writing, Tailoring | *Resume*, extended, each as its own logged step with its own input, output and tests |
| ATS Compatibility, Quality Review | **new** *Resume check*. Separate, so that the writer does not judge itself |
| Career Profile · Job Description Analysis · Cover Letter | *Career Profile*, *Job Intelligence*, *Application*: exist |
| Document Generation | No agent. Files are made and verified by normal code, AI has no say in it |

### Screens

The menu keeps one entry, *Resume studio*. Everything opens from there and from Ctrl K.

| You asked for | Here |
| --- | --- |
| Dashboard, My Resumes | Start page: cards with name, target job, template, version, check, last change, last download, application |
| Create Resume, Wizard, Editor, Live Preview | One page: ten steps on the left, the resume on the right. On the phone: *Edit* and *Preview* |
| Import | *Import a file*, with uncertain values marked |
| Template Gallery · ATS Checker · Cover Letters · Settings | Four tabs |
| Job-Specific Resumes, Tailoring | Filter on the start page, and *Create tailored resume* on every job and hiring post |
| Version History · Export Center | Panels in the editor |

### New parts of the API (`/api/v1`)

| Route | Purpose |
| --- | --- |
| `POST /resumes`, `PATCH /resumes/:id`, `POST …/duplicate` · `/archive` | Drafts, with autosave |
| `PATCH /resumes/:id/sections`, `POST …/sections/reorder` | Sections and entries |
| `POST …/approve`, `GET …/versions`, `POST …/versions/:n/restore` | Fixed versions |
| `GET …/profile-changes`, `POST …/profile-changes` | What changed in the profile, take over |
| `GET /resume-templates` | Templates with their test result |
| `POST …/check`, `PATCH /resume-checks/:id/issues/:key` | Check, ignore with a reason |
| `POST …/suggestions`, `PATCH /resume-suggestions/:id` | Suggestions, your decision |
| `POST …/tailor` | For a stored job or a pasted description |
| `POST …/exports`, `GET /resume-exports/:id`, `GET …/file` | Make, state, download |
| `GET /jobs/:id/recommended-resume`, `GET /resumes/:id/sent` | Best resume for a job, who got it |

Today's routes keep working.

## 4. Steps

Each step ends with working screens, tests and a commit.

| Step | Content | Your phases | Size |
| --- | --- | --- | --- |
| **CV0** Repair and base | Faults 2, 3, 4 and 8: fixed versions, complete records of what was sent, only confirmed facts. Source and state per profile field, new entry kinds, upgrade and way back | 1, 2, 3 | L |
| **CV1** Files | Faults 1, 5 and 6: new PDF, Word and text files. Six sample resumes, automatic reading back | 9, 13 | L |
| **CV2** Templates | 13 templates, gallery, photo, fonts and spacing, page breaks | 5 | L |
| **CV3** Builder | Start page, ten steps, live preview, autosave, undo, order, version history, phone | 4, 5 | XL |
| **CV4** Import | Text files, uncertain values, conflicts with the profile, direct to an editable resume | 10 | M |
| **CV5** The check | Four parts, findings with their place, foreign files, offline spelling | 7 | L |
| **CV6** Writing help | Suggestions with reason and comparison, achievement builder, fault 7 | 6 | L |
| **CV7** Tailoring | Stored job, hiring post or pasted description. Six views from requirements to final resume | 8 | L |
| **CV8** Letters and downloads | Letter editor with four tones, PNG, JPG, ZIP, download history, clean-up | 9, 11 | M |
| **CV9** Connections | Recommended resume, application, email, contact, hiring post, who got what, analytics | 12 | M |
| **CV10** Finish | Full test, security, speed, update rehearsal, documentation, report with your 16 points | 13, 14 | L |

## 5. Safety

- Files are private and only reachable after sign-in. There are no public links.
- Uploads: type by content, size limit, no macros or scripts, protection against packed bombs. A virus scan by ClamAV runs if you set one up. Without it the app says so.
- Text in imported files and job descriptions is data. Instructions in it are not followed.
- Logs hold no resume text. New collections are part of backup, export and "delete everything".
- Downloads that belong to no application are deleted after 30 days. They can be made again from the version.
- No email or application leaves without your approval. An approved email carries exactly the file you saw.

## 6. Tests

- All existing tests stay green. New tests for each step, for your list in section 23 of the request.
- **For every ATS-first template, with six sample resumes** (entry level, experienced developer, full-stack, senior, freelance, academic with several pages): make the PDF and the Word file, read them back, and compare text, order, contact details, headings, signs, pages. One missing piece fails the test.
- At the end a second, independent reader and a look at every page as an image.
- The sample persons are invented. Your real resume is never put into the public repository.
- AI functions are tested with a stand-in model. The report says so, unless a real model was connected.

## 7. Your 22 points

| Points | Step |
| --- | --- |
| 1 Open · 2 Guided form · 3 Continue later · 7 Live preview | CV3 |
| 4 Import · 5 Edit what was read | CV4 |
| 6 ATS-first template | CV2 |
| 8 Text PDF · 9 Word | CV1 |
| 10 PNG and JPG | CV8 |
| 11 Check · 12 Findings and fixes | CV5 |
| 13 Paste a job description · 14 Resume for a job | CV7 |
| 15 Accept or refuse AI changes | CV6, CV7 |
| 16 Several versions · 18 Sent version is kept | CV0 |
| 17 Attach to an application · 19 Use in messages to recruiters | CV9 |
| 20 Everything else still works · 21 Tests pass · 22 Documentation | every step, CV10 |

## 8. Limits, said openly

- Nobody can promise that a resume passes every ATS or comes first. The check tests what can be tested: whether a program can read the file.
- **Hindi and Gujarati:** they look right, but in the trial one Hindi vowel sign moved when the text was read back. Such text gets a warning, and the ATS-first label does not count for it.
- A photo or a two-column template can look good and still be read badly. The app says so when you choose one.
- Scanned files have no text. Reading a screenshot comes with the hiring posts work. For a resume it is only an emergency help, with everything marked as uncertain.

## 9. Decisions for you

If you only say "approve", the default counts.

| # | Question | Default |
| --- | --- | --- |
| 1 | When does it start? | After S0 to S9 are finished, checked and merged into `main`, as you asked |
| 2 | Show a total score? | Yes, with the four parts and the honest note |
| 3 | All 13 templates? | Yes |
| 4 | Merge into `main` at the end? | You are asked once, after the final report |

## 10. What your approval covers

- A new session works through CV0 to CV10 without asking between the steps.
- It may push **only** the branch `feature/resume-studio` after each step.
- Not covered: merging into `main`, any change on your PC, sending anything to anyone. For these you are asked separately.

## 11. Details of the request that must not get lost

For the session that builds this. The plan above decides *how*, this list says *what*.

**Resume card:** name, target job title, template, version, check result, last updated, last downloaded, application, default mark. Actions: edit, preview, duplicate, rename, tailor to job, check, download, archive, delete with confirmation. The start page also shows: number of resumes, master, job-specific ones, latest check, recently edited and downloaded, how complete the resume is, suggested improvements.

**Resume types:** general professional, job-specific, company-specific, technical, academic CV, freelance, internship, entry level, senior professional, international.

**The ten steps.** Forward and back, save and exit, continue later, skip optional parts, reorder sections, several entries, edit, delete, progress shown.

1. *Setup:* name, target title, type, industry, country, language, template, page size.
2. *Personal:* full name, headline, email, phone, country, city, state, LinkedIn, GitHub, portfolio, website, other public profiles, photo for visual templates only. Nothing sensitive is required.
3. *Summary:* text, years, current role, specialisation, main strengths, objective if it fits. Actions: generate, improve, shorten, more technical, tailor to role, clearer, check claims.
4. *Experience:* company, title, employment type, place, start and end month, current, responsibilities, achievements, technologies, team size, project details. Achievement builder: action + work + technology or method + measured result. Actions: improve, professional, shorter, technical part, responsibility into achievement, tailor, check facts.
5. *Skills:* languages, frontend, backend, databases, cloud and DevOps, AI and machine learning, frameworks, tools, testing, architecture, soft skills, domain knowledge, own categories. Each with level, years if confirmed, last used, projects, proof. A skill that was read from a file is never confirmed by itself.
6. *Projects:* name, type, role, description, problem, responsibilities, technologies, architecture, features, achievements, GitHub, demo, picture, dates, state. Import from the existing GitHub and portfolio modules. Generated text needs confirmation.
7. *Education:* institution, degree, field, start, graduation, grade, place, details.
8. *Certificates and courses:* name, issuer, issue date, expiry, credential ID, address, skills.
9. *More sections, each on or off:* awards, publications, research, open source, volunteering, leadership, memberships, languages, interests, conferences, patents, teaching and mentoring.
10. *Review:* missing, duplicate, grammar, dates, contact details, overlapping employment, claims without proof, missing important sections. Each leads back to its step. Made only after confirmation.

**Editor:** page navigation, zoom, change template, reorder sections, fonts and spacing where the template allows it, undo, redo, autosave, save, version history. Two panels on a desktop, *Edit* and *Preview* on a phone.

**Each template defines:** supported sections, fonts, sizes, spacing, margins, heading levels, colours, layout, order, page breaks, export settings, ATS class. ATS-first: one column, known headings, no tables, no text boxes, no skill graphics, no icons in place of text, contact details in the body, clear and equal dates.

**Writing help never invents** employment, companies, degrees, certificates, projects, skills, achievements or figures, and never changes the meaning. The original stays for comparison. Every change has a reason. Also: weak or vague lines, stronger verbs, repetition, grammar, clarity, skills you have but do not show, section order, level of seniority.

**Tailoring takes** title, company, description, required and preferred skills, responsibilities, years, place, employment type. **It shows** the present resume, the requirements, matching skills, missing skills, suggested changes, the final resume. It leaves things out only in the new version. **It stores** job, company, title, version, date, result.

**Every version has** an ID, parent, number, date, changes, target job, template, download history. **Every download has** format, version, file, time, size, state.

**Import:** upload, check type and size, check for unsafe content, read text, find sections, fill fields, show, mark uncertain ones, confirm, save to the profile, make an editable resume. Confirmed profile fields are never overwritten by themselves. The original file is kept apart.

**Letters:** from the confirmed profile, the chosen resume, job, company and description. Tones: formal, professional, concise, personal. Editable, PDF and Word, stored with the application.

**Applications:** suggest the best resume, choose or tailor one, attach the exact version and letter, record when documents were made and sent, original address, recruiter. An attached resume is never replaced without a confirmation.

**Hiring posts and contacts:** match the post, recommend or tailor a resume, draft the message, attach the resume if the owner agrees. Nothing is sent by itself.

**Speed:** no waiting request for long exports, reuse of finished previews, no double work for the same version, retries, state visible, clean-up, size limits.

**Tests:** steps (required, optional, validation, autosave, continue, reorder); profile (confirmed, unconfirmed, conflicts, updates); AI (summary, line, unsupported claim, tailoring, matching); check (PDF, Word, order, headings, contact, several pages, tables and columns, image-only file); exports (PDF, Word, JPG, PNG, downloads, other scripts, page ends, links); connections (attached, right version kept, message linked, resume found by job).

**Final report:** audit findings, reused features, new features, screens, API, database changes, agents, templates, checks, export formats, application and contact connections, security, tests with real results, known limits, environment variables, exact commands to run it.
