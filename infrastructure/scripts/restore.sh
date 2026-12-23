#!/usr/bin/env bash
# Restore a backup made by backup.sh. This REPLACES the current database contents.
# Usage: infrastructure/scripts/restore.sh storage/backups/<timestamp> [mongodb-uri]
# The backup is restored into the database named in the URI. Uploaded files are restored only with
# the default database "careeros", or into the Docker volume named in UPLOADS_VOLUME, so a test
# restore into another database never touches live files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="${1:?Usage: restore.sh <backup-dir> [mongodb-uri]}"
URI="${2:-${MONGODB_URI:-mongodb://127.0.0.1:27018/careeros}}"
[ -f "$DIR/mongo.archive.gz" ] || { echo "No mongo.archive.gz in $DIR" >&2; exit 1; }
[[ "$URI" =~ ^(mongodb(\+srv)?://[^/]+/)([^?]+)(\?.*)?$ ]] || { echo "The MongoDB URI must name a database" >&2; exit 1; }
SERVER="${BASH_REMATCH[1]}${BASH_REMATCH[4]}" DB="${BASH_REMATCH[3]}"
VOLUME="${UPLOADS_VOLUME:-}"
[ "$DB" = careeros ] && VOLUME="${VOLUME:-careeros_storage}"
read -r -p "This replaces the data in database '$DB'${VOLUME:+ and files in volume '$VOLUME'} with the backup in $DIR. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
# "--drop" replaces only what is in the backup. Collections that a newer version added would stay, so the database is
# emptied first, but only after the archive was read to its end without a fault.
gzip -t "$DIR/mongo.archive.gz"
EMPTY='db.dropDatabase()'
if command -v mongorestore >/dev/null; then
  mongorestore --uri="$SERVER" --dryRun --archive="$DIR/mongo.archive.gz" --gzip
  if command -v mongosh >/dev/null; then mongosh --quiet "$URI" --eval "$EMPTY" >/dev/null; else echo "mongosh not found: collections that are not in the backup stay"; fi
  # The archive remembers its source database; rename it to the one in the URI.
  mongorestore --uri="$SERVER" --drop --archive="$DIR/mongo.archive.gz" --gzip --nsFrom='$db$.$col$' --nsTo="$DB.\$col\$"
elif [ "$DB" = careeros ]; then
  docker exec -i careeros-mongo-1 mongorestore --dryRun --archive --gzip < "$DIR/mongo.archive.gz"
  docker exec careeros-mongo-1 mongosh --quiet careeros --eval "$EMPTY" >/dev/null
  docker exec -i careeros-mongo-1 mongorestore --drop --archive --gzip < "$DIR/mongo.archive.gz"
else
  echo "Restoring into another database needs mongorestore on the host" >&2; exit 1
fi
if [ "$DB" = careeros ] && [ -f "$DIR/files.tar.gz" ]; then
  tar -xzf "$DIR/files.tar.gz" -C "$ROOT/storage"
fi
if [ -n "$VOLUME" ] && [ -f "$DIR/uploads.tar.gz" ]; then
  # tar runs as root in the container, so the API user's ownership is kept.
  docker run --rm -i --network none -v "$VOLUME:/uploads" --entrypoint tar mongo:7 -xzpf - -C /uploads < "$DIR/uploads.tar.gz"
  echo "Uploads restored into volume $VOLUME"
fi
echo "Restored from $DIR into database $DB. Stored credentials need the same master key as when the backup was made."
