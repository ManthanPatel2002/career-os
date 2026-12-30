# Update the PC to the redesign and test it

For a Claude session that runs **on the owner's PC**. This is step R9 of [REDESIGN_PLAN.md](REDESIGN_PLAN.md). Use plain, short sentences: the owner is not a native English speaker.

If `docker inspect careeros-api-1` finds nothing, or `~/.config/careeros/master.key` does not exist, this is not the PC. Stop and say so.

## What is known

- CareerOS runs with Docker Compose, project name `careeros`: web http://localhost:3000, API http://localhost:4000, its MongoDB on 127.0.0.1:27018. The computer's own MongoDB on 27017 belongs to something else. Do not touch it.
- The master key is in `~/.config/careeros/master.key`. Never print, copy or change it. One exception: the owner starts `move.sh`, which puts it into an encrypted file ([MOVE_TO_ANOTHER_PC.md](MOVE_TO_ANOTHER_PC.md)).
- `docker-compose.override.yml` holds settings of this PC and is not in git. Work in the folder from which the running containers were started: `docker inspect careeros-api-1`, label `com.docker.compose.project.working_dir`.
- The PC probably still runs version 2 or 3. Both updates to the redesign, and the way back, were rehearsed in Docker without losing a record.
- The PC has about 6.6 GB of memory. Build one image at a time.

## Steps

1. **Look.** `git status`, commit, containers, free disk space, free memory. If there is uncommitted work, tell the owner and stop. Write down the commit: it is the way back.
2. **Get the new code, do not start it yet.** `git fetch origin`, then `git switch feature/ui-redesign`. The old version keeps running.
3. **Backup with the new script.** `infrastructure/scripts/backup.sh`. The script of version 2 leaves out the uploaded files, so step 2 comes first. It must print "Backup written to …" and the number of uploaded files. Then write down the number of records per collection, counts only.
4. **Update.** `docker compose build api`, then `worker`, then `web`, then `docker compose up -d`. Wait until http://localhost:4000/api/v1/health answers. Look for errors in the logs of `api` and `worker`.
5. **Compare.** No collection may have fewer records, except `sessions`. From version 2, `automation_rules` grows by 4. If something is missing, go back and tell the owner:
   `docker compose stop api worker web`, `infrastructure/scripts/restore.sh <backup folder>`, `git switch --detach <old commit>`, `docker compose up -d --build`.
6. **Sign-in.** Open a visible browser window that you can control (Playwright, installed outside the repository, with its own empty profile folder outside the repository). The owner types the password there. Never ask for it in the chat. Do not print cookies or keys. Delete that profile folder at the end.
7. **Pages.** Open every page of the table in section 2 of [REDESIGN_REPORT.md](REDESIGN_REPORT.md), in desktop and phone width. Each one loads, shows the owner's real records or a clear empty state, and has no failed request.
8. **Scenarios.** Go through section 3 of that report as far as it is possible here, in both directions. Every record you create starts with `TEST`. Do not change or delete records of the owner. Do not use "Delete everything" or "Restore" in the app here: both were tested in the cloud. Run one real scan with the job sources that are switched on.
9. **Services.** For Gmail, GitHub, Indeed, Upwork, Adzuna, Jooble and OpenRouter: does the page say honestly whether it is connected? Test a connected one for real, reading only. List what is missing and where the owner enters it.
10. **Clean up.** Remove the `TEST` records. Compare the counts with step 5 and explain each difference.
11. **Report.** Add a section "Tested on the owner's PC" to `docs/REDESIGN_REPORT.md`: every page and scenario as passed, failed and fixed, or not testable with the reason. Update its section 7. Commit and push `feature/ui-redesign`.

## Rules

- No email, message or application goes to anyone. The only exception is one email to the owner's own address, after they say yes to it.
- Never submit an application. Never get around a CAPTCHA or a login.
- The repository is public. Nothing personal goes into it: no name, email address, phone number, resume text, pictures of real records, keys.
- A small, clear fault: fix it with a test. Anything bigger: describe it in the report.
- Push only `feature/ui-redesign`. Do not merge into `main`: the owner decides that after their review.

## The update to hiring posts (branch `feature/social-hiring`)

