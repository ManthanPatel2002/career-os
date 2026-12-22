#!/usr/bin/env bash
# Back up MongoDB and uploaded files into storage/backups/<timestamp>.
# Usage: infrastructure/scripts/backup.sh [mongodb-uri]
# UPLOADS_VOLUME: Docker volume holding uploads (default careeros_storage; skipped if it does not exist).
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
URI="${1:-${MONGODB_URI:-mongodb://127.0.0.1:27018/careeros}}"
VOLUME="${UPLOADS_VOLUME:-careeros_storage}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$ROOT/storage/backups/$STAMP"
mkdir -p "$OUT"
if command -v mongodump >/dev/null; then
  mongodump --uri="$URI" --archive="$OUT/mongo.archive.gz" --gzip
elif docker ps --format '{{.Names}}' | grep -qx careeros-mongo-1; then
  docker exec careeros-mongo-1 mongodump --archive --gzip --db careeros > "$OUT/mongo.archive.gz"
else
  echo "mongodump not found and no careeros-mongo-1 container running" >&2; exit 1
fi
# Files of an API running directly on the host.
tar -czf "$OUT/files.tar.gz" -C "$ROOT/storage" resumes documents exports 2>/dev/null || true
# Files of the Docker deployment (the API container keeps them in a volume).
if docker volume inspect "$VOLUME" >/dev/null 2>&1; then
  docker run --rm --network none -v "$VOLUME:/uploads:ro" --entrypoint tar mongo:7 -czf - -C /uploads . > "$OUT/uploads.tar.gz"
  echo "Uploads volume $VOLUME: $(tar -tzf "$OUT/uploads.tar.gz" | grep -vc '/$' || true) file(s)"
elif [ -n "${UPLOADS_VOLUME:-}" ]; then
  echo "Docker volume $VOLUME not found" >&2; exit 1
fi
chmod -R go-rwx "$OUT"
echo "Backup written to $OUT"
