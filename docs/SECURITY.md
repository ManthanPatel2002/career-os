# Security

CareerOS stores sensitive personal data (resume, contact details, applications, recruiter notes, OAuth tokens). It is designed to run privately on your own machine or server.

## Authentication and sessions

- Passwords: argon2id; at least 10 characters with letters and a number. Login timing is equalised for unknown emails.
- Lockout: 5 wrong passwords → 15-minute lock. The login, unlocking, changing the password, restoring and deleting share one count. Guesses for one account are looked at one after the other, so guesses at the same moment cannot pass the limit together.
- Sessions: random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production), stored server-side as a SHA-256 hash with a 14-day TTL index. Sessions can be listed and revoked; changing the password signs out other sessions.
- Lock (off until switched on): after 15 to 120 minutes without use the session answers only with `423` until the password is given. The server measures the time, so closing the tab does not avoid it. See [BACKUP_AND_PRIVACY.md](BACKUP_AND_PRIVACY.md).
- CSRF: per-session token in a readable `SameSite=Strict` cookie that must be echoed in the `x-csrf-token` header for every non-GET request (double-submit, compared against the server-side value).
- Registration: the first account becomes the owner. Set `ALLOW_REGISTRATION=false` afterwards to close sign-up.
- All data is scoped by `userId` on every query; the E2E suite verifies that one user cannot read another's records.

## Secrets

- API keys, OAuth access/refresh tokens and GitHub tokens are encrypted with AES-256-GCM (random IV, auth tag) using a key derived from `CAREEROS_MASTER_KEY`. The API refuses to start in production with the development default key.
- Secrets are write-only from the browser: the API returns masked values (`sk-…abcd`) only.
- `.env` is git-ignored; `.env.example` contains placeholders only. Data exports remove hashes, encrypted fields and file paths.

## Transport and headers

- API: helmet defaults, CORS limited to `WEB_ORIGIN`, JSON body limit 1 MB, uploads limited by `MAX_UPLOAD_MB` (default 5 MB) and sniffed by content (PDF/DOCX/TXT/MD/JSON; pictures for photos and hiring posts).
- Web: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, strict referrer policy, restrictive permissions policy. The browser only talks to the web origin; the API can stay on `127.0.0.1`.
- docker-compose binds every port to `127.0.0.1`. Put a TLS reverse proxy in front for remote access (see PRODUCTION_DEPLOYMENT.md).

## Outbound requests

- Job sources use only official APIs or feeds, with the provider's documented limits; terms are shown in the UI.
- URL import refuses login-walled platforms, honours `robots.txt`, and blocks SSRF: hostnames are resolved and every address must be public (loopback, RFC 1918, link-local/metadata, CGNAT, multicast, reserved ranges, IPv6 ULA/link-local and private IPv4 addresses inside IPv6 ones are rejected), and every redirect hop is re-checked, also for `robots.txt`.
- No CAPTCHA solving, login automation or rate-limit evasion anywhere.

## Hiring posts, Gmail alerts and the browser button

- Posts, emails, pictures and files are untrusted text. Instructions in them are shown as a warning and not followed.
- LinkedIn, Naukri, Indeed, Wellfound, Foundit, Cutshort, Instahyre and Upwork pages are never opened by CareerOS, also not from an alert email.
- Alerts: only the Gmail labels you chose; no link is opened, nothing in Gmail is changed. Google's permission itself covers the whole mailbox.
- Browser button: it has the permissions `contextMenus`, `storage`, `notifications` and access to `localhost` only. No code runs in pages. Its key has the scope `capture`, which opens `/capture` and nothing else, and is stored in the browser without encryption. Remove it in CareerOS at any time.
- Before documents go to a contact whose opening looks suspicious, CareerOS asks once more.

## Resumes and their files

- Uploads are recognised by content. Macros, password files, files that unpack to more than 40 MB and more than 40 pages are refused.
- Photos and project pictures are written anew, so hidden data such as the position is gone. They are served only to your session.
- Exports have no public address. The file of an approved email is compared with its checksum before it is sent.
- Resume text is not written to the logs.
- `mongodb` is held at 6.22 or later because of a published weakness. Two others concern `mongodb+srv://` addresses and OIDC sign-in and need driver 7, which Mongoose 8 does not support. Do not use either with CareerOS until then.

