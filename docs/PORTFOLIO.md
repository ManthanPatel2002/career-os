# Portfolio publishing and the GitHub page

![Portfolio page](screenshot-portfolio.png)

**Portfolio & GitHub** (`/portfolio`, *GitHub settings*; `/github` still leads there) syncs your repositories:

- languages;
- dependency manifests;
- the README excerpt;
- detected skills.

Repositories you add to your profile become projects marked *AI-extracted*. They stay that way until you verify them in Career Profile.

**Portfolio** (`/portfolio`) turns repositories and verified projects into portfolio entries. It publishes them to your own portfolio repository, **only as a pull request that you approve**. CareerOS never merges, never pushes to your base branch, and never edits any file except the one you chose.

## Flow

1. **Create a draft.** Pick a synced repository or a *verified* profile project. Unreviewed CV extracts are refused. The draft uses only facts from that record:
   - the summary is the repository description, or a README sentence when there is none;
   - highlights are the main languages, detected technologies and topics;
   - links are the repository (public only) and its https homepage.

   No outcome, metric or user count is added.
2. **Edit.** Checks run on every save and block review when there is a problem:
   - a number of three or more characters, or a metric such as "40%" or "10 users", that the source does not show (`unsupported_number`);
   - a link that is not the repository, its homepage or a link in your profile (`unknown_link`);
   - a link that is not https (`insecure_link`);
   - placeholder text.

   A private repository gives a warning, and the entry never links to it.
3. **Review.** You click *I reviewed this entry*. This is session-only: an MCP token cannot review. Editing a reviewed or published entry sends it back to draft.
4. **Propose as pull request.** Select reviewed entries. CareerOS:
   1. checks the target with your saved token: the repository exists, it is not archived, the token can push, and the branch resolves;
   2. reads the current file;
   3. merges your entries into it;
   4. opens an **approval** showing the exact new file, branch, commit message and pull request text.

   Nothing has been written to GitHub at this point.
5. **Approve.** Only with the one-time approval code, CareerOS:
   1. creates `careeros/portfolio-<date>-<random>` from the base commit you saw;
   2. commits exactly the approved file content;
   3. opens the pull request.

   If any step fails, the approval is recorded as failed with GitHub's reason, and the entries go back to *reviewed*. A rejected or expired approval also returns them to *reviewed*.
6. **Merge on GitHub yourself.** Then press *Refresh pull requests*:
   - merged → **published**;
   - closed without merging → back to *reviewed*, with a note.

Statuses: draft → reviewed → awaiting approval → pull request open → published. Entries are locked while they wait for approval or sit in an open pull request.

## The file CareerOS edits

Set this in *Where entries are published*:

- the repository (`owner/name`);
- an optional base branch (blank uses the default branch);
- the format;
- a relative path. Absolute paths, `..` and `.git/` are refused, and the extension must match the format.

| Format | Path | What changes |
| --- | --- | --- |
| JSON list | `*.json` | The file is a JSON list, or an object with a `projects` list. Entries are matched by `slug`: an existing entry is updated, and fields CareerOS does not manage (such as `image`) are kept. New entries are appended. Other entries and keys are untouched. A file that is not valid JSON, or not one of these shapes, is refused. |
| Markdown section | `*.md`, `*.mdx`, `*.markdown` | Only the block between `<!-- careeros:projects:start -->` and `<!-- careeros:projects:end -->` changes. Entries inside it are matched by slug. If the block is missing, it is appended. A file with only one of the two markers is refused. |

JSON entry: `{ slug, title, summary, highlights[], techStack[], links[{label,url}], repo? }`. Your site reads the file at build time.

**Sites with their own schema.** If the file's entries use a `stack` list or highlights as `{ title, description }` objects (many portfolio sites validate this strictly), CareerOS writes entries in that same shape:
- only keys the file already uses are written, so `techStack` becomes `stack` and `links` is left out;
- each highlight must be written as `Title: description`;
- a project already on the site under a different slug (`crm-2` for "CRM 2.0") is matched by title, and the site's slug is kept;
- a project that is new to such a file is refused if the file's entries all carry fields CareerOS does not have (for example `category`, `startDate`, `introduction`). Add it on the site first; CareerOS can then update it.

Short lists and flat objects that the file writes on one line stay on one line, so a pull request shows only real changes. A round trip of an unchanged file is byte-identical and is refused as "nothing to publish".

## GitHub token

Publishing uses only the token **you** saved in GitHub settings, stored encrypted. The server's fallback `GITHUB_TOKEN` is never used for writes.

Create a **fine-grained personal access token** with:

- **Repository access:** only your portfolio repository;
- **Permissions:** *Contents: Read and write* and *Pull requests: Read and write*. Metadata: Read is added automatically.

The token is never returned by any API, shown in the UI, written to logs, or included in approval payloads.

Portfolio health and case studies: [PROFILE_TEXTS.md](PROFILE_TEXTS.md).

## API

| Route | Who |
| --- | --- |
| `GET /portfolio/items`, `GET /portfolio/items/:id` | session, or a token with `read` |
| `POST /portfolio/items` (draft from `repoId` or `profileItemId`), `PATCH /portfolio/items/:id`, `POST /portfolio/publish` (opens the approval) | session, or a token with `prepare` |
| `POST /portfolio/items/:id/review`, `DELETE /portfolio/items/:id`, `GET/PUT /portfolio/settings`, `GET /portfolio/target`, `POST /portfolio/publish/execute` (needs the approval code), `POST /portfolio/refresh` | session only |

## Tests

| Test | Kind | Result |
| --- | --- | --- |
| `packages/ai/src/portfolio.test.ts` | Unit: draft from repo facts, private repos, README fallback, metric/number/link/placeholder checks, JSON and Markdown merging that keeps the rest of the file, refusal of unsafe files, PR body | 9/9 pass |
| `apps/api/test/v2.e2e-spec.ts` "portfolio…" | Real API and database, with a **fake GitHub API (mocked, in-process)**. Covers: path validation; target checks (no token, no push access); no token value in any response; draft, unsupported metric, review; publish opens an approval with no GitHub write; a token can prepare but not review, execute or approve; wrong code → 403 with no write; approve → exactly 3 writes (branch from the approved base, file equal to the approved content, PR); no merge call; code reuse → 403; refresh → published; rejected approval → reviewed | pass |
| `apps/web/e2e/ui.e2e.mjs` "portfolio…" | Browser, isolated stack: draft from a verified project; "5,000 shops" blocks review; review; path traversal refused; without a token, *Check access* and *Propose* stop before GitHub and no approval is opened | pass |

**Not verified live.** The cloud build session can reach only the GitHub repositories attached to it, so neither sync nor a real pull request on your portfolio repository could be run there. To check both on your machine:

1. Save the fine-grained token in *GitHub settings* on the portfolio page and sync.
2. On the Portfolio page, set your portfolio repository and file, then use *Check access*.
3. Create a draft, review it and propose it.
4. Approve it, then review the pull request on GitHub.
