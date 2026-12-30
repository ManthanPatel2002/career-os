# Move CareerOS to another computer

One command on the old computer puts everything into one encrypted file. One command on the new computer brings it back and starts CareerOS. The code comes from GitHub.

**Only one computer may run CareerOS.** Two computers do not exchange anything. If both run with the same data, both scan, and both send the emails you planned. So the old one is stopped when the file is made, and it stays stopped.

## What goes where

| What | How it gets to the new computer |
| --- | --- |
| The code | From GitHub, with `git clone` |
| All records: jobs, applications, contacts, resumes, journal, settings | In the move file |
| Uploaded files, PDFs, photos, and the backups made in the app | In the move file |
| Keys in `.env`: OpenRouter, Jooble, GitHub, Google and others | In the move file |
| Keys and sign-ins that you entered in the app: Gmail, GitHub, Indeed, Upwork, job sites | In the records, encrypted. The master key that opens them is in the move file |
| Your own settings in `docker-compose.override.yml` | In the move file |
| Your CareerOS login | The same email and password |
| Sign-in to GitHub for uploading code, sign-in to Claude, browser button | New on the new computer: part 4 |
| Redis, Ollama, old copies in `storage/backups` | Not needed |
| Bug list and reports of the QA agent (`qa/.local`, `qa/reports`) | They stay. The QA agent starts new |

The address stays http://localhost:3000, so nothing changes at Google.

## What the new computer needs

- Ubuntu 22.04 or newer. Tried with 22.04, 24.04 and 26.04. Windows and Mac were **not** tried: there you need Docker Desktop, and on Windows also WSL.
- 8 GB of memory. While it is built, about 1.5 GB must be free. While it runs, it uses about 0.5 GB.
- 10 GB of free disk space, and about 1 GB to download once.
- A processor with AVX. Nearly all since 2012 have it, some cheap ones do not. The script checks it before it changes anything.

## Part 1: the old computer

Get the newest code. This does not change the running CareerOS.

```bash
cd ~/projects/career-os
```

```bash
git pull
```

Make the move file. It asks for a new password, twice. Write it down: nobody can open the file without it.

```bash
infrastructure/scripts/move.sh pack
```

This stops CareerOS here. At the end it shows the name of the file, for example `careeros-move-20261230-061858.enc`, and the command for getting the code on the new computer.

Copy the file to a USB stick, or send it to yourself. It is encrypted, but do not make it public, and never keep the password next to it.

You do not have to finish an update on the old computer first.

## Part 2: the new computer

Skip the first three commands if this already answers with a version:

```bash
docker compose version
```

Install Docker and Git:

```bash
sudo apt update
```

```bash
sudo apt install docker.io docker-compose-v2 docker-buildx git curl openssl
```

```bash
sudo usermod -aG docker $USER
```

Now restart the computer. Then get the code, with the address that the old computer showed:

```bash
git clone https://github.com/<owner>/career-os.git ~/projects/career-os
```

## Part 3: bring everything back

Copy the move file into *Downloads*, and close the browser and other big programs. The star stands for the rest of the name, so there may be only one such file:

```bash
cd ~/projects/career-os
```

```bash
infrastructure/scripts/move.sh unpack ~/Downloads/careeros-move-*.enc
```

It asks for the password, builds CareerOS, brings back everything, compares each list of records and each file with the old computer, and starts. This took 2 minutes on a fast computer, without the download. Count on 10 to 30 minutes.

If it stops for any reason, start the same command again. It goes on where it stopped.

## Part 4: sign-ins on the new computer

1. **CareerOS.** Open http://localhost:3000 and sign in with the same email and password.
2. **Browser button.** Make a new key and put the button into the browser: [apps/browser-button/README.md](../apps/browser-button/README.md). Delete the old key in CareerOS.
3. **GitHub**, only if you upload code from this computer. Choose *GitHub.com*, *HTTPS* and *Login with a web browser*:

   ```bash
   sudo apt install gh
   ```

   ```bash
   gh auth login
   ```

   Git also wants your name and email once. Take the ones from the old computer; `git config user.name` and `git config user.email` show them there:

   ```bash
   git config --global user.name "Your Name"
   ```

   ```bash
   git config --global user.email "you@example.com"
   ```
