# Freelance pipeline and Upwork (v2 M9)

`/freelance` tracks freelance and contract work on a board with four columns: New, Proposal, Talking and Closed.

## Statuses

Discovered → Interested → Proposal preparing → Proposal ready → **Proposal sent** → Discussion → Negotiation → Won / Lost → Archived.

- Only the next sensible moves are offered; skips such as Discovered → Won are refused.
- **Proposal ready** needs a proposal with no must-fix issues.
- **Proposal sent** is reached only through **I submitted this proposal → Yes, I submitted it**, after you submitted it yourself. A sent proposal is locked.
- Every move is kept in the project's history.

## Adding projects

- **From a discovered job:** use **Add to freelance pipeline** on freelance and contract job cards. Title, client, platform, link, and the budget, duration and deadline *as published* are copied, and the same job is never added twice.
- **By hand:** title, client, platform, budget as the client wrote it, duration, deadline, an https link and notes.
- A project is flagged when its deadline passes and no proposal has been sent yet.

## Proposals

**Write 3 versions** uses message type E from the [message generator](MESSAGE_GENERATOR.md). Proposals use only verified skills, projects and links, ask for what is needed to estimate, and **never contain a price or timeline**. Add your own rate if you want to.

Edits are checked as you type for invented numbers, links and placeholders.

## Upwork (official MCP)

Checked from this environment on 2026-12-21:

| Check | Result |
| --- | --- |
| `https://mcp.upwork.com/.well-known/oauth-protected-resource` | 200, resource `https://mcp.upwork.com/mcp` |
| `https://mcp.upwork.com/.well-known/oauth-authorization-server` | 200: authorize at `www.upwork.com/ab/account-security/oauth2/authorize`, PKCE S256, dynamic client registration |
| `POST /mcp` without a token | 401 with `WWW-Authenticate: Bearer … resource_metadata=…` (standard MCP OAuth) |
| Dynamic client registration | 201 (a public client with a localhost redirect) |
| CareerOS **Add → Connect** in the MCP Manager | `needs_auth`, with an authorization URL to Upwork's sign-in (PKCE and resource indicator) |
| Tool list | **Not verified:** needs a signed-in Upwork account |
| `www.upwork.com/ai/mcp` (documentation page) | Blocked by Cloudflare from this environment; its terms were not read here |

When you sign in, CareerOS lists Upwork's tools. Read tools are on by default and can be used as a job source. Tools that submit proposals or send messages stay off until you turn them on, and each call needs your approval of the exact payload. Until a submit tool has been tested with your account, proposals are submitted by you on Upwork and confirmed here.

The OAuth redirect goes to the CareerOS instance you are using (`MCP_OAUTH_REDIRECT_URI`), so sign in from a browser that can reach it, such as CareerOS running on your own machine.

## API

`GET /freelance` (items, counts, allowed next statuses) · `POST /freelance` · `GET/PATCH/DELETE /freelance/:id` · `POST /freelance/:id/proposal` · `POST /freelance/:id/check` · `POST /freelance/:id/mark-sent` · `GET /freelance/upwork`.
