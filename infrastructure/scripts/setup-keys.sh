#!/usr/bin/env bash
# Puts the keys from a file of yours into the settings file (.env) of CareerOS, and starts CareerOS with them.
# Usage: infrastructure/scripts/setup-keys.sh <file with your keys> [--no-start]
# The file has one key in a line: NAME=value. Commas, quotes and spaces around a value are taken away, empty values are left out.
# Lines that are in .env already stay. A value is never shown, only the name.
set -euo pipefail
umask 077
FROM="${1:-}"
START="${2:-}"
[ -n "$FROM" ] || { echo "Usage: $0 <file with your keys> [--no-start]" >&2; exit 2; }
[ -f "$FROM" ] && [ -r "$FROM" ] || { echo "This file cannot be read: $FROM" >&2; exit 2; }
[ -z "$START" ] || [ "$START" = "--no-start" ] || { echo "Unknown option: $START" >&2; exit 2; }

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# CareerOS may run from another folder. The one it was started from counts.
RUNS="$(docker inspect careeros-api-1 --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' 2>/dev/null || true)"
DIR="${CAREEROS_DIR:-${RUNS:-$ROOT}}"
[ -f "$DIR/docker-compose.yml" ] || { echo "No CareerOS in $DIR" >&2; exit 1; }
ENV="$DIR/.env"

KNOWN=" ADZUNA_APP_ID ADZUNA_APP_KEY JOOBLE_API_KEY FREELANCER_TOKEN FINDWORK_API_KEY REED_API_KEY USAJOBS_API_KEY USAJOBS_EMAIL THEMUSE_API_KEY OPENROUTER_API_KEY BRAVE_SEARCH_API_KEY GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GITHUB_TOKEN "
[ -L "$ENV" ] && { echo "$ENV is a link. Put the keys in by hand." >&2; exit 1; }
NEW="$(mktemp "$DIR/.env.XXXXXX")"
trap 'rm -f "$NEW" "$NEW.2"' EXIT
[ -f "$ENV" ] && cat "$ENV" > "$NEW"
[ -s "$NEW" ] && [ -n "$(tail -c1 "$NEW")" ] && echo >> "$NEW"

ok=0; bad=0
while IFS= read -r line || [ -n "$line" ]; do
  line="${line#$'\xef\xbb\xbf'}"; line="${line//$'\r'/}"
  [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?[\"\']?([A-Za-z][A-Za-z0-9_]*)[\"\']?[[:space:]]*[=:](.*)$ ]] || continue
  name="$(printf '%s' "${BASH_REMATCH[2]}" | tr '[:lower:]' '[:upper:]')"
  value="$(printf '%s' "${BASH_REMATCH[3]}" | sed -E "s/^[[:space:]\"']+//; s/[[:space:]\"',;]+\$//")"
  case "$name" in GITHUB_PERSONAL_ACCESS_TOKEN | GITHUB_PAT) name=GITHUB_TOKEN ;; FREELANCER_ACCESS_TOKEN) name=FREELANCER_TOKEN ;; esac
  if [[ "$KNOWN" != *" $name "* ]]; then echo "  left out   $name (CareerOS does not use it)"; continue; fi
  if [ -z "$value" ]; then echo "  empty      $name"; continue; fi
  if [[ ! "$value" =~ ^[A-Za-z0-9._~+/=:@%-]+$ ]]; then echo "  not taken  $name (the value has a sign that no key has; look at that line)"; bad=1; continue; fi
  if grep -qxF "$name=$value" "$NEW"; then echo "  is there   $name"; ok=1; continue; fi
  how="added     "; grep -qE "^$name=.+" "$NEW" && how="replaced  "
  # An empty line of the same name goes too, so that each name stands there once.
  grep -vE "^$name=" "$NEW" > "$NEW.2" || true
  printf '%s=%s\n' "$name" "$value" >> "$NEW.2"
  cat "$NEW.2" > "$NEW"; rm -f "$NEW.2"
  echo "  $how $name"; ok=1
done < "$FROM"

[ "$ok" = 1 ] || { echo "No key for CareerOS was found in $FROM. $ENV is unchanged." >&2; exit 1; }
chmod 600 "$NEW"
mv -f "$NEW" "$ENV"
echo "Written: $ENV (only you can read it)"
if [ "$START" != "--no-start" ]; then
  (cd "$DIR" && docker compose up -d)
  echo "CareerOS runs with these keys. Test each one: http://localhost:3000/integrations and http://localhost:3000/ai-models"
fi
echo "Now delete $FROM. The keys are in the settings file."
exit "$bad"
