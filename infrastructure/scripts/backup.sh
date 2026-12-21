#!/usr/bin/env bash
# Back up MongoDB and uploaded files into storage/backups/<timestamp>.
# Usage: infrastructure/scripts/backup.sh [mongodb-uri]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
URI="${1:-${MONGODB_URI:-mongodb://127.0.0.1:27017/careeros}}"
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
tar -czf "$OUT/files.tar.gz" -C "$ROOT/storage" resumes documents exports 2>/dev/null || true
chmod -R go-rwx "$OUT"
echo "Backup written to $OUT"
