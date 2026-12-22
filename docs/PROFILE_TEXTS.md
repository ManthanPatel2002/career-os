# Profile texts, documents and portfolio health (V3-M8, redesigned in R6)

## Personal brand studio

Presence → **Personal brand** (`/brand`) writes nine kinds of text. Six have their own tab; case studies and README sections are under *All texts*. Old links from the Resume studio lead here.

| Text | Limit |
| --- | --- |
| LinkedIn headline | 220 characters (LinkedIn's limit) |
| LinkedIn About | 2,600 characters (LinkedIn's limit) |
| Short biography, biography | 600 and 2,000 |
| Freelance profile, portfolio introduction | 5,000 and 800 |
| GitHub profile README | 12,000, as Markdown |
| Project case study | one confirmed project, from the problem to the result |
| README improvements | the sections a repository's README does not have yet |

**CareerOS posts none of these.** You copy the text and publish it yourself.

- Only confirmed records are used. Imported items you have not confirmed, contact details and salary are left out.
- Each text lists its records, and which record is behind which sentence.
- What is missing is asked for, not filled in: "What changed because of it?"
- A third-person text uses your name and no pronouns.
- AI wording is opt-in per text. A paragraph is dropped when the records it names do not contain its figures or skills. README sections never use AI.
- Before you can approve: no figure that is missing from your records, no placeholder, within the limit. Unbacked skills, contact details and empty praise words are pointed out.
- Every edit keeps the version before it (30 are kept) and withdraws the approval.
- Paste your published text to compare the two side by side. Export as PDF, Word or Markdown. The README of your public GitHub profile can be read for you when you press the button.
- **Checks:** figures and skills that no record backs, in the new text and in the one that is live; skills that posts for your role name, that you can show, and that the text leaves out.
- **Approve, copy and open** copies the text and opens the page where you paste it. *I have published it* is a separate step: only then does CareerOS call it live.

## Documents

Presence → **Documents** (`/documents`) lists every file in one place: resume versions, imported CVs, letters, uploads, profile texts, review drafts and proposals. Nothing is copied; each file stays where it was made.

- Search looks at names, tags and the text inside.
- Each file shows its versions, what it was made from, where it is used, where it is stored and who can read it: *Private*, *Assistant can read it*, or *Published by you*.
- Uploads can have a title, a kind, tags and newer versions. Older files stay readable and can be downloaded.
- Before deleting, the page says which applications or records rely on the file. A proposal is deleted with its lead, not here.
- Files on this computer are not encrypted by CareerOS. Backups are.

## Portfolio health

The Portfolio page scores how well each project is **presented**, on seven checks: description, documentation, something to try or look at, repository organisation, relevance to your target roles, evidence that it works, and your part with the result.

- Each check says what was found and what would improve it.
- A check that could not be made is left out of the score, not counted as a failure.
- Relevance compares with the skills in your saved posts, and needs posts from enough employers.
- The score says nothing about your ability. Commits are shown as activity in a repository, never as proof of employment.

Repository checks come from **GitHub → Sync**: file names, README headings, licence, tests, CI and set-up files. When GitHub's request limit is reached, the sync stops, says so, and keeps what it knew before.

A job's page lists up to three projects that share skills with the post, required ones first.

## Checking figures

Every check for invented figures now uses one rule (`figuresIn` in `packages/shared/src/text.ts`). Digits inside record ids, links, clock times and calendar days no longer count as proof. Before V3-M8, an invented "77%" could pass by chance when a record id contained 77.

## Limits

- Texts and checks work by wording, in English.
- AI wording was tested with a fake provider only.
- GitHub checks were tested with a fake GitHub. They have not run on your own repositories yet.
