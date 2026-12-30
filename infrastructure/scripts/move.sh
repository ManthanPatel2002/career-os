#!/usr/bin/env bash
# Moves a complete CareerOS to another computer in one encrypted file. Guide: docs/MOVE_TO_ANOTHER_PC.md
#   Old computer:  infrastructure/scripts/move.sh pack [folder for the file] [--keep-running]
#   New computer:  infrastructure/scripts/move.sh unpack <file> [--replace]
# In the file: all records, your files, the backups made in the app, your keys (.env), docker-compose.override.yml and the master key.
# It opens only with the password that you choose in "pack". The code is not in it: that comes from GitHub.
# --password-file <file>: the password is the first line of this file, for a run without a terminal.
set -euo pipefail
umask 077
export LC_ALL=C

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPTS="$ROOT/infrastructure/scripts"
KEY_FILE="${CAREEROS_KEY_FILE:-$HOME/.config/careeros/master.key}"
ALL="mongo redis api worker web"
SIGN="CAREEROS-MOVE-1"
NOW="$(date +%Y%m%d-%H%M%S)"
TMP="" RESTART="" TTL_OFF="" HALF="" PASSWORD=""

say() { printf '%s\n' "$*"; }
fail() { printf '\n%s\n' "$*" >&2; exit 1; }
# Runs a step without its output. When it fails, the last lines are shown.
quiet() { "$@" > "$TMP/log" 2>&1 || { tail -n 15 "$TMP/log" >&2; fail "This did not work: $*"; }; }
cleanup() {
  [ -z "$TTL_OFF" ] || expiry true || true
  # shellcheck disable=SC2086 # a list of words
  [ -z "$RESTART" ] || ! docker compose start $RESTART >/dev/null 2>&1 || say "CareerOS runs here again. No move file was made." >&2
  [ -z "$HALF" ] || rm -f -- "$HALF"
  [ -z "$TMP" ] || rm -rf -- "$TMP"
}
trap cleanup EXIT

sha() { openssl dgst -sha256 -r | cut -d' ' -f1; }
crypt() { openssl enc "$@" -aes-256-cbc -md sha256 -pbkdf2 -iter 600000 -pass fd:3 3< <(printf '%s\n' "$PASSWORD"); }
mongo() { docker exec careeros-mongo-1 mongosh --quiet careeros --eval "$1"; }
# The database deletes old sign-ins by itself, once a minute. Not while two computers are compared.
expiry() { mongo "db.adminCommand({ setParameter: 1, ttlMonitorEnabled: $1 }).ok" >/dev/null; }
# One line for each list of records: name, number, check sum of the content.
records() { mongo 'const h = db.runCommand({ dbHash: 1 }).collections; Object.keys(h).sort().forEach((c) => print(c, db.getCollection(c).countDocuments({}), h[c]))'; }
# One line for each file: check sum and name.
files() { docker run --rm --network none -v careeros_storage:/s:ro --entrypoint sh mongo:7 -c 'cd /s && find . -type f -exec sha256sum {} + | sort'; }
# How many of the stored sign-ins and keys the master key opens, for example "6 of 6". No value leaves the container.
sign_ins() {
  docker exec -i careeros-api-1 node - 2>/dev/null <<'JS'
const { mongo } = require('mongoose');
const { CryptoService } = require('./dist/common/crypto.service.js');
(async () => {
  const crypto = new CryptoService(), client = await new mongo.MongoClient(process.env.MONGODB_URI).connect();
  let all = 0, open = 0;
  const look = (v, name) => {
    if (typeof v === 'string') { if (v && /Enc$/.test(name)) { all++; if (crypto.decrypt(v) !== null) open++; } }
    else if (Array.isArray(v)) v.forEach((x) => look(x, name));
    else if (v && Object.getPrototypeOf(v) === Object.prototype) Object.entries(v).forEach(([k, x]) => look(x, k));
  };
  for (const { name } of await client.db().listCollections().toArray()) for await (const d of client.db().collection(name).find()) look(d, '');
  console.log(`${open} of ${all}`);
  await client.close();
})();
JS
}
wait_for() { # <seconds> <what> <command…>
  local end=$((SECONDS + $1)) what="$2"; shift 2
  until "$@" >/dev/null 2>&1; do [ "$SECONDS" -lt "$end" ] || fail "$what does not answer. Look at: docker compose logs --tail 50"; sleep 2; done
}

