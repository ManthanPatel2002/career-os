# Profile texts and portfolio health (V3-M8)

## LinkedIn & profile texts

Resume Studio → **LinkedIn & profile texts** writes eight kinds of text:

| Text | Limit |
| --- | --- |
| LinkedIn headline | 220 characters (LinkedIn's limit) |
| LinkedIn About | 2,600 characters (LinkedIn's limit) |
| Short biography, biography | 600 and 2,000 |
| Freelance profile, portfolio introduction | 5,000 and 800 |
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
- Paste your published text to compare the two side by side. Export as PDF, Word or Markdown.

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
