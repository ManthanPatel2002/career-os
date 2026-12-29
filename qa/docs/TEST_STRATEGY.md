<!-- Written by "pnpm --filter @careeros/qa run docs". Do not change it by hand. -->
# Test strategy

## Three layers in one report

1. **The tests that the project had already**: 128 files with 1262 written cases. They run unchanged against a database of their own.
2. **Journeys** in Chrome: eleven complete workflows. The twelfth, a daily run, is this system itself.
3. **Checks made from the code**: every route, every page, every input rule. A new page or route is in the next run by itself.

## Folders of the new tests

| Folder | What | Files |
| --- | --- | --- |
| `qa/tests/api` | Every route: without login, own record, record of another person, wrong input; the record in the database | 3 |
| `qa/tests/integrations` | Gmail, GitHub, MCP, web search, OpenRouter and every job site against stand-ins | 2 |
| `qa/tests/journeys` | Complete workflows in Chrome | 2 |
| `qa/tests/last` | Computer off, database away, queue away, restart. They run alone | 1 |
| `qa/tests/pages` | Every page on desktop and phone: errors, failed requests, width, accessibility, keyboard | 1 |
| `qa/tests/real` | Real services, only when you switch them on | 1 |
| `qa/tests/regression` | One test for each repaired bug | 1 |
| `qa/tests/rules` | The rules of BUSINESS_LOGIC_MAP.md | 2 |
| `qa/tests/scenarios` | Unusual situations: double click, slow network, long text, two tabs | 2 |
| `qa/tests/security` | Login, sessions, separation of persons, files, addresses, hidden orders, keys | 2 |
| `qa/tests/speed` | Pages, routes, a large research, memory. Only with --full | 1 |

## How a result is judged

- Passed or failed comes only from checks. AI never decides it.
- A failed test runs once more. Failed twice: confirmed bug. Failed, then passed: unreliable test. Exception: requests at the same moment. There one failure is enough, because such a fault shows only now and then. The copy or Chrome was gone: failure of the test system.
- Another person's data, a hole in the login, lost data and a shown key are always CRITICAL.
- Where the right behaviour is not clear, the test system asks you instead of inventing a rule.
- A service that was tested only with a stand-in is NOT VERIFIED.

## The private copy

Own ports, own database, own queue, own files, made-up keys. Four locks refuse your real database, your ports, a foreign database name and real keys. An internet guard under the server, the worker, the website and Chrome refuses every outside address and writes the attempt down.

## The ten agents

| Agent | Duty | May use only |
| --- | --- | --- |
| Codebase Agent | Builds the project map from the code: pages, routes, input rules, collections, schedules, sources, open markers, buttons without a server part, routes without a page. | map.build, git.changes |
| Browser Agent | Uses the real pages in Chrome like a person, on desktop and phone, and watches for errors inside the page. | tests.choose, results.read |
| Server Agent | Calls every route: without login, with wrong input, with another person's record, with correct input, twice at once; then looks into the database. | tests.choose, results.read, requests.read |
| Business Rules Agent | Checks the rules of BUSINESS_LOGIC_MAP.md. Every rule names the document or the code it comes from. | tests.choose, results.read, rules.read |
| Connections Agent | Tests OpenRouter, job sources, Gmail, GitHub, MCP, files, Redis and schedules against stand-ins. Real services only when you switched them on. | tests.choose, results.read |
| Security Agent | Login, sessions, separation of persons, uploads, inside addresses, hidden keys, orders in foreign text, limits. Only against the private copy. | tests.choose, results.read, guard.read |
| Regression Agent | Keeps the bug list: bugs that come back, bugs that are gone, unreliable tests, comparison with earlier runs. | tests.choose, bugs.record, history.compare, history.keep |
| Report Agent | Summary, details, bug list, pictures and traces. Writes only what was counted. | report.write |
| Orchestrator | Reads the command, plans the run, starts the other agents, avoids double work, collects the results. | plan.make, computer.look, source.prepare, services.start, copy.start, copy.check, copy.stop, chrome.check, tests.jobs, tests.run, facts.read, coverage.count, ai.ideas |
| Developer Agent | Repairs approved bugs in a separate copy of the code. The QA system proves the repair. | code.copy, claude.plan, claude.repair, change.judge, tests.prove, code.keep |

## How the QA system itself is tested

- Unit tests in `qa/unit`.
- `node qa/scripts/self-test.mjs` builds ten faults into the private copy. Each must be found with the right area and severity. In the healthy app nothing may be found.

## Security: the OWASP testing guide as a checklist

Only against the private copy, never against an outside service. "Done" means that there is a check, not that the app is free of faults.

| Part of the guide | State | What is checked, or why not |
| --- | --- | --- |
| Information gathering | done | The app is known: every route and page comes from the code. Errors say nothing about the inside |
| Configuration | done | Protective headers, no program text or stack in an answer, no path out of the folders |
| Transport (TLS) | not possible | The app runs at 127.0.0.1 without a certificate. A server on the internet needs its own check |
| Identity: sign-up, roles | done | Second account with the same address, more rights through a form. The app has no roles between persons |
| Login | done | Weak password, lock after wrong passwords, no hint which part was wrong, the lock screen |
| Access to records | done | Every route with a record: asked by another person and without login |
| Session | done | Cookie that a page cannot read, fingerprint only in the database, logout, expiry, made-up cookies, requests from another page (CSRF) |
| Input: script in text (XSS) | done | Names, jobs, notes, messages |
| Input: orders for the database | done | Mongo operators in body and address, slow search patterns |
| Input: SQL, LDAP, XML | not needed | The app uses none of them. Word files are XML inside; they are read by a library, which was not attacked |
| Input: programs and paths | done | MCP servers cannot start a program, names of files and backups lead nowhere else |
| Requests to inside addresses (SSRF) | done | Private and local addresses, also after a redirect |
| Files | done | Judged by content, too large, photo written anew |
| Error handling | done | Database away, queue away, too large, wrong form |
| Weak cryptography | partly | Saved keys never come back in an answer, export or log. The methods themselves were read, not attacked |
| Business rules | done | Rules with sources, two requests at the same moment, a yes that counts once |
| In the browser | done | Errors, foreign addresses, headers. Clickjacking through the headers |
| Orders hidden in foreign text (prompt injection) | done | Posts, jobs and AI answers from a stand-in. A real model can behave differently |
| Known weaknesses of packages | not possible | The private copy has no internet. By hand: pnpm audit |
| Load and denial of service | partly | The limit of 300 requests a minute. No load test, because it could stop your computer |

## Not covered

- Safari and Firefox.
- Whether a text is well written.
- Unnecessary redraws inside React.
- Real accounts of Gmail, paid job sites and other services.