read_password() { # <again>
  if [ -n "$PASSWORD_FILE" ]; then IFS= read -r PASSWORD < "$PASSWORD_FILE" || [ -n "$PASSWORD" ] || fail "There is no password in $PASSWORD_FILE"
  else
    { : < /dev/tty; } 2>/dev/null || fail "Start this in a terminal window of your own, because you type a password there."
    IFS= read -r -s -p "Password of the move file: " PASSWORD < /dev/tty; echo
    if [ -n "${1:-}" ]; then
      local twice; IFS= read -r -s -p "The same again: " twice < /dev/tty; echo
      [ "$twice" = "$PASSWORD" ] || fail "The two passwords are not the same. Nothing was changed."
    fi
  fi
  [ -z "${1:-}" ] || [ "${#PASSWORD}" -ge 12 ] || fail "The password needs at least 12 signs, because the file holds all your keys. Nothing was changed."
}

# The first line of a move file is a check sum of the rest. So a file that was not copied completely is not taken for a wrong password.
head_of() { head -c 100 "$1" | head -n 1 | tr -d '\0'; }
check_file() {
  local h; h="$(head_of "$1")"
  case "$h" in "$SIGN "*) ;; *) fail "This is not a move file of CareerOS: $1" ;; esac
  [ "$(body "$1" | sha)" = "${h#* }" ] || fail "The file is damaged, or it was not copied completely. Copy it again."
}
body() { tail -c +$((${#SIGN} + 67)) "$1"; }
open_file() { body "$1" | crypt -d 2>/dev/null; }

# Your keys stand there in plain text for a moment. The folder is deleted at the end, and what a power cut left behind as well.
make_tmp() { mkdir -p "$ROOT/storage/backups"; rm -rf -- "$ROOT"/storage/backups/.move-??????; TMP="$(mktemp -d "$ROOT/storage/backups/.move-XXXXXX")"; mkdir "$TMP/in"; }

docker_works() {
  command -v openssl >/dev/null || fail "openssl is missing. Install it first: sudo apt install openssl"
  command -v docker >/dev/null || fail "Docker is missing. Install it first: docs/MOVE_TO_ANOTHER_PC.md, part 2."
  docker info >/dev/null 2>&1 || fail "Docker does not answer. Is it running? After a new installation: sudo usermod -aG docker \$USER, then restart the computer."
  docker compose version >/dev/null 2>&1 || fail "Docker Compose is missing. Install it first: docs/MOVE_TO_ANOTHER_PC.md, part 2."
}

# Work on the code that is neither on GitHub nor in the move file.
only_here() {
  local b names=""
  git rev-parse HEAD >/dev/null 2>&1 || return 0
  [ -z "$(git status --porcelain)" ] || say "  Not in it: files that you changed here and that are not on GitHub. \"git status\" shows them."
  for b in $(git for-each-ref --format='%(refname:short)' refs/heads); do [ -z "$(git rev-list -n 1 "$b" --not --remotes)" ] || names="$names $b"; done
  [ -z "$names" ] || say "  Not in it: branches with work that is not on GitHub:$names"
  [ -z "$(git stash list)" ] || say "  Not in it: work that you put aside with \"git stash\"."
}

# Building everything took 7 GB of disk space and 1.3 GB of memory when it was measured.
room() {
  local free
  free="$(awk '/^MemAvailable/ {print int($2 / 1024)}' /proc/meminfo 2>/dev/null || true)"
  [ "${free:-9999}" -ge 2000 ] || say "Only $free MB of memory are free, and building needs about 1500. Close the browser and other programs before you go on."
  if docker image inspect careeros-web >/dev/null 2>&1; then return 0; fi
  free="$(df -Pk "$(docker info --format '{{.DockerRootDir}}')" 2>/dev/null | awk 'NR == 2 {print int($4 / 1048576)}' || true)"
  [ "${free:-99}" -ge 9 ] || fail "Only $free GB are free on the disk, and CareerOS needs about 9. Make room first. Nothing was changed."
}

pack() {
  local to="${1:-$HOME}" dir file on signs out
  [ -d "$to" ] || fail "There is no folder $to"
  [ -w "$to" ] || fail "You may not write in the folder $to"
  to="$(cd "$to" && pwd)"
  docker inspect careeros-mongo-1 >/dev/null 2>&1 || fail "There is no CareerOS on this computer (no container careeros-mongo-1)."
  dir="$(docker inspect careeros-mongo-1 --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}')"
  cd "$dir" 2>/dev/null || fail "The folder from which CareerOS was started is gone: $dir"
  if git rev-parse HEAD >/dev/null 2>&1 && [ -z "$(git branch -r --contains HEAD)" ]; then
    fail "The code in $dir has changes that are not on GitHub. The new computer gets the code from there. Upload them first: git push"
  fi
  say "Choose a password for the move file. Write it down: without it, nobody can open the file."
  read_password again

  make_tmp
  docker start careeros-mongo-1 >/dev/null; wait_for 120 "The database" mongo 1
  on="$(docker compose ps --services --status running | grep -xE 'api|worker|web' | tr '\n' ' ' || true)"
  signs="$(sign_ins || true)"

  say "1 of 3  Stopping CareerOS here, so that nothing changes while it is copied"
  RESTART="$on"
  # shellcheck disable=SC2086 # a list of words
  [ -z "$on" ] || quiet docker compose stop $on
  TTL_OFF=1; expiry false

  say "2 of 3  Copying all records and files"
  out="$(env -u MONGODB_URI -u UPLOADS_VOLUME bash "$SCRIPTS/backup.sh" 2>"$TMP/log" | sed -n 's/^Backup written to //p')" || { tail -n 15 "$TMP/log" >&2; fail "The backup did not work."; }
  cp "$out"/*.gz "$TMP/in/"
  docker run --rm --network none -v careeros_storage:/s:ro --entrypoint sh mongo:7 -c '[ ! -d /s/backups ] || tar -czf - -C /s backups' > "$TMP/in/app-backups.tar.gz"
  records > "$TMP/in/records.txt"; files > "$TMP/in/files.txt"
  [ ! -f .env ] || cp .env "$TMP/in/env"
  [ ! -f docker-compose.override.yml ] || cp docker-compose.override.yml "$TMP/in/override.yml"
  # The key that the running CareerOS uses. The key file could have been changed since the start.
  docker inspect careeros-api-1 --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | grep '^CAREEROS_MASTER_KEY=.' > "$TMP/in/master.key" || cp "$KEY_FILE" "$TMP/in/master.key" || fail "The master key was not found: $KEY_FILE"
  { say "commit=$(git rev-parse HEAD 2>/dev/null || true)"; say "signs=$signs"; } > "$TMP/in/about.txt"

  say "3 of 3  Encrypting, and reading the file back"
  file="$to/careeros-move-$NOW.enc"; HALF="$file"
  tar -cf "$TMP/all.tar" -C "$TMP/in" .
  crypt < "$TMP/all.tar" > "$TMP/all.enc"
  { printf '%s %s\n' "$SIGN" "$(sha < "$TMP/all.enc")"; cat "$TMP/all.enc"; } > "$file"
  check_file "$file"
  [ "$(open_file "$file" | sha)" = "$(sha < "$TMP/all.tar")" ] || fail "The file could not be read back. Is the disk full or damaged? $to"
  HALF=""

  say ""
  say "Ready: $file ($(du -h "$file" | cut -f1 | tr -d ' '))"
  say "  $(awk '{n += $2} END {print n}' "$TMP/in/records.txt") records, $(wc -l < "$TMP/in/files.txt" | tr -d ' ') files, your keys and settings. Stored sign-ins that can be opened: ${signs:-not checked}."
  only_here
  if [ -n "$KEEP" ]; then
    # shellcheck disable=SC2086 # a list of words
    [ -z "$on" ] || quiet docker compose start $on
    RESTART=""
    say "CareerOS goes on here. What you do here from now on is not in the file."
  else
    RESTART="" TTL_OFF=""
    quiet docker compose stop
    say "CareerOS is stopped here now, so that two computers do not scan and send with the same data."
    say "To use it here again: cd $dir && docker compose start"
  fi
  say "Next: copy the file to the new computer. Then go on there with docs/MOVE_TO_ANOTHER_PC.md, part 2."
  file="$(git remote get-url origin 2>/dev/null | sed -E 's#//[^/@]*@#//#' || true)"   # without a name and token that may stand in it
  [ -z "$file" ] || say "  The code for the new computer: git clone $file ~/projects/career-os"
}

# Puts a file in its place. A different one that is there already is kept.
place() { # <from> <to>
  [ -f "$1" ] || return 0
  if [ -f "$2" ] && ! cmp -s "$1" "$2"; then
    mkdir -p "$ROOT/storage/backups/before-move-$NOW"; cp "$2" "$ROOT/storage/backups/before-move-$NOW/$(basename "$2")"
    say "  kept: the $(basename "$2") that was here, in storage/backups/before-move-$NOW"
  fi
  mkdir -p "$(dirname "$2")"; cp "$1" "$2"; chmod 600 "$2"
}

unpack() {
  local file="${1:-}" open had="" ports port commit signs now part extra
  [ -n "$file" ] || fail "Which file? infrastructure/scripts/move.sh unpack <file>"
  [ -f "$file" ] || fail "There is no file $file"
  file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  [ "$(id -u)" != 0 ] || fail "Start this as your normal user, without sudo."
  if [ "$(uname -m)" = x86_64 ] && [ -r /proc/cpuinfo ] && ! grep -qw avx /proc/cpuinfo; then
    fail "The processor of this computer has no AVX, and the database (MongoDB 7) needs it. In a virtual machine: switch it on there. Otherwise CareerOS cannot run here."
  fi
  check_file "$file"
  cd "$ROOT"
  # This mark stands as long as this file was not unpacked to the end. So a run that was stopped can be started again.
  open="$ROOT/storage/backups/.move-open-$(head_of "$file" | cut -d' ' -f2 | cut -c1-16)"
  if docker volume inspect careeros_mongo-data >/dev/null 2>&1 && [ ! -e "$open" ]; then had=1; fi
  if [ -n "$had" ] && [ -z "$REPLACE" ]; then
    fail "There is already a CareerOS on this computer. Nothing was changed. To replace it by the one in the file, add --replace. What is here now is saved first."
  fi
  room
  read_password
  make_tmp
  { open_file "$file" > "$TMP/all.tar" && tar -xf "$TMP/all.tar" -C "$TMP/in" 2>/dev/null; } || fail "The password is not right. Nothing was changed."
  commit="$(sed -n 's/^commit=//p' "$TMP/in/about.txt")"; signs="$(sed -n 's/^signs=//p' "$TMP/in/about.txt")"
  if [ -n "$commit" ] && git rev-parse HEAD >/dev/null 2>&1 && ! git merge-base --is-ancestor "$commit" HEAD 2>/dev/null; then
    fail "The computer where this file was made had a newer version of the code. Get that first: git pull"
  fi

  say "1 of 4  Putting your keys and settings in their place"
  place "$TMP/in/env" .env
  place "$TMP/in/override.yml" docker-compose.override.yml
  place "$TMP/in/master.key" "$KEY_FILE"
  # shellcheck disable=SC2086 # a list of words
  ports="$(docker compose config $ALL | sed -n 's/.*published: "\{0,1\}\([0-9]*\).*/\1/p' | sort -u)" || fail "docker-compose.override.yml or .env does not fit this version. Look at the message above."
  for port in $ports; do
    if (exec 3<> "/dev/tcp/127.0.0.1/$port") 2>/dev/null && [ -z "$(docker ps -q --filter "publish=$port" --filter label=com.docker.compose.project=careeros)" ]; then
      fail "Another program on this computer uses port $port, and CareerOS needs it. Stop that program, then start this again."
    fi
  done
  extra="$(docker compose config --services | grep -vxE 'mongo|redis|api|worker|web' | tr '\n' ' ' || true)"
  [ -z "$extra" ] || say "  not started: $extra- CareerOS does not need it. Take it out of docker-compose.override.yml, or \"docker compose up -d\" starts it."

  say "2 of 4  Building CareerOS, one part after the other. This takes some minutes"
  for part in api worker web; do
    docker compose build "$part" || fail "Building \"$part\" did not work. Close other programs, look at the internet connection, and start this again. It goes on where it stopped."
  done

  say "3 of 4  Bringing back all records and files"
  quiet docker compose stop api worker web
  [ -n "$had" ] || : > "$open"
  # shellcheck disable=SC2086 # a list of words
  quiet docker compose up --no-start $ALL
  quiet docker compose up -d mongo redis
  wait_for 120 "The database" mongo 1
  if [ -n "$had" ]; then
    env -u MONGODB_URI -u UPLOADS_VOLUME bash "$SCRIPTS/backup.sh" 2>"$TMP/log" | sed -n 's/^Backup written to /  saved: the CareerOS that was here, in /p' || { tail -n 15 "$TMP/log" >&2; fail "The CareerOS that is here could not be saved, so it was not replaced."; }
  fi
  : > "$open"
  TTL_OFF=1; expiry false
  printf 'RESTORE\n' > "$TMP/yes"
  env -u MONGODB_URI -u UPLOADS_VOLUME bash "$SCRIPTS/restore.sh" "$TMP/in" < "$TMP/yes" > "$TMP/log" 2>&1 || { tail -n 15 "$TMP/log" >&2; fail "The records could not be brought back. Start this again."; }
  [ ! -s "$TMP/in/app-backups.tar.gz" ] || docker run --rm -i --network none -v careeros_storage:/s --entrypoint tar mongo:7 -xzpf - -C /s < "$TMP/in/app-backups.tar.gz"
  records > "$TMP/records.txt"
  cmp -s "$TMP/records.txt" "$TMP/in/records.txt" || { diff "$TMP/in/records.txt" "$TMP/records.txt" >&2 || true; fail "Not all records are the same as in the file. Start this again."; }
  files > "$TMP/files.txt"
  [ -z "$(comm -23 "$TMP/in/files.txt" "$TMP/files.txt")" ] || fail "Not all files are the same as in the file. Start this again."
  expiry true; TTL_OFF=""

  say "4 of 4  Starting CareerOS"
  # shellcheck disable=SC2086 # a list of words
  quiet docker compose up -d $ALL
  wait_for 180 "CareerOS" docker exec careeros-web-1 node -e "fetch('http://127.0.0.1:3000/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
  now="$(sign_ins || true)"
  rm -f "$open"

  say ""
  say "CareerOS runs on this computer: http://localhost:3000"
  say "  Records: $(awk '{n += $2} END {print n}' "$TMP/records.txt"), all the same as on the computer before."
  say "  Files: $(wc -l < "$TMP/in/files.txt" | tr -d ' '), all the same."
  say "  Stored sign-ins that can be opened: ${now:-not checked}. On the computer before: ${signs:-not checked}."
  say "Sign in with the same email and password as before."
  say "When everything works, delete the move file on both computers. It holds all your keys: $file"
  say "Next: docs/MOVE_TO_ANOTHER_PC.md, part 4."
}

WHAT="" ARG="" KEEP="" REPLACE="" PASSWORD_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --keep-running) KEEP=1 ;;
    --replace) REPLACE=1 ;;
    --password-file) PASSWORD_FILE="${2:-}"; [ -f "$PASSWORD_FILE" ] || fail "There is no file ${PASSWORD_FILE:-after --password-file}"; shift ;;
    -*) fail "Unknown option: $1" ;;
    *) if [ -z "$WHAT" ]; then WHAT="$1"; elif [ -z "$ARG" ]; then ARG="$1"; else fail "Too many words: $1"; fi ;;
  esac
  shift
done
case "$WHAT" in
  pack | unpack) docker_works; "$WHAT" "$ARG" ;;
  *) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
