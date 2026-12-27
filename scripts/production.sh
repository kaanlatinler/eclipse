#!/usr/bin/env bash
# Runs Eclipse on one host. docs/DEPLOYMENT.md explains every command.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."

ENV_FILE=.env.production

usage() {
  cat <<'TEXT'
Usage: scripts/production.sh <command>

  init                make .env.production with random secrets
  certificate         get the certificate, the first time or after changing a name
  renew               renew it if it is about to end
  host-nginx          with PROXY=shared: print the settings for the Nginx that has the ports
  deploy              build, back up, migrate the database, start
  check               tell what is wrong, if anything is
  backup              write the database to BACKUP_DIR
  verify-backup [f]   restore a backup, or the newest, into a database that is thrown away
  restore <file>      replace the database with a backup
  publish <folder>    offer the installers in it, and the update, at /downloads/
  admin <...>         list | grant <username> | revoke <username>
  compose <...>       docker compose with everything filled in, such as: compose logs -f api
TEXT
}

fail() {
  echo "$1" >&2
  exit 1
}

compose() {
  local files=(-f infra/docker/compose.yml)
  if shared; then files+=(-f infra/docker/compose.shared.yml); fi
  # What is different on this host only. Git ignores it.
  if [[ -e infra/docker/compose.local.yml ]]; then files+=(-f infra/docker/compose.local.yml); fi
  docker compose --env-file "$ENV_FILE" "${files[@]}" "$@"
}

# One value from .env.production. Not sourced, so nothing in the file can run.
setting() {
  local value
  value=$(sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1)
  value=${value#\"}
  echo "${value%\"}"
}

# Whether another Nginx has the ports 80 and 443 of this host, and the certificates.
shared() {
  case $(setting PROXY) in
    shared) return 0 ;;
    own | '') return 1 ;;
    *) fail 'PROXY has to be own or shared.' ;;
  esac
}

running() {
  [[ -n $(compose ps --status running --quiet "$1") ]]
}

sql() {
  compose exec -T postgres psql -U eclipse -d "$1" -v ON_ERROR_STOP=1 -qAtX -c "$2"
}

newest_backup() {
  find "$(setting BACKUP_DIR)" -maxdepth 1 -name 'eclipse-*.dump' | sort | tail -n 1
}

init() {
  [[ ! -e $ENV_FILE ]] || fail "$ENV_FILE exists already. Nothing changed."
  local line
  while IFS= read -r line; do
    echo "${line/<generate>/$(openssl rand -hex 32)}"
  done <.env.production.example >"$ENV_FILE.new"
  mv "$ENV_FILE.new" "$ENV_FILE"
  echo "Made $ENV_FILE. Fill in the empty lines, then run: scripts/production.sh certificate"
}

certificate() {
  if shared; then fail 'With PROXY=shared the certificate belongs to the Nginx of this host.'; fi
  local how=(--standalone)
  if running nginx; then how=(--webroot -w /srv/challenges); fi
  compose run --rm certbot certonly --non-interactive --agree-tos \
    --email "$(setting CERTIFICATE_EMAIL)" --cert-name eclipse --key-type ecdsa "${how[@]}" \
    -d "$(setting API_DOMAIN)" -d "$(setting LIVEKIT_DOMAIN)" -d "$(setting TURN_DOMAIN)" "$@"
  use_certificate
}

# Nginx reads the new one without losing a connection. LiveKit reads it only at start: calls break
# off, and the apps come back by themselves after a few seconds.
use_certificate() {
  if running nginx; then compose kill --signal HUP nginx; fi
  if running livekit; then compose restart livekit; fi
}

renew() {
  if shared; then fail 'With PROXY=shared the certificate belongs to the Nginx of this host.'; fi
  local before after
  before=$(certificate_id)
  compose run --rm certbot renew --quiet --webroot -w /srv/challenges
  after=$(certificate_id)
  if [[ $before != "$after" ]]; then use_certificate; fi
}

