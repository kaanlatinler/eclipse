# Status

**Current phase: 5, friends. People find each other, write directly and in groups, choose who may reach them, and are notified. Voice and video come next.**

A feature is marked done only after a test has exercised it, not when its code exists.

| Phase | Result | State |
| --- | --- | --- |
| 0 | Architecture, security boundaries, data model, contracts | Done |
| 1 | Monorepo. API, desktop, PostgreSQL, Redis, storage and LiveKit start. CI runs | Done |
| 2 | Accounts: register, verify, login, rotation, reset, sessions, security tests | Done |
| 3 | Profiles, servers, members, roles, permissions, invitations, channels | Done |
| 4 | Messages: real time, edits, replies, reactions, attachments, unread, search | Done |
| 5 | Friends, blocks, direct and group conversations, notifications | In review |
| 6 | Voice, video, group calls, screen sharing, tested with several real clients | Next |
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
- Messages, over two API instances: who receives what, access taken away and given while connected, session end and token expiry of connections, a lost Redis, too many connections, repeated sending, paging, editing, deletion, reactions, pins, mentions, unread counts, search, flooding.
- Files: type, size and quota limits, disguised content, an upload URL used twice, access through the message, cleanup. Link previews: private and special addresses, redirects, endless pages, pages made to be slow, silent name servers.
- A conversation between two running apps: typing, answers, files, unread marks, history, search, a lost connection, a channel that is hidden while open.
- Friends, privacy and blocks: each way of contact in both directions, concurrent requests, equal answers for a block, a setting and nobody, and the ways around the rules that a separate review found. Presence over several devices and two API instances.
- Conversations: every endpoint as an outsider, groups through joining, removal and a last person leaving, deleted accounts. Notifications: levels, reading, and that they go when the message or the access goes.
- Three people in three running apps: requests, being away, direct and group messages, notifications of the operating system with and without text, an invitation, a block.
- Not yet run on Windows or macOS.

## Known limitations

- End-to-end encryption is not planned for the first version. The server can read messages.
- Clients are desktop only.
- A new display name shows up for others when they load the server or its messages again.
- Search finds whole words, not parts of them.
- Reporting a message comes with phase 8, where somebody can act on the report.
- A link preview is lost if the API stops in the seconds before it is ready.
- Server icons and avatars are not built yet.
- Somebody whose connection crashes is shown as online for up to 75 seconds, and in lists that are already open until those are read again.
- Passwords are not checked against lists of leaked ones, and there is no second factor.
- An email is lost if the API stops in the seconds before it is delivered. Asking for another code solves it.