The owner approved this update on 2026-12-23. `main` holds the same version. The steps above stay the same, with these differences:

- Step 2: `git switch feature/social-hiring`. The version before is `feature/ui-redesign`.
- Step 3: make the backup with the scripts of the new branch. Its `restore.sh` empties the database before it fills it, so the way back leaves nothing of the new version behind.
- Step 5: only `source_records` and `opportunity_merges` are new, both empty at first. In `jobs` the fields `origin` and `wasKind` are added, and openings from posts get their real kind of work. The log of `api` says "Marked N openings as read from a post". No collection may have fewer records, except `sessions`.
- The matches of these openings are worked out again.
- Step 7: also open *Hiring feed*, *Accounts & capabilities* and *Analytics → Jobs*.
- Step 8: add a `TEST` post with an invented name and an `example.com` address, accept it, and remove it again. Leave Mastodon, Bluesky and Gmail alerts off unless the owner wants them on.
- Browser button, Gmail label and filter: the owner does these steps, see [HIRING_POSTS.md](HIRING_POSTS.md).
- Step 11: write the result into section 9 of [SOCIAL_DISCOVERY_REPORT.md](SOCIAL_DISCOVERY_REPORT.md) and push only `feature/social-hiring`.

The way back needs the backup. The old version also ran on the upgraded data in the rehearsal, but posts without a score and the new contact statuses are unknown to it.

## The update to the Resume studio (branch `feature/resume-studio`)

**Only after the owner has said yes to this update.** The steps above stay the same, with these differences:

- Step 2: `git switch feature/resume-studio`, or `main` if it was merged. If the PC still runs the redesign, this update also brings the hiring posts: the section above counts too.
- The image of the API is about 900 MB, before about 620 MB. Check the free space first.
- Step 5: `resume_versions`, `resume_exports`, `resume_checks` and `resume_suggestions` are new. The log of `api` says "Copied the facts into N resumes and fixed M approved ones". `resume_versions` has M records, the other three are empty. In `resumes` only `facts` is added. No collection may have fewer records, except `sessions`.
- Step 7: also open *Resume studio* with all its tabs, one resume with form and preview, and the page of one application.
- Step 8: make a resume named `TEST`, download PDF and Word, open both, run the check, then delete it. Do not approve or change a resume of the owner. Attach nothing to a real application.
- Step 11: write the result into section 14 of [RESUME_STUDIO_REPORT.md](RESUME_STUDIO_REPORT.md).

The way back needs the backup and was rehearsed. Files made by the new version stay in the storage folder under `exports/`; they do no harm.

## The update to the AI Job Researcher (branch `feature/ai-researcher`)

**Only after the owner has said yes to this update.** The steps above stay the same, with these differences:

- Step 2: `git switch feature/ai-researcher`, or `main` if it was merged. If the PC runs an older version than the Resume studio, the sections above count too.
- Step 3: write down the old commit and keep the backup. The way back needs it.
- Step 5: `automation_rules` grows by 2 for each account (08:00 and 15:00). `research_runs`, `research_events`, `research_sync`, `raw_items`, `llm_models` and `llm_cache` are new and empty. The log of `api` says "Scored N jobs again". Scores change, because words in a title no longer count as skills and a listing that says too little has no score. A scan that hung is now *Interrupted*. No collection may have fewer records, except `sessions`.
- **Ollama and Anthropic are no longer used.** Their entries stay stored, switched off. If the owner used Ollama, tell them before the update: until they enter an OpenRouter key, templates write the texts. The `ollama` container is not needed any more. Do not remove it or its models without asking.
- Step 7: also open *AI Job Researcher* with *History*, *AI models* with its four tabs, and the ten views on *Job research*.
- Step 8: run one research with the owner's own sentence. Watch the steps, open one result and its original page. Press nothing that sends. Then delete the research under *History*.
- Step 9: the owner enters an OpenRouter key under **AI models → Add key**. Never ask for it in the chat. Then *Test connection and models*. Write down which free models passed, and run one research with AI. This was **not** tested in the cloud, because there was no key.
- Step 11: write the result into section 24 of [AI_RESEARCHER_REPORT.md](AI_RESEARCHER_REPORT.md).

The way back was rehearsed. The old version also runs on the new data, but does not know the researches.