4. **Claude.** Install the [Claude app](https://claude.com/download) (for Ubuntu there is [an own page](https://code.claude.com/docs/en/desktop-linux)) and sign in with the same account.
   - Cloud sessions are there at once, also at https://claude.ai/code.
   - A cloud session may work on this computer after you allow it. In the app open *Settings → Claude Code* and go to *Remote Control*. Choose *Continue and start new sessions* in the menu, switch on *Let cloud sessions use this computer*, press *Allow*, then *Add folder* and choose `~/projects/career-os`. Keep the app open.
   - Sessions that ran on the old computer stay there. Start a new one in the project folder; the guides in `docs` tell it what it needs.
   - Did you make your own instructions or skills for Claude? Copy `CLAUDE.md`, `settings.json`, `skills`, `agents` and `commands` from `~/.claude`. Do not copy `.credentials.json`.
   - Does Claude use the [MCP servers of CareerOS](MCP_SERVERS.md)? Make a new token for this computer and delete the old one.
5. **Work on the code or the QA agent.** Both need Node 22.12 or newer: [LOCAL_SETUP.md](LOCAL_SETUP.md), and for the QA agent `node qa/scripts/install.mjs`.

## Part 5: check

- [ ] http://localhost:3000 opens, and you can sign in.
- [ ] The number of jobs, applications and resumes is the same as before.
- [ ] A resume and a document can be downloaded.
- [ ] **AI models**: *Test connection and models* shows no error.
- [ ] **Accounts & capabilities**: Gmail and the job sites are still connected.
- [ ] This shows five parts that run:

```bash
docker compose ps
```

Every day it is the same as before. Start:

```bash
docker compose up -d
```

Stop:

```bash
docker compose stop
```

## Part 6: afterwards

- Delete the move file on both computers and on the USB stick. It holds all your keys.
- Leave the old computer as it is for some weeks, with CareerOS stopped. It is your safety copy.
- Before you sell it or give it away, erase its disk. The records, the keys and the master key are on it.

**Back to the old computer**, or again to a computer that already has CareerOS: the same way in the other direction, with `--replace`. What is there is saved first in `storage/backups`, then replaced.

```bash
infrastructure/scripts/move.sh unpack ~/Downloads/careeros-move-*.enc --replace
```

**A copy without stopping**, for example before a repair of the computer:

```bash
infrastructure/scripts/move.sh pack --keep-running
```

## If something goes wrong

| Message | What to do |
| --- | --- |
| Docker does not answer | Did you restart after `usermod`? Try `docker info` |
| Another program on this computer uses port … | Stop that program, then start the same command again |
| Only … GB are free on the disk | Make room, then start again |
| Building … did not work | Mostly too little memory or no internet. Close programs, then start again |
| The password is not right | Capital letters and keyboard language count. Nobody can recover the password. Make a new file on the old computer |
| The file is damaged, or it was not copied completely | Copy it again |
| There is already a CareerOS on this computer | You started CareerOS here before. If nothing in it is needed, add `--replace` |
| … made had a newer version of the code | `git pull` on the new computer |
| Stored sign-ins that can be opened: fewer than before | The master key does not fit. Unpack again with `--replace` |

On the old computer, `docker compose start` in the project folder brings CareerOS back at any time.

## For a Claude session that helps with this

- The owner starts `pack` and `unpack` in their own terminal, because they type the password there. Never ask for the password, and do not put it into a file for them.
- Never print `.env`, the move file or `~/.config/careeros/master.key`.
- Never run `docker compose down -v`, and never delete a volume named `careeros_…`. On the old computer it is the only other copy.
- Check afterwards with `docker compose ps` and `curl -s http://localhost:3000/api/v1/health`.

## How this was tried

On 2026-12-30 with simulated computers and invented records, files and keys:

- From Ubuntu 24.04 to a clean 26.04 and to a clean 22.04, and back again with `--replace`. The old computer ran an older version, with an update that was only half done.
- Compared each time: every list of records, every file, what a person sees after signing in, and whether the stored keys open. On the new computers all pages were opened in a browser.
- Stopped in the middle with Ctrl+C, by closing the terminal and by killing it, then started again. A wrong password, a file that was cut off, a used port, missing rights and older code.
- Both computers restarted afterwards: the new one runs again by itself, the old one stays stopped.

A small test of the script runs with all other tests: `packages/config/src/move.test.ts`.

Not tried: Windows, Mac, a computer with an ARM processor, and a move with real accounts.
