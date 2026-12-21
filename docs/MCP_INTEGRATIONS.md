# MCP integrations: what is connected and how it was verified

CareerOS uses the Model Context Protocol through `packages/mcp-client` (official TypeScript SDK,
Streamable HTTP + STDIO). This page records what was **actually tested**, from where, and when.
"Mocked" and "live" results are kept apart.

## Official servers

| Server | Endpoint | Auth | Status | Verified on |
| --- | --- | --- | --- | --- |
| **Dice** | `https://mcp.dice.com/mcp` | none | **Live and working.** Connected, 3 tools discovered (`search_jobs`, `get_job_details`, `get_company`, all classified *read*). `search_jobs` returned real listings (≈10 s). Used as a job source (see below). | 2026-12-21, from the CareerOS API in the cloud build container |
| **Indeed** | `https://mcp.indeed.com/claude/mcp` | OAuth 2.1 + PKCE (`secure.indeed.com`) | **Sign-in reachable; not yet signed in.** CareerOS registers itself as an OAuth client (dynamic registration) and builds a PKCE sign-in link asking only for `job_seeker.jobs.search job_seeker.company.details.read offline_access` (no profile access). The last step needs you to sign in to Indeed in a browser on the machine where CareerOS runs. Tools are unknown until then. | 2026-12-21 |
| ZipRecruiter | not published as a URL CareerOS can verify | — | Not added. | — |
| Upwork | URL not confirmed | OAuth | Not added; planned for the freelance milestone after its endpoint and terms are confirmed. | — |
| LinkedIn, Naukri | **No official job-seeker API or MCP exists.** | — | Not connected. Assisted mode only (saved searches, pasted posts, drafts, tracking). Community "LinkedIn MCP" servers use your cookies or scraping and are not used. | — |

### Indeed: what was learned

- The server's protected-resource metadata lists four scopes. The SDK copies all of them into client
  registration, and Indeed rejects registration that carries any scope
  (`invalid_client_metadata: Requested scopes are invalid or not supported`).
- CareerOS therefore registers **without** a scope and asks for the minimal scopes on the sign-in
  page. Registration then succeeds.
- The endpoint path contains `/claude/`. Whether Indeed's sign-in page accepts a client other than
  Claude is only known after a real sign-in; CareerOS reports the result honestly either way.

## Dice as a job source ("sources are data")

Added from the UI/API as a custom source of type `mcp_tool`:

```json
{
  "type": "mcp_tool",
  "label": "Dice (official MCP): remote Node/React",
  "tool": "search_jobs",
  "args": { "keyword": "Node.js React TypeScript", "workplace_types": ["Remote"], "jobs_per_page": 30, "posted_date": "SEVEN" },
  "itemsPath": "data",
  "defaultLocation": "Remote (country not stated; Dice is US-focused)",
  "fields": { "id": "guid", "title": "title", "url": "detailsPageUrl", "company": "companyName",
              "location": "jobLocation.displayName", "description": "summary", "postedAt": "postedDate",
              "remote": "isRemote", "salary": "salary" }
}
```

First live run: **30 fetched, 30 new, 0 errors** (3 s). Dice's remote jobs have no country, so they are
labelled "country not stated" and are **not** treated as open to India (tier 6, not tier 4).

## Rules enforced by the MCP manager

- Adding a server is your approval to connect. Untrusted servers never auto-connect.
- Tools get a tier: **read**, **prepare**, **external**. A tool named like `send`/`submit`/`apply`/`post`
  is external even if the server claims it is read-only.
- Default switches: read tools of official/verified servers on; everything else off.
- External tools need a one-time approval bound to the exact arguments (changing them after approval
  is refused), valid for 15 minutes. Agents and automations can request approval but cannot grant it.
- Only https remote servers on public hosts. STDIO only with `MCP_ALLOW_STDIO=true` and a server you
  marked verified.
- OAuth tokens and API-key headers are AES-256-GCM encrypted, never returned by the API, never logged.
  Revoke deletes them.
- Tool output is untrusted data: size-limited, scanned for instruction-like text (flags shown in the
  UI and logs), fenced before it reaches an LLM, and never triggers an action by itself.
- Every call is logged in `mcp_execution_logs` with redacted arguments, tier, caller, outcome, time
  and size.

## Tests

| Test | Kind | Result |
| --- | --- | --- |
| `packages/mcp-client/src/mcp-client.test.ts` | Real MCP server (SDK) on 127.0.0.1, no external network | 4/4 pass |
| `apps/api/test/v2.e2e-spec.ts` | API + MongoDB + real local MCP server: register, connect, tiers, read call, logs redaction, approval flow (payload change refused, one-time token, reject), MCP tool as job source, URL guards, revoke | 9/9 pass |
| Dice live | Live, external | Connected, 3 tools, search returned real jobs, 30 imported |
| Indeed live | Live, external | Registration + PKCE sign-in link OK; sign-in itself not done |
