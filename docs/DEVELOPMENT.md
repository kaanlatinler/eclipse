# Development

## Requirements

Node 24.9 or later within 24, pnpm 10.28 (`corepack enable`), and Docker with Compose. On Windows, use Docker Desktop.

## First run

```sh
pnpm install
pnpm run setup          # creates .env with random local secrets
pnpm services:up        # PostgreSQL, Redis, S3 storage, LiveKit, Mailpit
pnpm db:migrate
pnpm dev:api            # http://127.0.0.1:4000
pnpm dev:desktop        # in a second terminal
```

The first `services:up` takes about a minute, because storage needs time before it accepts writes.

Nothing leaves your machine: every email the API sends lands in Mailpit at http://127.0.0.1:8025. The codes for new accounts are there.

After pulling a change that adds variables, compare `.env` with `.env.example`. `pnpm run setup` never changes an existing `.env`.

LiveKit reports to the API at `host.docker.internal:4000` who comes and goes. With Docker Desktop that works by itself. On Linux it arrives only if the API listens on more than `127.0.0.1`. Without it everything still works, but somebody whose app crashed stays in a voice channel for up to 30 seconds longer.

The tests give each app a made-up camera and microphone. To try calls alone, run `pnpm build`, and then in `apps/desktop` twice `pnpm exec electron . --user-data-dir=<folder>`, each with its own folder and account.

## Commands

| Command | Does |
| --- | --- |
| `pnpm lint`, `pnpm format` | ESLint and Prettier |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm build` | Shared package, API, desktop |
| `pnpm test` | API unit and integration tests. Needs the services running and migrated |
| `pnpm test:e2e` | Desktop end-to-end tests. Needs the services and `pnpm build`, and port 4000 free. On Linux without a display, run them through `apps/desktop/e2e/with-display.sh`, which needs `xvfb`, `openbox` and `xdotool` |
| `pnpm --filter @eclipse/api perf` | Measures the API against a database of its own, `eclipse_perf`, with 20,000 people and 2.3 million messages. Filling it the first time takes about four minutes. `--only=<text>` runs some of the measurements, `--fresh` fills it again. Needs `pnpm build` |
| `pnpm admin grant <username>` | Makes somebody an administrator of the platform. `revoke` takes it back, `list` shows them. Needs `pnpm build`. The app shows it after a restart |
| `pnpm services:down` | Stop the services and keep their data |

The end-to-end tests run with Chromium's sandbox on, so they do not run as root. If Linux refuses to start the sandbox:

```sh
sudo chown root apps/desktop/node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 apps/desktop/node_modules/electron/dist/chrome-sandbox
```

On Linux the tests use the desktop keyring when there is one. Without one they check that the session is not saved.

CI runs all tests on Linux, Windows and macOS, and builds the installers on the last two. Those machines cannot run Linux containers, so `scripts/native-services.mjs` starts the same services there without Docker. It is meant for a machine that is thrown away afterwards.

## Environment variables

`.env.example` lists them all with local values. The API validates its own at start and names what is wrong.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `NODE_ENV` | API | `development`, `test` or `production`. Production enforces strong passwords and https origins |
| `API_HOST`, `API_PORT` | API | Listen address |
| `TRUSTED_PROXY_HOPS` | API | Number of reverse proxies in front. Must be exact, or client addresses are wrong. Required in production |
| `ALLOWED_ORIGINS` | API | Exact origins that may call the API |
| `DATABASE_URL`, `REDIS_URL` | API | Connection strings |
| `DATABASE_CONNECTIONS` | API | At most this many for each instance, 20 by default. All instances together have to stay below `max_connections` of PostgreSQL, which is 100 by default |
| `AUTH_SECRET` | API | At least 43 random characters. Signs access tokens and protects emailed codes. Changing it ends every access token and code, not sessions |
| `SMTP_URL`, `MAIL_FROM` | API | Outgoing mail |
| `S3_*` | API | Object storage. Clients use the same endpoint, so it has to be reachable for them, and it has to allow `PUT` from the app's origin (CORS). Outside production the API creates the bucket |
| `MAX_FILE_MB`, `STORAGE_QUOTA_MB` | API | Largest file (25) and storage per person (1024) |
| `LIVEKIT_URL` | API | Where clients connect. Must be `wss://` in production |
| `LIVEKIT_API_URL` | API | Where the API reaches LiveKit, if that is another address |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | API, LiveKit | The key pair that both share |
| `ECLIPSE_UPDATE_URL` | Desktop build | Optional. The https folder with the installers and the `latest*.yml` files. Without it the app does not update itself |
| `ECLIPSE_API_URL`, `ECLIPSE_STORAGE_URL`, `ECLIPSE_MEDIA_URL` | Desktop build | Fixed into the build. Must be https, or wss for LiveKit, unless it is a loopback address. The storage address includes the bucket, such as `https://files.example.com/eclipse`. The media address is the `LIVEKIT_URL` of the API |

## Installers

`pnpm build`, then `pnpm --filter @eclipse/desktop package` makes the installers for the system it runs on, in `apps/desktop/release`: NSIS on Windows, DMG and ZIP on macOS, AppImage and deb on Linux. It publishes nothing.

To release an update, raise the version in `apps/desktop/package.json`, build with `ECLIPSE_UPDATE_URL`, and put everything from `release` that has the new version, together with the `latest*.yml` files, into that folder. The `.yml` files go last.

Installers are unsigned until `electron-builder` finds a certificate: `CSC_LINK` and `CSC_KEY_PASSWORD`, and for notarization on macOS `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. macOS refuses to update an unsigned app.

## Database changes

Edit `apps/api/prisma/schema.prisma`, then in `apps/api` create the migration with `node --env-file=../../.env node_modules/prisma/build/index.js migrate dev --create-only --name <name>`. Read the SQL, add any constraint Prisma cannot express, and run `pnpm db:migrate`.

## Dependencies

Versions are exact. pnpm refuses a release younger than three days, and runs install scripts only for the packages listed in `pnpm-workspace.yaml`.

`pnpm audit` still reports `glob` and `minimatch` as moderate. Jest brings them in and gives them only our own patterns, and it does not work with the repaired major versions. Nothing of it is in the app or the API.
