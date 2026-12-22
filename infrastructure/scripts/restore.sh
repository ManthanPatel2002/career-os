#!/usr/bin/env bash
# Restore a backup made by backup.sh. This REPLACES the current database contents.
# Usage: infrastructure/scripts/restore.sh storage/backups/<timestamp> [mongodb-uri]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="${1:?Usage: restore.sh <backup-dir> [mongodb-uri]}"
URI="${2:-${MONGODB_URI:-mongodb://127.0.0.1:27018/careeros}}"
[ -f "$DIR/mongo.archive.gz" ] || { echo "No mongo.archive.gz in $DIR" >&2; exit 1; }
read -r -p "This replaces all CareerOS data with the backup in $DIR. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
if command -v mongorestore >/dev/null; then
  mongorestore --uri="$URI" --drop --archive="$DIR/mongo.archive.gz" --gzip
else
  docker exec -i careeros-mongo-1 mongorestore --drop --archive --gzip < "$DIR/mongo.archive.gz"
fi
if [ -f "$DIR/files.tar.gz" ]; then
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx careeros-api-1; then
    docker exec -i careeros-api-1 tar -xzf - -C /data/storage < "$DIR/files.tar.gz"
  else
    mkdir -p "$ROOT/storage"
    tar -xzf "$DIR/files.tar.gz" -C "$ROOT/storage"
  fi
fi
echo "Restored from $DIR. Stored credentials need the same master key as when the backup was made."
