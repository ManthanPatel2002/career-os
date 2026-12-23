# AI agent architecture

CareerOS works without AI. AI improves parsing, wording and conversation. Scores, counts and rates are always computed by code.

## What "agent" means here

An agent is a named responsibility with a fixed list of tools. There is no autonomous loop: nothing decides on its own to act again, and nothing an agent does can send, submit, publish or delete.

One catalogue (`packages/ai/src/agents.ts`) lists the 24 agents, what each is for, its page and whether it uses a model. One registry (`apps/api/src/modules/agents/tools.ts`) lists their tools. The page **Agent activity** (`/agents`) shows both, with the prompt versions each agent uses and when it last ran.

| Level | Meaning | Who can start it |
| --- | --- | --- |
| `read` | Looks something up in your records | The assistant, for the agents chosen for a question |
| `prepare` | Produces a draft or proposals | You, from a button on the page |
| `external` | Something leaves CareerOS | Only you, through Approvals. The registry holds no code to run it |

## A question, step by step

1. **Routing.** Word rules pick one to three agents (`routeByRules`). Only when no rule matches or too many do, and a provider is allowed to see personal data, a model is asked (`agent_routing`, 15 s limit, answer checked against the list). If that fails, the rules stand. A time phrase such as "last month" does not call for statistics when another agent fits.
2. **Lookups.** The chosen agents' `read` tools run in parallel. Each has an output schema, an 8 s limit and one retry. A tool outside the run's agents is refused. A failed lookup is named in a warning; the rest of the answer stands.
3. **Records.** The knowledge base returns up to six passages (below).
4. **Answer.** With a provider: `chatSystemPrompt` with the profile, the passages and the figures, each marked as data. Whole parts are dropped when the figures exceed 7,000 characters; nothing is cut in the middle. Without one, or if it fails: a plain summary written by each tool from the same data.
5. **Check.** `checkAnswer` removes references to sources that do not exist and lists money, percentages and counts that are not in your data. Warnings are saved with the conversation.

Three agents belong to hiring posts: **Hiring Posts** reads them (a model is optional), **Risk Check** and **Opportunity Lifecycle** work by rules only.

## Follow-ups in the assistant

When a question is about applications or contacts, the answer also carries up to five people who are due a message. The page shows a card for each. A draft is written only when you press the button, from recorded conversations; without one CareerOS refuses instead of inventing a history. An email goes through Approvals; a LinkedIn message is copied and you confirm that you sent it.

## Activity log

Every chat and every draft button marked `@AgentTask` writes one `agent_runs` entry: agents, tools, time, attempts, model, **prompt name and version**, warnings and result (`ok`, `partial`, `failed`). It never holds the question, the answer or a document. Entries are deleted after 180 days, or sooner if you choose so in Settings. **Export log** on the page saves what the filter shows as CSV. Runs in which text from outside tried to give orders are marked *Instructions ignored*. Scheduled work is logged under Automation.

## Prompt versions

`packages/ai/src/prompt-registry.ts` lists the prompts with a version and a fingerprint of the text. A test fails when a prompt changes without a new version. `ai_usage` and `agent_runs` store the version, such as `chat@2`.

## Evaluation

`agent-cases.ts` holds 51 routing questions (45 plain, 6 ambiguous) and 7 answer checks. Unit tests require all plain ones to route correctly. **Test the routing** on the page Agent activity runs the same questions, and asks your provider about the ambiguous ones. These cases were written together with the rules, so they protect against regressions; they do not measure accuracy on questions nobody has thought of.

## Company research

`researchCompany` (`packages/integrations`) reads, for a company on your list: its website, its public job board, its GitHub organisation, Wikidata and Wikipedia. The API adds a sentence from job posts you saved.

- Every finding has the page it came from. It becomes a research note only when you keep it. Dismissed findings are not offered again.
- Wikidata is used only when its official website matches the company's website, so a namesake is not mixed in.
- People are never looked up, and names or contact details on a page are not collected.
- Pages are read over https with robots.txt respected. What could not be read is listed with the reason.
- Text aimed at an AI is not used.
- The summary uses only notes with a source. Points without a valid note, or with a figure the note does not contain, are dropped and counted.

