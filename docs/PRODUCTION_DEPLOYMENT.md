# Production deployment (Docker Compose)

CareerOS is a personal system: deploy it on your own machine or a small private server, not as a public multi-tenant service.

## 1. Configure

```bash
# Required: master key file read by docker compose (do not overwrite an existing one)
mkdir -p ~/.config/careeros && chmod 700 ~/.config/careeros
[ -e ~/.config/careeros/master.key ] || (umask 077; echo "CAREEROS_MASTER_KEY=$(openssl rand -hex 32)" > ~/.config/careeros/master.key)
# Optional: other settings go in .env (cp .env.example .env)
# Recommended once your account exists
#   ALLOW_REGISTRATION=false
# Public URL of the web app (used for CORS and the Gmail redirect)
#   WEB_ORIGIN=https://careeros.example.com
#   GOOGLE_REDIRECT_URI=https://careeros.example.com/api/v1/email/gmail/callback
```

## 2. Start

```bash
docker compose up -d --build                 # mongo, redis, api, worker, web
docker compose --profile ollama up -d        # optional local Ollama container
docker compose ps
curl -s http://127.0.0.1:3000/api/v1/health
```

Services:

| Service | Image | Notes |
| --- | --- | --- |
| `mongo` | mongo:7 | volume `mongo-data`; host port `127.0.0.1:27018` |
| `redis` | redis:7-alpine | AOF persistence, volume `redis-data` |
| `api` | `infrastructure/docker/api.Dockerfile` | `node dist/main.js`, worker disabled (`RUN_WORKER_IN_API=false`), non-root, healthcheck |
| `worker` | same image | `node dist/worker.js` – runs scheduled automation |
| `web` | `infrastructure/docker/web.Dockerfile` | Next.js standalone, proxies `/api/v1` to `API_INTERNAL_URL=http://api:4000` at runtime |
| `ollama` | ollama/ollama | only with `--profile ollama`; then `docker compose exec ollama ollama pull qwen2.5:7b-instruct` |

All ports bind to `127.0.0.1`. Files are stored in the `storage` volume.

## 3. HTTPS (remote access)

Put a reverse proxy in front of the web service only (the API does not need to be exposed). Example Caddyfile:

```
careeros.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Cookies are `Secure` in production, so use HTTPS (or `localhost`). Consider restricting access further (VPN such as Tailscale, or HTTP basic auth at the proxy).

## 4. Backups

For your own records and files use **Settings → Backup & restore** in the app: encrypted, daily if you want, and restored from the same page ([BACKUP_AND_PRIVACY.md](BACKUP_AND_PRIVACY.md)). The scripts below copy the whole installation instead: every account and the encrypted keys.

```bash
infrastructure/scripts/backup.sh                    # → storage/backups/<timestamp>/
infrastructure/scripts/restore.sh storage/backups/<timestamp>
```

A backup holds the database, host files and the Docker uploads volume (`careeros_storage`; override with `UPLOADS_VOLUME`). To test a backup without touching live data, restore it into another database; live files are then left alone:

```bash
infrastructure/scripts/restore.sh storage/backups/<timestamp> mongodb://127.0.0.1:27018/careeros_restore_test
```

With Docker, `backup.sh` uses `docker exec careeros-mongo-1 mongodump` when `mongodump` is not installed on the host. Schedule it with cron, e.g. `15 2 * * * /path/career-os/infrastructure/scripts/backup.sh`. Back up `~/.config/careeros/master.key` separately and securely: without it, stored secrets cannot be decrypted.

## 5. Upgrades

Back up first, then update:

```bash
infrastructure/scripts/backup.sh
```

```bash
git pull
```

```bash
docker compose up -d --build
```

Schema changes are additive (Mongoose) and indexes are created on start. One-time data updates also run on start, once per user, and are recorded (for example `scheduleVersion` in `settings`).

**Going back.** Check out the earlier commit, rebuild, and restore the backup taken before the update. Restoring replaces the whole database, so anything added since is lost. Running older code on newer data was not tested.

## 6. Monitoring

- `GET /api/v1/health` – MongoDB, Redis/queue, Ollama, Gmail configuration.
- **Automation** page – queue counts, dead-letter queue, run history.
- **Integrations → Run history** – per-source errors.
- `docker compose logs -f api worker`.

## Verified in the build environment

Both images were built and run: the API image served `/api/v1/health` and accepted a registration through the web image's proxy, running as the non-root `careeros` user. A full `docker compose up` with the bundled Mongo/Redis containers was not run there; run it on the target machine (step 2).
