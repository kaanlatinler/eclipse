#!/usr/bin/env bash
# Starts the production setup on a machine that is thrown away afterwards, as in CI, and tries its
# commands. Mail and storage lead nowhere, and the certificate is made up.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ -n ${CI:-} ]] || { echo 'Only for CI: it writes .env.production and /etc/hosts.' >&2; exit 1; }

production() { scripts/production.sh "$@"; }
step() { printf '\n== %s\n' "$1"; }
trap 'production compose logs --tail 50; production compose ps --all' ERR

step 'Settings'
production init
work=$(mktemp -d)
while IFS='=' read -r name value; do
  sed -i "s|^$name=.*|$name=$value|" .env.production
done <<TEXT
API_DOMAIN=api.eclipse.test
LIVEKIT_DOMAIN=livekit.eclipse.test
TURN_DOMAIN=turn.eclipse.test
CERTIFICATE_EMAIL=nobody@eclipse.test
SMTP_URL=smtp://nobody:nothing@smtp.eclipse.test:587
S3_ENDPOINT=https://s3.eclipse.test
S3_REGION=nowhere
S3_BUCKET=eclipse
S3_ACCESS_KEY_ID=nobody
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
BACKUP_DIR=$work/backups
DOWNLOADS_DIR=$work/downloads
TEXT
echo '127.0.0.1 api.eclipse.test livekit.eclipse.test turn.eclipse.test' | sudo tee -a /etc/hosts
production compose run --rm --entrypoint sh certbot -c '
  mkdir -p /etc/letsencrypt/live/eclipse && cd /etc/letsencrypt/live/eclipse &&
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 \
    -subj /CN=api.eclipse.test -keyout privkey.pem -out fullchain.pem \
    -addext subjectAltName=DNS:api.eclipse.test,DNS:livekit.eclipse.test,DNS:turn.eclipse.test'
production compose run --rm --entrypoint cat certbot /etc/letsencrypt/live/eclipse/fullchain.pem \
  >"$work/ca.pem"

get() { curl --silent --show-error --fail --max-time 10 --cacert "$work/ca.pem" "$@"; }
people() {
  production compose exec -T postgres psql -U eclipse -qAtXc 'SELECT count(*) FROM users'
}
register() {
  get https://api.eclipse.test/v1/auth/register -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1@eclipse.test\",\"username\":\"$1\",\"password\":\"correct horse battery\"}"
}

step 'The first start'
production deploy
get https://api.eclipse.test/health/ready
get https://livekit.eclipse.test/
[[ $(get --output /dev/null --write-out '%{redirect_url}' http://api.eclipse.test/x) == https://* ]]
register before
for path in v1/media/webhook v1/media/webhook/ v1/Media/webhook; do
  [[ $(curl -s --cacert "$work/ca.pem" -X POST -o /dev/null -w '%{http_code}' \
    "https://api.eclipse.test/$path") == 404 ]]
done

step 'Nothing but the proxy and LiveKit answers from outside'
address=$(hostname -I | cut -d' ' -f1)
for port in 4000 5432 6379 7880 8443; do
  if timeout 2 bash -c "</dev/tcp/$address/$port" 2>/dev/null; then
    echo "Port $port is open" >&2
    false
  fi
done

step 'The next version, with a backup first'
production deploy
production verify-backup
backup=$(find "$work/backups" -name '*.dump')

step 'Going back to the backup'
register after
[[ $(people) == 2 ]]
production compose exec -T postgres psql -U eclipse -qc "UPDATE users SET status = 'SUSPENDED'"
echo restore | production restore "$backup" | tee "$work/restore.log"
# Somebody suspended since then is named, and somebody new is not.
grep -qx '  before' "$work/restore.log"
if grep -qx '  after' "$work/restore.log"; then false; fi
[[ $(people) == 1 ]]
get https://api.eclipse.test/health/ready

step 'Installers'
mkdir "$work/release"
echo 1 >"$work/release/Eclipse.exe"
echo 2 >"$work/release/latest.yml"
(cd "$work/release" && sha256sum -- * >SHA256SUMS)
production publish "$work/release"
[[ $(get https://api.eclipse.test/downloads/latest.yml) == 2 ]]

step 'Finding what is wrong'
production check
production compose stop redis
if production check; then false; fi

step 'Next to an Nginx that was there before'
production compose down
sed -i 's/^PROXY=.*/PROXY=shared/' .env.production
if production certificate; then false; fi
mkdir -m 755 "$work/sites"
site() { production host-nginx >"$work/sites/eclipse.conf" && chmod 644 "$work/sites/eclipse.conf"; }
site
if grep -q 443 "$work/sites/eclipse.conf"; then false; fi
sudo mkdir -p /etc/letsencrypt/live/api.eclipse.test
production compose run --rm --entrypoint cat certbot /etc/letsencrypt/live/eclipse/privkey.pem |
  sudo tee /etc/letsencrypt/live/api.eclipse.test/privkey.pem >/dev/null
sudo cp "$work/ca.pem" /etc/letsencrypt/live/api.eclipse.test/fullchain.pem
sudo chmod 755 /etc/letsencrypt /etc/letsencrypt/live /etc/letsencrypt/live/api.eclipse.test
site
echo 'server { listen 80; server_name other.test; return 200 other; }' >"$work/sites/other.conf"
chmod 644 "$work/sites/other.conf"
chmod 755 "$work"
# The version of Ubuntu 24.04, which is older than ours.
docker run --detach --name host-nginx --network host -v "$work/sites:/etc/nginx/conf.d:ro" \
  -v /etc/letsencrypt:/etc/letsencrypt:ro nginx:1.24-alpine
production deploy
get https://api.eclipse.test/health/ready -H 'X-Forwarded-For: 192.0.2.7'
get https://livekit.eclipse.test/
[[ $(get https://api.eclipse.test/downloads/latest.yml) == 2 ]]
[[ $(get http://127.0.0.1/ -H 'Host: other.test') == other ]]
[[ $(curl -s --cacert "$work/ca.pem" -X POST -o /dev/null -w '%{http_code}' \
  https://api.eclipse.test/v1/media/webhook) == 404 ]]
if production compose logs nginx | grep -F 192.0.2.7; then false; fi
if (exec 3<>/dev/tcp/127.0.0.1/5349) 2>/dev/null; then false; fi
production check
docker rm --force host-nginx