## LLM and prompt-injection defences

- AI goes only through OpenRouter. The server accepts no other address, so the key cannot be sent elsewhere. The key is encrypted, shown with four characters, and cut out of error texts.
- Private texts go only to models that keep nothing, after your yes, with name, email, phone and address replaced. The server enforces "Free models only" (see [AI_AGENT_ARCHITECTURE.md](AI_AGENT_ARCHITECTURE.md)).
- Job descriptions, hiring posts, retrieved documents and uploaded files are treated as untrusted: they are wrapped in delimited data blocks with instructions not to follow them, scanned by `detectInjection`, and warnings are shown to you.
- Generated documents are checked by `checkGrounding` for facts not present in your profile, and remain drafts until you approve them.
- In a research a model has no tool. It may fill in fields, sort and word texts. A field without a quote from its own listing is dropped. Emails, phone numbers and links are read by rules only.
- A model may give a hint for an unclear post or a doubtful pair. It never puts a post into your list and never joins two openings.
- A report text with a number that CareerOS did not count is thrown away.
- LLMs cannot trigger actions: sending email, submitting applications and messaging recruiters always require your explicit action.

## Audit log

Security-relevant actions (login, password change, provider and source changes, imports, document approvals, email sends, exports, deletions) are written to `audit_logs` and visible under **Settings → Change history**. Secrets are never logged.

## Agents and public research

- Agents use a fixed tool list. Tools that send or publish have no code there; they go through Approvals.
- The activity log stores tool names, times, models and prompt versions. It does not store questions, answers or documents, and expires after 180 days.
- Company research sends the company's name and website address to the sites it reads. It sends nothing about you.
- It reads https pages on public addresses only and follows robots.txt. People are never looked up.
- Contacts are searchable by the assistant only after you switch that on, and never with email addresses or phone numbers.

## Research

- The start of a research takes only its own fields. A model, a price or another person cannot be slipped in. One person has at most one running research.
- Addresses from sources become a link only when they start with `http` or `https`. Anything else, such as `javascript:`, is dropped when it comes in.
- Web search opens a page only when it is public, on a public address, and its robots.txt allows it. LinkedIn, Naukri and Indeed pages are never opened. The answer of the search service is not stored.
- Tested with invented attacks in `apps/api/test/research-attacks.e2e-spec.ts`. This lowers the risk. No program is safe against everything.

## Your data

- **Export:** Settings → Export & retention (ZIP or JSON).
- **Delete:** Settings → Delete all data. Needs `DELETE` and your password, and makes a backup first unless you say no. Your login remains.
- **Backups:** Settings → Backup & restore makes encrypted, checked backups of your account ([BACKUP_AND_PRIVACY.md](BACKUP_AND_PRIVACY.md)). `infrastructure/scripts/backup.sh` writes the whole installation to `storage/backups/` with owner-only permissions; those files are **not** encrypted, so encrypt them if they leave the machine.

## The QA agent

- It tests a private copy only: own database, own queue, own files, made-up keys, invented persons. Every name of a key in the settings is set for the copy, so your `.env` is never used.
- Four locks refuse to start against port 27017 or 27018, the ports of your app, a database without the name `careerways_qa_`, or a real key.
- An internet guard under the server, the worker, the website and Chrome refuses every outside address and writes the attempt into the report.
- Reports, the bug list, pictures and traces stay on your computer and are not in Git. Keys, cookies and tokens are cut out before a report is written.
- Repairs are done by Claude Code only after your approval, in a separate copy without `.env`, without a terminal, web or MCP tools. The QA system checks which files were changed before it runs them. CRITICAL and security bugs need a second yes. Nothing is pushed or merged.
- With `--ai`, OpenRouter gets titles and expected results of failed checks and input rules, no personal data, and only free models are asked.

## Reporting

This is a personal project. If you find a vulnerability, open a private security advisory on the repository rather than a public issue.

## Known limitations

- Single-node design; no MFA yet (planned: TOTP).
- Rate limiting is in memory per API process.
- The in-process vector search is designed for a personal-size knowledge base (thousands of chunks).
