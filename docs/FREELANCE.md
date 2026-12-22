# Freelance work and Upwork

`/freelance` holds your work for clients on one page: the board, the proposal of the chosen lead, and beside it the running projects and the latest invoices. **All projects** and **All invoices** open the full lists. CareerOS writes drafts and keeps the numbers. It never sends a scope, invoice or reminder. A proposal leaves CareerOS only as an email you approved; on a platform you send it yourself and record that you did. Nothing here is legal, tax or accounting advice, and the exported files say so where it matters.

## Leads

The board has seven columns: Lead, Contacted, Discussion, Proposal, Negotiation, Won / in progress and Completed. Lost and archived leads stand below it under *Closed*. Projects that never were a lead have a card too. A card shows the next step you set, else the hours, else the state of the proposal.

New lead → Researching → Contacted → Writing proposal → Proposal ready → **Proposal sent** → In discussion → Negotiating → Won → **In progress** → **Completed**, or Lost → Archived.

- Only the next sensible moves are offered; skips such as New lead → Won are refused.
- **Proposal ready** needs a proposal with no must-fix issues.
- **Proposal sent** is reached when the email you approved went out, or through **I submitted this proposal** after you sent it yourself. A sent proposal is locked.
- **In progress** and **Completed** follow the client project. They cannot be set by hand.
- A lost or archived lead can be opened again. The earlier proposal is kept and you can write a new one.
- Every move is kept in the lead's history.
- A **next step** with a day and time stands on the card and reminds you once.

### Reading the brief

Paste what the client wrote. CareerOS sorts their own sentences into what they ask for, what you hand over, dates, budget and working terms. It lists the skills named, the questions the brief leaves open, and wording to watch, such as open-ended changes or payment only at the end. It quotes; it does not fill gaps. Sorting works by wording, in English.

## Client projects

Start a project from a won lead, or add work you already have. From a lead it takes over the scope and the milestones of the proposal: weeks become dates from the start date, shares become amounts of the agreed price.

| Part | What it does |
| --- | --- |
| Scope of work | Written by you, started from the brief, or suggested by AI. An AI line under *Included* or *What you hand over* must quote the brief, and no line may bring a new figure; the rest is dropped. Export as PDF or Word |
| Agreement | You record the day the client agreed. Changing the scope afterwards keeps the agreed text and asks for a new agreement |
| Estimate | Hours per task from lowest to highest, and money when you set a rate |
| Milestones | Date, amount, done. You are reminded two days before |
| Hours, costs, feedback | Logged by day. Feedback is private unless you mark that it may be quoted |
| Contract | Signing date, terms and a link to the signed copy in your documents |
| Needs attention | Overdue invoices, late milestones, scope or contract not agreed, hours above the estimate, nothing paid yet, work not invoiced |

**Money.** Received, open and overdue come from your invoices and payments. *Earned so far* is what you received, less the tax in it and your costs. *Earned per hour* appears only when hours are logged. Amounts in different currencies are never added together.

## Invoices

- The next number continues your own pattern (`2026-014` → `2026-015`). A number is never used twice.
- You enter tax name and rate. CareerOS does not know which rate applies to you.
- A draft can be edited or deleted. Once you record it as sent, it can only be cancelled.
- Payments can be partial, never more than the open amount.
- PDF files write `INR` instead of `₹`, because the built-in PDF fonts lack that sign.

## Reminders

The daily *Follow-up reminders* task tells you once about an overdue invoice, a milestone due within two days, and a proposal without an answer for seven days.

## Adding leads

- **From a discovered job:** use **Add to freelance pipeline** on freelance and contract job cards. Title, client, platform, link, and the budget, duration and deadline *as published* are copied, and the same job is never added twice.
- **By hand:** title, client, platform, budget as the client wrote it, duration, deadline, an https link and notes.
- A lead is flagged when its deadline passes and no proposal has been sent yet.

## Proposals

A proposal has a message to the client, a scope, milestones (week and share of the payment) and a price.

- **Write a proposal** uses message type E from the [message generator](MESSAGE_GENERATOR.md). It uses only verified skills, projects and links, asks for what is needed to estimate, and **never contains a price or timeline**.
- **Start from the brief** sorts the client's own lines into the scope. **Sort it with AI** does the same with your AI model; a line that does not quote the brief is dropped.
- Price, weeks and shares are yours. CareerOS works out the amounts and says when the shares do not add up to 100%.
- **Risks spotted** quotes the brief or names what is missing, such as nothing listed as not included, or most of the money at the end.
- Every save is a version (the last 30 are kept). Two versions can be compared line by line, and each one can be exported as PDF or Word.
- If the proposal was changed in another tab, the page says so and lets you decide. No text is lost.
- **Send for my approval** prepares an email to the client's contact, with the PDF attached if you want it. You see it once more and approve or reject it. Any edit ends an open request. The address comes only from your contacts.
- Edits are checked as you type for invented numbers, links and placeholders.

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

See [API_DOCUMENTATION.md](API_DOCUMENTATION.md#added-in-v3-m8) for client projects and invoices.

Leads: `GET /freelance` (items, counts, allowed next statuses) · `POST /freelance` · `GET/PATCH/DELETE /freelance/:id` · `POST /freelance/:id/proposal` · `POST /freelance/:id/check` · `POST /freelance/:id/mark-sent` · `GET /freelance/upwork`.

Proposals: `POST /freelance/:id/plan/suggest` · `GET /freelance/:id/proposal/compare?from=&to=` · `GET /freelance/:id/proposal/export?format=pdf|docx&v=` · `POST /freelance/:id/proposal/send` (makes an approval, sends nothing).
