# Status

**Current phase: 3, core data and permissions. People can set a profile, create and join servers, and manage members, roles, channels, invitations and bans. Channels hold no messages yet.**

A feature is marked done only after a test has exercised it, not when its code exists.

| Phase | Result | State |
| --- | --- | --- |
| 0 | Architecture, security boundaries, data model, contracts | Done |
| 1 | Monorepo. API, desktop, PostgreSQL, Redis, storage and LiveKit start. CI runs | Done |
| 2 | Accounts: register, verify, login, rotation, reset, sessions, security tests | Done |
| 3 | Profiles, servers, members, roles, permissions, invitations, channels | In review |
| 4 | Messages: real time, edits, replies, reactions, attachments, unread, search | Next |
| 5 | Friends, blocks, direct and group conversations, notifications | |
| 6 | Voice, video, group calls, screen sharing, tested with several real clients | |
| 7 | Complete desktop interface and native integration | |
| 8 | Reports, moderation, administration | |
| 9 | Full test suite, security review, profiling, platform checks | |
| 10 | Production Compose, installers, updates, backup and restore drill | |

From phase 2 on, each phase ships its own screens, so the app is usable end to end throughout. Phase 7 completes and polishes them.

## Needed from the project owner

| What | When |
| --- | --- |
| Domain name, server, SMTP account, S3 bucket | Phase 10 |
| Windows code-signing certificate, Apple Developer account | Phase 10. Without them installers build but are unsigned, and macOS auto-update does not work |

## Tested so far

- API: environment validation, CORS, error shape, body limits, liveness and readiness.
- Local storage accepts only the exact signed upload and keeps objects private. LiveKit refuses a wrong secret.
- Desktop on Linux, sandboxed: reports an unreachable server and recovers, no Node.js in the page, CSP, navigation, popups, permissions and file serving are locked down.
- Accounts, against real PostgreSQL, Redis and a mail server: every endpoint, token rotation and reuse, parallel refresh and guesses, throttling, no enumeration by status or body, revocation, reset, email change, deactivation, deletion.
- The whole account flow in the built desktop app, with and without a system keyring, including restarts and a lost connection.
- Servers: every endpoint as an outsider (404) and as a plain member (403), role hierarchy and grants, concurrent joins and role changes, the ways around the rules that a separate review found, private channels through moves and category deletion, bans, transfer and deletion.
- The server flow with two people in two running apps, from invitation to ban.
- Not yet run on Windows or macOS.

## Known limitations

- End-to-end encryption is not planned for the first version. The server can read messages.
- Clients are desktop only.
- A change made by somebody else shows up when the window gets focus or the page is opened again. Live updates come with phase 4.
- Server icons, avatars and profile privacy settings are not built yet.
- Passwords are not checked against lists of leaked ones, and there is no second factor.
- An email is lost if the API stops in the seconds before it is delivered. Asking for another code solves it.