## The update with keys and sources (branch `feature/keys-and-fixes`)

**Only after the owner has said yes to this update.** The steps above stay the same, with these differences:

- Step 2: `git switch feature/keys-and-fixes`, or `main` if it was merged. If the PC runs an older version than the AI Job Researcher, the sections above count too.
- Step 4: before `docker compose up -d`, put the owner's keys in place. They have a file with them, usually `~/Downloads/Keys.txt`; ask where it is, never for the keys. Run `infrastructure/scripts/setup-keys.sh <file> --no-start`. It prints names only. Do not open, print or copy the file or `.env`. Ask the owner to delete the file afterwards.
- Step 5: nothing new in the database. No record may be missing.
- Step 9: test for real, each one in the app: **AI models → Test connection and models**; **Job sources → Jooble → Enable → Test** ("Key accepted by in.jooble.org"); **Portfolio & GitHub** with the owner's user name; Gmail only if a Google client is in `.env`. For Indeed and Upwork open **MCP manager → Sign in** and let the owner sign in and decide. Write down what each service answered. If one refuses, do not look for a way around it.
- Step 11: write the result into section "Tested on the owner's PC" of [AI_RESEARCHER_REPORT.md](AI_RESEARCHER_REPORT.md).

The way back is only the old commit: this update changes no records when it starts.

## The update with the repairs of the QA agent (`main`, after `957c0f5`)

The steps above stay the same, with these differences:

- Only one session does this work. Another open session of the same folder stays quiet until it is done.
- Step 2: `git fetch origin main`, then `git merge --ff-only origin/main`. Write down the old commit first.
- Step 4: this update has security repairs, so do it before you install the QA agent. Before each build look at `free -m`. When less than about 1.5 GB is available, ask the owner to close programs, and do not stop programs of other projects yourself.
- Step 5: nothing new in the database, no new setting. No record may be missing, except in `sessions`.
- Steps 6 to 9 need the sign-in of the owner. When they are not there, say so in the report and go on with the rest.

The way back is the old commit and the backup.

## Installing the QA agent

**Only after the owner has said yes.** It changes nothing in the running app and nothing in the database. The branch also holds small repairs of the app; those arrive only when the app is updated with the steps above.

1. Look first, write the result down: `docker ps`, `free -m`, `df -h ~`, `git status`, `git log --oneline -1`. Uncommitted changes of the owner: stop and ask.
2. Note the old commit: `git rev-parse HEAD`. The QA agent is part of `main`: `git fetch origin main && git switch main && git merge --ff-only origin/main`. The containers keep running.
3. `node --version` must be 22.12 or newer. `pnpm install --frozen-lockfile`.
4. Build one after another, and look at `free -m` before each: `pnpm -r --filter "./packages/*" --workspace-concurrency=1 run build`, then `pnpm --filter @careeros/api run build`. Do not run `next build` on this PC.
5. `node qa/scripts/install.mjs`, then in a new terminal `careerways qa --help`.
6. Close other heavy programs. `careerways qa --quick`. It must say that the four locks are closed. Look afterwards: `docker ps` shows the same containers of `careeros` as before, and the app still opens at port 3000.
7. The report says which version was tested. When the images are older than the code, it says so. That is right until the app is updated. Until then the run also finds bugs that are repaired in the code but not yet in the running app; the list is in [QA_REPORT.md](QA_REPORT.md), point 7. That is not a fault of the installation.
8. `careerways qa` for the complete suite, once, with time.
9. Only if the owner wants the daily run: `careerways qa schedule --time 09:00`.
10. Write into section "On the owner's PC" of [QA_REPORT.md](QA_REPORT.md): time, memory, result, and whether Google Chrome was used. No open HIGH, CRITICAL or security bug goes into that file, because the repository is public.

Never touch: the containers, volumes and images of the project `careeros`, the program on port 27017, `.env`.

The way back:

```bash
careerways qa schedule --off
careerways qa --stop
node qa/scripts/install.mjs --remove
docker compose -p careerways-qa -f qa/docker/compose.yml down -v   # only the QA database
git switch <the branch from before>
```

Reports and the bug list stay in `qa/reports` and `qa/.local` until they are deleted by hand.
