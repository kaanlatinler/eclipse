# Deployment

One Linux host runs everything with Docker Compose: nginx, the API, PostgreSQL, Redis and LiveKit with TURN. Mail and object storage come from providers. `scripts/production.sh` does the work, and CI tries it on every change.

It has not run on a public server yet. What was tried, and what was not, is in [STATUS.md](STATUS.md).

```text
                       ┌ api.example.com ──── API ──┬─ PostgreSQL
443 TCP ── nginx ──────┼ livekit.example.com ─┐     ├─ Redis ─┐
                       └ turn.example.com ────┴ LiveKit ───────┘
UDP, 7881 TCP ──────────────────────────────────┘   └─ mail and object storage, outside
```

## What you need

- A Linux host with a public IPv4 address, Docker 28 or later with Compose, git and openssl. 4 vCPUs, 8 GB of memory and 40 GB of disk are a start for some hundred people who write and a few dozen who talk. That is an estimate from the measurements in [ARCHITECTURE.md](ARCHITECTURE.md), not a promise.
- Three names with an A record for that address, and no AAAA record: one for the API, one for LiveKit, one for TURN.
- An SMTP account with a login, on port 465 or with STARTTLS. Set up SPF, DKIM and DMARC for the sender, or the codes for new accounts land in spam.
- A bucket at any S3-compatible provider.

### The bucket

- Private, without any public access. Clients get signed URLs that last minutes.
- A key of its own that may read, write, delete and list in this bucket and do nothing else.
- CORS: allow `PUT` from the origin `app://eclipse` with the header `Content-Type`. If the provider refuses that origin, allow `*`. It gives nothing away, because every request needs a signature.
- Turn on versioning, and delete old versions after 14 days. That is the backup of the files. Keep it as long as `BACKUP_DAYS`.

### The firewall

| Port | Open to |
| --- | --- |
| 80, 443 TCP | Everybody |
| 7881 TCP, 3478 UDP, 50000 to 60000 UDP | Everybody |
| 22 TCP | You |
| Everything else | Nobody |

It matters: LiveKit listens on every address for 5349 and 30000 to 40000 as well. The API and Redis listen on 127.0.0.1 only, PostgreSQL only inside Docker.

## The first start

```sh
git clone https://github.com/kaanlatinler/eclipse.git && cd eclipse
scripts/production.sh init          # makes .env.production with random secrets
nano .env.production                # fill in the empty lines
scripts/production.sh certificate   # from Let's Encrypt, whose terms you accept with it
scripts/production.sh deploy
scripts/production.sh check         # says nothing if all is well. The first backup comes next
```

Keep a copy of `.env.production` in a password manager. Without `AUTH_SECRET` everybody's open codes and access tokens end, and without `POSTGRES_PASSWORD` nobody gets into the database.

If other sites live on the host already, read the next part first.

### Next to other sites

If an Nginx on the host has the ports 80 and 443, it keeps them, and its certificates. Eclipse then listens on 127.0.0.1 only: 4000, 6379, 6789, 7880, 8080 and 8443 have to be free. In `.env.production`:

- `PROXY=shared`
- `TURN_DOMAIN` is the same as `LIVEKIT_DOMAIN`. A third name is not needed.
- Less memory, if the host is small. For 4 GB that others use as well: `API_MEMORY=768m`, `POSTGRES_MEMORY=512m`, `POSTGRES_SHARED_BUFFERS=128MB`, `LIVEKIT_MEMORY=1g`. Enough for a small circle, not measured for more.

Instead of `certificate`, as root:

```sh
mkdir -p /var/www/eclipse
scripts/production.sh host-nginx > /etc/nginx/conf.d/eclipse.conf && nginx -t && nginx -s reload
certbot certonly --webroot -w /var/www/eclipse -d <API_DOMAIN> -d <LIVEKIT_DOMAIN> --deploy-hook 'nginx -s reload'
scripts/production.sh host-nginx > /etc/nginx/conf.d/eclipse.conf && nginx -t && nginx -s reload
scripts/production.sh deploy
```

The second time it prints the part for https too. Certbot renews that certificate itself, so leave `renew` out of the jobs below.

What is lost: TURN over TLS needs port 443 for itself. People whose network lets nothing out but web traffic can write, but not talk.

### The rest

Make an account in the app, and make it an administrator: `scripts/production.sh admin grant <username>`. Have at least two, because nobody sees reports about themselves.

Some jobs have to run by themselves. As root, `crontab -e`:

```cron
MAILTO=you@example.com
17 3 * * *  /srv/eclipse/scripts/production.sh backup > /dev/null
47 3 * * *  /srv/eclipse/scripts/production.sh renew
17 4 * * 0  /srv/eclipse/scripts/production.sh verify-backup > /dev/null
*/10 * * * * /srv/eclipse/scripts/production.sh check
```

Cron mails whatever goes wrong, if the host can send mail.

## A new version

```sh
git pull
scripts/production.sh deploy
```

It builds the image, backs up the database, applies the migrations and replaces the API. The apps connect again by themselves after a few seconds. LiveKit restarts only if its own settings or version changed, and that ends the calls for a moment.