## One door to AI: OpenRouter

`AiService` (`apps/api/src/modules/ai/ai.service.ts`) is the only code that asks a model. It uses `LlmRouter` of `packages/ai`.

**Three classes of text**

| Class | Example | Where it may go |
| --- | --- | --- |
| Public | A job post | Any chosen model |
| Profile | Years and skills, no name or employer | Only models that keep nothing |
| Private | Resume lines, letters, messages | Only models that keep nothing, after you allowed it, with name and contact details taken out |

**Four locks for "Free models only"**

1. A model is chosen only when all prices in OpenRouter's list are 0. A list older than 72 hours is not trusted.
2. The price is checked again right before each request.
3. Each request tells OpenRouter that the highest allowed price is 0.
4. If OpenRouter still reports a cost, all AI stops until you let it go on.

**Work and models.** Each kind of work (understand, read, sort, short, explain, write, report) has its needs, an order of models and a way without AI. A model is used only after it passed a small test. One request costs at most two tries. A waiting time that OpenRouter names is respected.

**Quota.** 50 free requests a day by default. OpenRouter's own count is used where it tells it. The day is split into research, other help and a part kept back. The same question about the same text is answered from memory (`llm_cache`).

Structured answers are checked with zod. A wrong form counts as a failure. Every request is logged in `ai_usage` with model, tokens, cost and work, without the text.

## Knowledge base

| Source | Indexed | Default |
| --- | --- | --- |
| Headline, summary, confirmed profile items | yes | on |
| Achievements | ready, shareable and still backed by evidence | on |
| GitHub repositories, career documents, letters and answers | included, chosen or approved ones | on |
| Applications, interviews, target companies | status, dates, your notes, what they asked, their feedback, kept research | on |
| Goals | title, reason, criteria, steps and reviews | on |
| Contacts | name, role, company, your notes. **Never** email, phone or links; "do not contact" is left out | **off** |

- Switching a source off deletes its passages at once. Deleting a record removes its passages.
- Before each search a signature (count and latest change per collection) shows whether anything changed. If so, only changed entries are embedded again. A search waits up to 5 s; a longer update continues in the background.
- Passages are about 1,200 characters with 150 overlap, stored with source, version and embedding model. Changing the model re-embeds them.
- Search combines vector similarity and MongoDB text search, at most two passages per record. Weakly related passages are left out. Results link to the record.
- Without an embedding model a built-in word hash is used. It matches words, not meaning.

## Untrusted text

Job posts, retrieved passages, web pages and MCP results are wrapped with `wrapUntrusted` and an instruction that they are data. `detectInjection` flags phrases such as "ignore previous instructions"; flagged passages produce a visible warning.

## Rules for generated documents

1. Only facts from your confirmed profile may be used.
2. `checkGrounding` lists organisations, numbers, percentages and years that are not in the profile. The document stays a draft.
3. Unconfirmed facts are excluded.
4. Nothing generated is sent or submitted automatically.

## Adding an agent

Add it to `AGENTS` with its words and page, add at least one `read` tool with an output schema and a `say` text, and add routing cases. Tests check that every read tool has all three and works on real records.

## Local models

`GET /settings/ai/hardware` reports RAM, cores and disk, and recommends a model: 16 GB RAM → `qwen2.5:7b-instruct`; 8 GB → `qwen2.5:3b`; less → embeddings only (`nomic-embed-text`) plus a hosted model with consent.

## Two agents for resumes

*Resume* writes, *Resume Check* judges. They are apart, so nobody judges their own work. The check makes the files, reads them back and compares: that is program code, not a model. A model is asked only for wording (`resume_wording`) and, when you tell it to, for an opinion about clarity (`resume_clarity`), which changes no number.

What a model writes becomes a suggestion with old text, new text and reason. A suggestion with a figure, skill, name, degree, higher role or result that your records do not hold is dropped before you see it. Name, email, phone and address are taken out before the text is sent.
