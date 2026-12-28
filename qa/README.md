# The QA agent

`careerways qa` tests the whole CareerWays app and writes a report. Everything runs in a private copy on your computer. Your real app, your data and the internet are never touched.

## Commands

| Command | What it does |
| --- | --- |
| `careerways qa` | The complete suite, with stand-ins for outside services |
| `careerways qa --quick` | Login, main pages, one journey, all routes without login |
| `careerways qa --full` | The complete suite, then speed (3 times), memory growth, and real checks that you switched on |
| `careerways qa --module=resume` | One area. `--help` shows the names |
| `careerways qa --regression` | Only the tests of earlier bugs |
| `careerways qa --headed` | With a visible Chrome |
| `careerways qa --report` | Opens the last report |
| `careerways qa bugs` | The list of bugs |
| `careerways qa approve QA-0007` | Allows the repair of this bug |
| `careerways qa --fix` | Tests, then repairs what you approved |
| `careerways qa schedule --time 09:00` | Runs every day at this time. `--status`, `--off` |

Result for scripts: 0 = no open finding, 1 = findings, 2 = could not run, 130 = stopped by you. Ctrl+C stops everything that was started, and nothing else.

## What a bug goes through

`TRIAGED` → you approve → `APPROVED` → `IN_PROGRESS` → `FIXED` (by the Developer Agent) → `VERIFIED` (only by the QA system). If it comes back, it is `REOPENED`. If the repair fails, it is `BLOCKED` with the reason.

For a CRITICAL or security bug, `--fix` first writes only a plan. Read it with `careerways qa bugs QA-0007`, then allow the repair with `careerways qa approve QA-0007 --confirm`.

A repair waits on a branch such as `qa/fix-QA-0007`. Nothing is pushed or merged. The report names the command to look at it.

The Developer Agent uses Claude Code (`claude`) with your own login. Each repair costs at most the amount in `developer.budgetUsd`.

## Settings

The normal values are in `config/settings.json`. Write only what you want to change into `config/settings.local.json`; it is not in Git. Example:

```json
{ "realChecks": { "github": true }, "daily": { "time": "18:00" } }
```

- `source`: `auto` takes the program files out of your Docker images, or the build of this folder when there are no images. `build` and `image` choose one.
- `realChecks`: `openrouter`, `jobSites`, `github`. They only read public pages, only with `--full`.
- `--ai` needs the line `OPENROUTER_API_KEY` in your terminal. The key in the app's `.env` is not read.

## Where things are

| Folder | What |
| --- | --- |
| `reports/latest` | The last report. Open `index.html`. Not in Git |
| `.local` | Bug list, history, working files. Not in Git |
| `docs` | Four documents written from the code: `pnpm --filter @careeros/qa run docs` |
| `tests` | The new tests. `src/world` holds the stand-ins for outside services |
| `scenarios/rules.json` | The business rules with their sources |
| `scenarios/questions.json` | Questions for you, where the right behaviour is not written down |

## Adding a test

Put it into the folder that fits, for example `tests/rules`, and tag it with its area: `{ tag: ['@freelance', '@sev-medium'] }`. New pages and routes need no test of their own to be opened and checked; they are found in the code.

## Testing the QA system

```bash
pnpm --filter @careeros/qa test        # unit tests, also part of "pnpm -r test"
pnpm --filter @careeros/qa self-test   # builds ten faults into the private copy; all must be found
```
