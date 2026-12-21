# AI agent architecture

CareerOS works fully without an LLM. When a provider is configured, it improves parsing, writing and conversation, but numbers (match scores, analytics) are always computed deterministically.

## Agents

| Key | Agent | Does | Uses LLM |
| --- | --- | --- | --- |
| `orchestrator` | Career Researcher | Classifies intent, gathers state from specialists, retrieves documents, answers with sources | optional |
| `profile` | Profile Agent | Resume parsing, GitHub import, verification states | optional |
| `discovery` | Job Discovery Agent | Runs permitted sources, normalises, de-duplicates | no |
| `matching` | Matching Agent | Deterministic score, explanation, gaps | explanations only |
| `resume` | Resume Agent | Tailored resume versions | optional |
| `application` | Application Agent | Cover letters, answers, tracker, follow-ups (never submits) | optional |
| `outreach` | Recruiter Outreach Agent | CRM, outreach drafts (never sends) | optional |
| `interview` | Interview Coach | Question sets, answer feedback, weak areas | optional |
| `analytics` | Analytics Agent | Funnel, sources, gaps, reports | no |
| `automation` | Automation Agent | Schedules, retries, catch-up | no |

The orchestrator is a router, not an autonomous loop: `classifyIntents` (keyword rules) selects agents; `gather` reads their state from MongoDB (top matches, follow-ups, upcoming interviews, skill gaps …); `KnowledgeService.search` retrieves up to 6 chunks; the answer is produced by the LLM with `chatSystemPrompt`, or by `offlineAnswer` from the same state. The reply lists the agents used, the sources (`[S1]…`) and suggested pages. No agent can send, submit or delete anything.

## LLM router

`LlmRouter` picks providers in this order: per-task routing → default → fallbacks. For each request it skips:

- disabled providers;
- hosted providers without `allowPersonalData` when the request contains personal data (resume, profile, applications). Local Ollama is always allowed.

Failures fall through to the next provider and are logged to `ai_usage` (task, provider, tokens, latency, estimated cost, ok). Structured tasks ask for JSON, parse it leniently and validate it with zod; invalid output counts as a failure.

## RAG

- **Indexed:** profile, profile items, included GitHub repositories, approved application documents, career documents you uploaded with indexing on, and interview prep sets. Chunks of ~1200 characters with 150 overlap, stored in `knowledge_chunks` with the embedding model name and the source version (re-indexed when the source changes).
- **Retrieval:** dense cosine similarity when an embedding model is available, merged with MongoDB text search; lexical-only without embeddings.
- **Untrusted data:** retrieved text and job descriptions are wrapped in clearly delimited blocks (`wrapUntrusted`) with an instruction that they are data. `detectInjection` flags phrases such as "ignore previous instructions", role markers or requests for secrets; flagged sources produce a visible warning in the chat.

## Grounding rules for generated documents

1. Only facts from the `GenerationContext` (your profile) may be used.
2. `checkGrounding` lists organisations, numbers, percentages and years in the output that are not in the profile; these are shown as warnings and the document stays a draft.
3. Unverified (extracted) facts are excluded unless you confirm them.
4. Nothing generated is sent or submitted automatically.

## Local model guidance

`GET /settings/ai/hardware` reports RAM, cores and disk, and recommends a model: 16 GB RAM → `qwen2.5:7b-instruct`; 8 GB → `qwen2.5:3b`; less → embeddings only (`nomic-embed-text`) plus a hosted model with consent.
