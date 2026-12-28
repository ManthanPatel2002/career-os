# MCP architecture

CareerOS uses MCP (Model Context Protocol) in two directions:

1. **As a client** (`packages/mcp-client` + `apps/api/src/modules/mcp`). CareerOS connects to official remote MCP servers, such as Dice, Indeed and Upwork, and uses their tools: for example, a read tool as a job source.
2. **As a server** (`packages/mcp-servers`). CareerOS exposes your own data and workflows to MCP clients such as Claude Desktop and Claude Code.

In both directions MCP is an integration protocol, **not a way around permissions**. External platforms keep their own sign-in and terms. CareerOS keeps its own approvals.

```
                       ┌──────────────────────────── CareerOS API (NestJS) ───────────────────────────┐
 Claude Desktop /      │                                                                              │
 Claude Code /   ──────┼─► AuthGuard ──► @TokenScope allowlist ──► services ──► ApprovalsService      │
 other MCP client      │   (cos_pat_ token: read / prepare / send_approved)        (external tier:    │
   ▲                   │                                                              human decision) │
   │ STDIO or          │                                                                              │
   │ 127.0.0.1 HTTP    │   MCP Manager ──► packages/mcp-client ──► official remote MCP servers ───────┼─► Dice, Indeed,
 careeros-mcp ─────────┼─► (REST, Bearer)   catalog · OAuth 2.1 PKCE · tiers · logs · untrusted wrap  │   Upwork (https only)
 (packages/mcp-servers)└──────────────────────────────────────────────────────────────────────────────┘
```

## 1. CareerOS as an MCP client

| Piece | Where | What it does |
| --- | --- | --- |
| Catalog | `MCP_CATALOG` in `apps/api/src/modules/mcp/mcp.ts` | Official servers only, each with an endpoint and auth type: Dice (none), Indeed (OAuth), Upwork (OAuth). Unknown servers are never installed just because their name contains LinkedIn or Indeed. |
| Custom servers | MCP Manager → Add | https only. Private, loopback, link-local and metadata addresses are refused (DNS is resolved and checked). You must acknowledge that the server is third-party before connecting. |
| Connection | `packages/mcp-client` (official TypeScript SDK, Streamable HTTP) | Connect, list tools, call a tool, with a timeout per call. |
| OAuth | `packages/mcp-client` + `apps/api/src/modules/mcp` | Protected-resource and authorization-server discovery, dynamic client registration, PKCE (S256), and minimal scopes (Indeed: job search and company details only). Tokens are encrypted at rest (AES-256-GCM), never returned by the API, and never logged. |
| Tool tiers | `mcp_tools` | Each discovered tool is classified as `read`, `prepare` or `external` (from its annotations and name). External tools are **off by default**. |
| Permissions | MCP manager | Per tool: *Allowed*, *Ask every time* or *Blocked*. A tool that changes something can only be *Ask every time* or *Blocked*; it can never be *Allowed*. |
| Test | `POST /mcp/servers/:id/test` | Connects, sends a ping and records the time and result. It calls no tool. |
| Calls | `mcp_execution_logs` | Every call is logged, with secrets in the arguments redacted. Results are wrapped as **untrusted** before any agent or UI sees them. An external tool runs only with an approval bound to the exact arguments. |
| As a job source | `job-sources` | A read tool can be a source ("sources are data"). It is paced, guarded by the circuit breaker, and counted in the daily report like any other source. |
| Revoke | MCP Manager | Disconnect with revoke clears the stored credentials. Removing a server deletes its tools. |

Verified live on 2026-12-21:

- **Dice:** connected, with 3 read tools; searches returned real jobs.
- **Indeed and Upwork:** OAuth metadata and client registration work, and CareerOS builds a valid PKCE sign-in link. Checked again on 2026-12-28: both gave CareerOS a client number. Indeed accepted the sign-in request and went on to its login page; both then ask for a real browser, so the rest needs you. Their tools appear only after **you** sign in.

See [MCP_INTEGRATIONS.md](MCP_INTEGRATIONS.md).

## 2. CareerOS as an MCP server

| Piece | Where | What it does |
| --- | --- | --- |
| Servers | `packages/mcp-servers/src/tools.ts` | `jobs`, `profile`, `match`, `apply`, `outreach`, `notify`: 46 tools, or `all`. Each tool declares its tier; read tools carry `readOnlyHint`. |
| Transport | `src/bin.ts`, `src/server.ts` | STDIO by default. `--http` serves stateless Streamable HTTP on **127.0.0.1 only**. It requires a secret of at least 24 characters, compared in constant time, refuses non-local Host and Origin headers, limits bodies to 1 MB, and accepts only `POST /mcp`. |
| API client | `src/client.ts` | Calls the REST API with a `cos_pat_` token. The API URL must be https or localhost, so a token never travels in clear text. API errors become `isError` tool results with code and status. |
| Access tokens | `apps/api/src/modules/auth/auth.ts` (`AccessTokenService`) | Created in Settings and shown once. Only the SHA-256 hash is stored. Each token has scopes `read`, `prepare` and/or `send_approved`, an expiry of 7–365 days, and can be revoked; there are at most 10 active per account. |
| Allowlist | `@TokenScope(scope)` on routes | A token reaches only marked routes. Unmarked routes give 403 `TOKEN_NOT_ALLOWED`; a missing scope gives 403 `TOKEN_SCOPE_MISSING`. Session-only areas: settings, accounts, the MCP Manager, OAuth, approval **decisions**, deleting data, managing tokens, portfolio review and publishing. |
| Extra limits | applications | With a token, status can only move between early states. "Applied", "submitted" and later stages, and `appliedAt`, are refused. |
| Data minimisation | `get_career_profile` | Email, phone and salary figures are removed. Unreviewed CV extracts are left out of skills by default. |
| Untrusted text | `get_job_details` etc. | Third-party text (job descriptions) is wrapped in `UNTRUSTED` tags, and the server instructions tell the client to treat it as data. |

### The approval rule, end to end

An agent can **prepare** an external action, but can never **approve** one:

1. The agent calls a prepare tool, such as `create_email_draft` or `POST /portfolio/publish`. CareerOS creates an approval holding the exact payload and its hash, with `requestedBy: ai`.
2. You open **Approvals** in the web app (session cookie and CSRF) and approve. CareerOS shows a one-time code that is valid for 15 minutes.
3. The action runs only with that code and an identical payload (`ApprovalsService.consume`). For email, you hand the code to the client for `send_approved_email`. For portfolio pull requests, the web app runs it directly. The code works once.

Applications are never submitted by any tool. `submit_application_if_authorized` returns `not_available` unless a verified official channel exists, and none does today for job boards.

## Tests

| Test | Kind |
| --- | --- |
| `packages/mcp-client/src/mcp-client.test.ts` | Real MCP SDK server on 127.0.0.1 |
| `packages/mcp-servers/src/servers.test.ts` | Fake API (mocked) with the real SDK client over in-memory and HTTP transports |
| `apps/api/test/v2.e2e-spec.ts` | Real API and MongoDB. Covers: catalog, URL guards, tiers, logs, approvals, MCP tool as a job source, revoke; tokens and scopes; all six servers against the real API; portfolio with a fake GitHub API |
| Live | Dice connected and searched; Indeed and Upwork OAuth discovery and registration; `careeros-mcp` over STDIO against the running API with a read token (search, profile, gaps; prepare refused), then revoked |

See [MCP_SERVERS.md](MCP_SERVERS.md) for setup in Claude Desktop and Claude Code.
