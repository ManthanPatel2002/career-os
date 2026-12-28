# Local setup (Ubuntu)

Tested with Node 22, pnpm 10.28, MongoDB 7 and Redis 7 on Linux.

## 1. Prerequisites

```bash
sudo apt-get update && sudo apt-get install -y git curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
sudo corepack enable && corepack prepare pnpm@10.28.0 --activate
```

Docker (for MongoDB and Redis): https://docs.docker.com/engine/install/ubuntu/

## 2. Install and configure

```bash
git clone <your-repo-url> career-os && cd career-os
pnpm install
cp .env.example .env
sed -i "s/^CAREEROS_MASTER_KEY=.*/CAREEROS_MASTER_KEY=$(openssl rand -hex 32)/" .env
```

Keep `CAREEROS_MASTER_KEY` safe: it decrypts stored API keys and OAuth tokens.

## 3. Start MongoDB and Redis

```bash
docker compose up -d mongo redis
```

Docker compose reads the master key from `~/.config/careeros/master.key` (see PRODUCTION_DEPLOYMENT.md) and publishes MongoDB on `127.0.0.1:27018`, so set `MONGODB_URI=mongodb://127.0.0.1:27018/careeros` when running the API outside Docker.

(Or install them natively; the defaults are `mongodb://127.0.0.1:27017/careeros` and `redis://127.0.0.1:6379`. Without Redis the app still works; schedules pause and "Run now" runs inline.)

## 4. Build and run

```bash
pnpm build
pnpm --filter @careeros/api start     # API on http://127.0.0.1:4000 (Swagger: /api/docs)
pnpm --filter @careeros/web start     # Web on http://localhost:3000
```

For development with reload: `pnpm dev`.

Open http://localhost:3000 and create your account (the first account is the owner). Then set `ALLOW_REGISTRATION=false` in `.env` and restart the API.

## 5. First steps in the app

The setup leads you through resume, accounts, preferences and the first scan. You can also do each step by hand:

1. **Career profile → Import from resume** (PDF/DOCX). Review every entry that was read and confirm it.
   Then **Resume studio → New resume** goes through ten steps, or makes one from an imported file.
2. **Portfolio & GitHub → GitHub settings**: set your GitHub username → sync → choose per project whether it may be used in applications.
3. **Automation → Sources**: enable Remotive, Arbeitnow, Remote OK, Himalayas, Jobicy (no keys), click *Test*. Add free keys for Adzuna/Jooble for India coverage.
4. **Automation → Run scan now**, then open **Discover jobs**.
5. **Automation**: set the time of the daily scan.
   Hiring posts: **Hiring feed → Add a post**. The browser button, Gmail alerts and public posts are optional: [HIRING_POSTS.md](HIRING_POSTS.md).
6. **AI Job Researcher**: write one sentence, look at the plan, press *Start research*.
7. Optional: **AI models → Add key** (see below), and Gmail (see INTEGRATIONS.md).

## 6. Optional: AI through OpenRouter

Make a free key on [openrouter.ai/keys](https://openrouter.ai/keys), then **AI models → Add key → Test connection and models**. Details: [INTEGRATIONS.md](INTEGRATIONS.md#openrouter-all-ai). Without a key CareerOS works with rules and templates.

## 7. Tests

```bash
pnpm test                                  # unit tests
pnpm --filter @careeros/api test:e2e       # needs MongoDB
pnpm --filter @careeros/web test:e2e       # needs MongoDB + `pnpm build`; uses Playwright Chromium
```

The browser suite uses `require('playwright')`; install it once with `pnpm dlx playwright install chromium` if it is not available.

To run the tests against the compose MongoDB, prefix them with `E2E_MONGODB_URI=mongodb://127.0.0.1:27018/careeros_e2e`.

## 8. The QA agent

It needs Node 22.12 or newer, Docker, and Google Chrome or Chromium.

```bash
pnpm install
node qa/scripts/install.mjs     # puts "careerways" into ~/.local/bin, no administrator password
careerways qa --quick
```

It takes the finished program files out of your Docker images, so nothing heavy is built. It needs 1000 MB of free memory and says so when there is less; 1300 MB is better. When memory runs out during a run, the system ends a program of the test copy, not one of your app, and the report says so. Own ports: 3900, 4900, 27919, 6390, 4990 to 4993. To take it away: `node qa/scripts/install.mjs --remove`. Details: [qa/README.md](../qa/README.md).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| API exits with "Invalid environment" | Check `.env`; `CAREEROS_MASTER_KEY` needs 32+ characters |
| "AI offline mode" badge | No OpenRouter key, or no free request left; everything still works with templates |
| A source shows *Error* | Open Integrations → Run history for the message; check its key or rate limit |
| Login loops back to /login | Over plain HTTP on a LAN IP in production mode, set `COOKIE_SECURE=false` (trusted networks only) or use HTTPS |
| Automation shows "Scheduler: unavailable" | Redis is not reachable at `REDIS_URL` |
