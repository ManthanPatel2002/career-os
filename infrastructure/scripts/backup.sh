#!/usr/bin/env bash
# Back up MongoDB and uploaded files (Docker volume or local storage/) into storage/backups/<timestamp>.
# Usage: infrastructure/scripts/backup.sh [mongodb-uri]
# The master key is NOT copied: without it, stored credentials in a backup cannot be decrypted. Keep it separately.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
URI="${1:-${MONGODB_URI:-mongodb://127.0.0.1:27018/careeros}}"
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
# Uploaded files live in the "storage" volume when CareerOS runs in Docker, in ./storage when it runs locally.
if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx careeros-api-1; then
  docker exec careeros-api-1 tar -czf - -C /data/storage --exclude=./backups . > "$OUT/files.tar.gz"
  echo docker > "$OUT/files.source"
else
  mkdir -p "$ROOT/storage"
  tar -czf "$OUT/files.tar.gz" -C "$ROOT/storage" --exclude=./backups .
  echo local > "$OUT/files.source"
fi
tar -tzf "$OUT/files.tar.gz" >/dev/null
chmod -R go-rwx "$OUT"
echo "Backup written to $OUT ($(tar -tzf "$OUT/files.tar.gz" | grep -vc '/$' || true) uploaded files)"