# Without the part for https as long as there is no certificate: Nginx would refuse all of it.
host_nginx() {
  local text name
  shared || fail 'This is for PROXY=shared.'
  text=$(cat infra/nginx/host-challenge.conf.template)
  if [[ -e /etc/letsencrypt/live/$(setting API_DOMAIN)/fullchain.pem ]]; then
    text+=$'\n'$(cat infra/nginx/host.conf.template)
  fi
  for name in API_DOMAIN LIVEKIT_DOMAIN; do
    text=${text//"\${$name}"/$(setting "$name")}
  done
  echo "$text"
}

certificate_id() {
  compose exec -T nginx md5sum /etc/letsencrypt/live/eclipse/fullchain.pem
}

deploy() {
  local migrated
  mkdir -p "$(setting DOWNLOADS_DIR)"
  # Nginx reads it as somebody else.
  chmod 755 "$(setting DOWNLOADS_DIR)"
  compose build api
  compose up --detach --wait postgres redis
  # On a line of its own: if the question fails, everything ends here, before a migration.
  migrated=$(sql eclipse "SELECT to_regclass('_prisma_migrations')")
  if [[ -n $migrated ]]; then backup; fi
  compose run --rm migrate
  compose up --detach --wait
  # Nginx does not notice by itself that its settings changed.
  compose exec -T nginx sh -c \
    'NGINX_ENTRYPOINT_QUIET_LOGS=1 /docker-entrypoint.d/20-envsubst-on-templates.sh && nginx -t -q -c /run/eclipse/nginx.conf'
  compose kill --signal HUP nginx
  echo 'Running.'
}

backup() {
  local folder file days
  folder=$(setting BACKUP_DIR)
  days=$(setting BACKUP_DAYS)
  [[ $days =~ ^[0-9]+$ ]] || fail 'BACKUP_DAYS has to be a number.'
  mkdir -p "$folder"
  file="$folder/eclipse-$(date -u +%Y%m%dT%H%M%SZ).dump"
  compose exec -T postgres pg_dump -U eclipse --format custom eclipse >"$file.part"
  # Reads all of it, so a file that ends too early is noticed.
  compose exec -T postgres pg_restore --file=/dev/null <"$file.part"
  mv "$file.part" "$file"
  # Older ones go only after a new one is there.
  find "$folder" -maxdepth 1 -name 'eclipse-*.dump*' -mtime "+$days" -delete
  echo "Backup: $file ($(du -h "$file" | cut -f1))"
}

verify_backup() {
  local file=${1:-$(newest_backup)} name="eclipse-verify-$$"
  [[ -f $file ]] || fail 'There is no backup.'
  # shellcheck disable=SC2064 # The name is known now, and gone later.
  trap "docker rm --force --volumes $name >/dev/null" EXIT
  docker run --detach --name "$name" --network none \
    --env POSTGRES_USER=eclipse --env POSTGRES_HOST_AUTH_METHOD=trust \
    "$(compose config --images postgres)" >/dev/null
  # On TCP it answers only once it is set up. Without a network that is still there.
  local tries=0
  until docker exec "$name" pg_isready -q -h 127.0.0.1 -U eclipse; do
    ((++tries < 60)) || fail 'The database for the test did not start.'
    sleep 1
  done
  docker exec -i "$name" pg_restore -U eclipse -d eclipse --exit-on-error <"$file"
  echo "$file can be restored. In it:"
  docker exec "$name" psql -U eclipse -d eclipse -v ON_ERROR_STOP=1 -AtX -F ' ' -c \
    "SELECT 'people:', count(*)::text FROM users
     UNION ALL SELECT 'messages:', count(*)::text FROM messages
     UNION ALL SELECT 'newest message:', to_char(max(\"createdAt\") AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI \"UTC\"') FROM messages"
}

# One line for each: id, name, and a value that changes with password, state and role.
accounts() {
  sql "$1" "SELECT concat_ws(' ', id, username,
    md5(concat_ws('/', \"passwordHash\", status, \"platformRole\"))) FROM users"
}

restore() {
  local file=${1:-} old answer work
  [[ -f $file ]] || fail 'Which file? scripts/production.sh restore <file>'
  compose up --detach --wait postgres redis
  compose exec -T postgres pg_restore --file=/dev/null <"$file"
  echo "Everything since $(basename "$file") will be gone, also what protects people: new"
  echo 'passwords, suspensions, bans, blocks and deleted accounts. docs/DEPLOYMENT.md says what to do.'
  read -rp "Type 'restore' to go on: " answer
  [[ $answer == restore ]] || fail 'Nothing changed.'
  old="eclipse_before_$(date -u +%Y%m%dt%H%M%S)"
  sql postgres 'DROP DATABASE IF EXISTS eclipse_restore' 2>/dev/null
  sql postgres 'CREATE DATABASE eclipse_restore'
  # The running database is not touched until the backup is in completely.
  compose exec -T postgres pg_restore -U eclipse -d eclipse_restore --exit-on-error <"$file"
  # Somebody may have ended a session since, because it was stolen. It must not come back.
  sql eclipse_restore "UPDATE sessions SET \"revokedAt\" = now(), \"revokeReason\" = 'restore'
    WHERE \"revokedAt\" IS NULL"
  compose stop api
  sql postgres "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'eclipse'" \
    >/dev/null
  echo "The database from before becomes $old."
  # Both or none: psql sends them as one transaction.
  sql postgres "ALTER DATABASE eclipse RENAME TO $old; ALTER DATABASE eclipse_restore RENAME TO eclipse"
  compose run --rm migrate
  compose up --detach --wait
  echo "Restored. Everybody has to sign in again."
  work=$(mktemp -d)
  accounts "$old" >"$work/before"
  accounts eclipse >"$work/now"
  echo 'Accounts whose password, state or role is an old one again, or that were deleted since:'
  # The first file is remembered by account. Whoever is in it with the same value is left out.
  awk 'NR == FNR { before[$1] = $3; next } before[$1] != $3 { print "  " $2 }' \
    "$work/before" "$work/now"
  rm -r "$work"
  echo "The database from before is still there as $old. When nobody needs it:"
  echo "  scripts/production.sh compose exec postgres dropdb -U eclipse $old"
}

# The files that announce the version go last: whoever sees them can load the rest.
publish() {
  local from=${1:-} to file
  [[ -f $from/SHA256SUMS ]] || fail 'Which folder? It has to hold a release with its SHA256SUMS.'
  (cd "$from" && sha256sum --quiet --strict --check SHA256SUMS)
  to=$(setting DOWNLOADS_DIR)
  for file in $(cd "$from" && awk '{ print $2 }' SHA256SUMS | grep -v '\.yml$') \
    $(cd "$from" && awk '{ print $2 }' SHA256SUMS | grep '\.yml$'); do
    install -m 644 "$from/$file" "$to/$file.part"
    mv "$to/$file.part" "$to/$file"
  done
  echo "Published in $to:"
  ls "$to"
}

check() {
  local problems=() service state name newest used
  for service in postgres redis api livekit nginx; do
    state=$(compose ps --format '{{.Health}}' "$service")
    [[ $state == healthy ]] || problems+=("$service is ${state:-not running}")
  done
  # What people get, for each name. TURN answers with its own.
  for name in API LIVEKIT TURN; do
    if [[ $name == TURN ]] && shared; then continue; fi
    name=$(setting "${name}_DOMAIN")
    if ! openssl s_client -connect 127.0.0.1:443 -servername "$name" </dev/null 2>/dev/null |
      openssl x509 -noout -checkend $((14 * 86400)) >/dev/null 2>&1; then
      problems+=("the certificate of $name is missing or ends within 14 days")
    fi
  done
  newest=$(newest_backup 2>/dev/null || true)
  if [[ -z $newest || -z $(find "$newest" -mmin -1560) ]]; then
    problems+=('the last backup is older than 26 hours')
  fi
  used=$(df --output=pcent "$(docker info --format '{{.DockerRootDir}}')" | tr -dc '0-9')
  ((used < 85)) || problems+=("the disk is $used % full")
  if ((${#problems[@]})); then
    printf 'Eclipse: %s\n' "${problems[@]}" >&2
    exit 1
  fi
}

command=${1:-}
[[ $# -eq 0 ]] || shift
case $command in
  init) init ;;
  certificate | renew | host-nginx | deploy | check | backup | verify-backup | restore | publish | admin | compose)
    [[ -f $ENV_FILE ]] || fail "There is no $ENV_FILE. Run: scripts/production.sh init"
    case $command in
      host-nginx) host_nginx ;;
      verify-backup) verify_backup "$@" ;;
      admin) compose exec -T api node dist/admin-cli.js "$@" ;;
      *) "$command" "$@" ;;
    esac
    ;;
  *)
    usage
    [[ -z $command ]] || exit 1
    ;;
esac
