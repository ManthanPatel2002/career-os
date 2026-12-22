# CareerOS MCP servers

CareerOS ships its own MCP servers in `packages/mcp-servers` (binary `careeros-mcp`). An MCP client such as Claude Desktop, Claude Code or another agent can use them to search your jobs, read your verified profile, prepare applications and draft messages.

They are thin clients of the CareerOS REST API. Every call goes through the same guards, validation, audit log and approval system as the web app. MCP is an integration protocol, not a way around the permissions of CareerOS or of any external platform.

![MCP access tokens in Settings](screenshot-mcp-tokens.png)

## Servers and tools

| Server | Tools | Scope needed |
| --- | --- | --- |
| `jobs` | search_jobs, search_jobs_by_location, search_remote_jobs, search_freelance_projects, get_job_details, verify_job_status | read |
| | import_job_url, log_project_time | prepare |
| `profile` | get_career_profile (email, phone and salary removed), get_verified_skills, get_experience, get_projects, get_github_projects, get_resume, get_portfolio_health | read |
| | add_journal_entry, add_meeting_note (they add; no tool can read the work journal), draft_profile_text (saves a draft; nothing is posted) | prepare |
| `match` | calculate_job_match, identify_skill_gaps, recommend_resume_version, get_career_goals, get_development_plan | read |
| | explain_job_match | prepare |
| `apply` | check_application_capability, open_external_application, get_application_status | read |
| | create_application, prepare_application, validate_application, generate_tailored_resume, generate_cover_letter, generate_application_answers, update_application_status, submit_application_if_authorized | prepare |
| `outreach` | draft_recruiter_message, draft_connection_note, draft_follow_up, draft_message (any of the 15 types), create_email_draft | prepare |
| | send_approved_email | send_approved, plus a one-time approval code |
| `notify` | get_daily_briefing, get_career_report (weekly or monthly), generate_daily_report | read |
| | create_notification, schedule_follow_up | prepare |

That is 46 tools. Run `careeros-mcp all` to expose every server at once.

### What these tools never do

- **No submission.** `submit_application_if_authorized` returns `not_available` today, because no job board offers a verified submission channel. For an email application it only opens an approval request. `open_external_application` returns the official link for you to open. Nothing logs in, fills LinkedIn, Indeed or Naukri, or clicks Apply.
- **No status change to applied, submitted or interview.** With a token, `update_application_status` can only set: discovered, shortlisted, preparing, ready_for_review, withdrawn or archived. "Applied" and later stages are recorded by you in the web app.
- **No sending without you.** `create_email_draft` saves the draft and opens an approval. You review it on the **Approvals** page and click **Approve**. CareerOS then shows a one-time code. Only with that code can `send_approved_email` send, once, exactly that email, within 15 minutes. A token can never approve anything itself.
- **No account, settings or data management.** This covers settings, AI providers, the MCP Manager, connecting accounts, Gmail OAuth, deleting data, the audit log and managing tokens. All of these accept your browser session only.
- **Untrusted text is marked.** Job descriptions and other third-party text are returned inside `UNTRUSTED` tags. The server instructions tell the client to treat them as data, not instructions.

## MCP access tokens

Create one in **Settings → MCP access tokens**. Each token has:

- a name;
- one or more scopes (table below);
- an expiry: 7, 30, 90 or 365 days.

The token (`cos_pat_…`) is shown **once**. CareerOS stores only its SHA-256 hash. You can revoke a token at any time; after that it returns 401. Each account can have at most 10 active tokens.

| Scope | Allows |
| --- | --- |
| `read` | GET routes explicitly marked readable: jobs, matches, profile, resumes, documents, applications, approvals by id, notifications, reports. It also allows checking that a job is still open. |
| `prepare` | Importing jobs, recomputing matches, generating documents and drafts, application sessions, early-stage statuses and reminders. It can open approval requests but never decide them. |
| `send_approved` | `POST /email/send` with an approval code that you created by approving in the web app. |

Access is an **allowlist**. A route reached with a token must carry a `@TokenScope` mark, otherwise it returns 403 `TOKEN_NOT_ALLOWED`. A token with the wrong scope gets 403 `TOKEN_SCOPE_MISSING`, and an invalid, expired or revoked token gets 401 `TOKEN_INVALID`. Actions taken with a token are recorded as requested by `ai`.

Start with `read` only. Add `prepare` when you want drafts. Add `send_approved` only if you want the client to be able to send an email after you approve it.

## Running

Build first: `pnpm -r --filter "./packages/*" run build`.

```bash
CAREEROS_TOKEN=cos_pat_your_token CAREEROS_API_URL=http://127.0.0.1:4000/api/v1 node packages/mcp-servers/dist/bin.js jobs
```

Options:

- **Server:** `jobs | profile | match | apply | outreach | notify | all`. The default is `all`.
- **STDIO** is the default transport.
- **`--http --port 4310`** serves Streamable HTTP on `127.0.0.1` only. It needs `CAREEROS_MCP_HTTP_SECRET`, at least 24 characters, which clients send as a Bearer token. Requests whose Host or Origin is not local are refused.
- **`CAREEROS_API_URL`** must be `https://…` or a localhost URL, so a token is never sent in clear text over a network.

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "careeros-jobs": {
      "command": "node",
      "args": ["/path/to/career-os/packages/mcp-servers/dist/bin.js", "jobs"],
      "env": { "CAREEROS_TOKEN": "cos_pat_…", "CAREEROS_API_URL": "http://127.0.0.1:4000/api/v1" }
    }
  }
}
```

### Claude Code

```bash
claude mcp add careeros-jobs --env CAREEROS_TOKEN=cos_pat_your_token --env CAREEROS_API_URL=http://127.0.0.1:4000/api/v1 -- node /path/to/career-os/packages/mcp-servers/dist/bin.js jobs
```

Keep the token in the client's configuration or environment only. Do not paste it into a chat, commit it, or put it in a shared file.

## Tests

- **`packages/mcp-servers/src/servers.test.ts` (7 tests).** These use a fake API (mocked) and the real MCP SDK client over in-memory and real HTTP transports. They cover tool listing, scopes in descriptions, untrusted wrapping, profile redaction, error mapping, the HTTP secret, and Host/Origin checks.
- **`apps/api/test/v2.e2e-spec.ts`: "MCP access tokens…".** This runs against the real API and a real database. It covers token creation, list without hash, 401/403 cases, status and applied-date restrictions, every server's tools against the API, and revocation.
- **`apps/web/e2e/ui.e2e.mjs`.** It creates a token in Settings, checks it is shown once, checks the allowlist (jobs 200, settings 403, mcp-tokens 403), revokes it (401), and approves a pending request to get its one-time code.