To go back, check out the version from before and deploy it. Migrations are not undone. A version works with the database of the next one, because columns are dropped one release after they were last used. If that is not enough, restore the backup that `deploy` made.

## Backups

`backup` writes the whole database to `BACKUP_DIR`, reads the file once to see that it is complete, and deletes files older than `BACKUP_DAYS`. Redis holds nothing that has to survive.

**A backup on the same disk is lost with it.** Copy the folder to another place every day, encrypted, because it holds messages and email addresses. With [restic](https://restic.net), for example: `restic backup /var/backups/eclipse`. Somebody who deletes their account is in the backups until those are deleted.

`verify-backup` restores the newest one, or the one you name, into a database without a network that is thrown away, and counts what is in it.

`restore <file>` puts it into place:

1. The backup goes into a second database. Until it is in completely, nothing changes.
2. The API stops, the two change places, migrations run, and the API starts.
3. Everybody has to sign in again. Otherwise a session that somebody ended because it was stolen would be back.
4. The database from before stays, under another name. The script says how to delete it.

What people and moderators did since the backup is gone, and some of it protected somebody. Before you tell people that it works again:

- The script names the accounts whose password, state or role is an old one again, and those that had been deleted. Suspend again who was suspended, and delete again who had gone. Have the others set a new password: the old one may be the stolen one.
- Bans, blocks, roles and invitations are as they were. The database from before still has the newer ones.
- Messages may point to files that were deleted since. They are still in the bucket behind a delete marker, until the old versions expire. Remove the markers that are newer than the backup.

On a new host: install Docker, clone the repository, bring `.env.production` and the backup, point the names to it, then `certificate`, `deploy` and `restore`. To rehearse that while the old host runs, use a different bucket and mail account.

## Watching it

- `check` looks at the health of every service, the certificates as clients see them, the age of the last backup, and the disk.
- Let a service outside ask `https://<API_DOMAIN>/health/ready` every minute. It answers 200 only if the API reaches its database and Redis. The host cannot report that it is down itself.
- `scripts/production.sh compose logs --since 1h api` shows the log, one JSON object per line. Each service keeps 250 MB. Tokens, passwords and message content are never in it. Client addresses are in the log of nginx.
- LiveKit has metrics for Prometheus at `127.0.0.1:6789/metrics`.
- `scripts/production.sh compose stats` shows memory and processor.

## Settings of a host

What is different on one host goes into `infra/docker/compose.local.yml`, which git ignores and every command reads. Memory limits are in `.env.production`. When you raise `POSTGRES_MEMORY`, raise `shared_buffers` with it, to about a quarter.

To change a secret:

| Secret | How |
| --- | --- |
| `AUTH_SECRET`, `REDIS_PASSWORD`, `LIVEKIT_API_SECRET`, SMTP, S3 | Change it in `.env.production` and run `deploy`. A new `AUTH_SECRET` ends open codes, sessions go on |
| `POSTGRES_PASSWORD` | First `scripts/production.sh compose exec postgres psql -U eclipse -c '\password'`, then the file, then `deploy` |

PostgreSQL 19 and later need a dump and a restore. Changing the number in `compose.yml` is not enough.

## The desktop app

The app knows its server from the build. In the repository settings on GitHub, make an environment called `release`. Give it yourself as a reviewer and allow only the branch `main`, so that nobody else can use the certificates.

| Variable of `release` | Value |
| --- | --- |
| `ECLIPSE_API_URL` | `https://<API_DOMAIN>` |
| `ECLIPSE_STORAGE_URL` | `<S3_ENDPOINT>/<S3_BUCKET>` |
| `ECLIPSE_MEDIA_URL` | `wss://<LIVEKIT_DOMAIN>` |
| `ECLIPSE_UPDATE_URL` | `https://<API_DOMAIN>/downloads/` |

| Secret of `release` | Value |
| --- | --- |
| `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD` | A code-signing certificate as `.pfx` in base64. Most new ones exist only on a token or in a cloud service. For those, set up [signing in electron-builder](https://www.electron.build/code-signing-win) instead |
| `MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PASSWORD` | “Developer ID Application” as `.p12` in base64 |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | For notarization |

Without the secrets the installers are built unsigned, and the run says so. Windows then warns whoever installs them, macOS refuses to open them without a detour and never updates them, and an update is as trustworthy as the server it comes from. Do not hand unsigned builds to the public.

For each release:

1. Raise the version in `apps/desktop/package.json` and merge it.
2. On GitHub: Actions, Release, Run workflow. It builds for the three systems and makes a **draft** release with checksums. Nobody else sees it.
3. Install and try it. Then publish the draft, if you want it on GitHub.
4. On the host: `gh release download v<version> --dir /tmp/release`, then `scripts/production.sh publish /tmp/release`. From then on people can download it at `https://<API_DOMAIN>/downloads/<file>`, and installed apps find it within four hours.

Deploy the API before the app if both changed.

## Growing

In this order: a larger host. PostgreSQL and Redis as managed services. More instances of the API, which share Redis and need no sticky sessions, because the app uses only WebSockets. More LiveKit nodes, see [MEDIA-DEPLOYMENT.md](MEDIA-DEPLOYMENT.md).
