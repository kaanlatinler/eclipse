# Status

**Current phase: 0, architecture. No product feature works yet.**

A feature is marked done only after a test has exercised it, not when its code exists.

| Phase | Result | State |
| --- | --- | --- |
| 0 | Architecture, security boundaries, data model, contracts | In review |
| 1 | Monorepo. API, desktop, PostgreSQL, Redis, storage and LiveKit start. CI runs | Next |
| 2 | Accounts: register, verify, login, rotation, reset, sessions, security tests | |
| 3 | Profiles, servers, members, roles, permissions, invitations, channels | |
| 4 | Messages: real time, edits, replies, reactions, attachments, unread, search | |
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

## Known limitations

- End-to-end encryption is not planned for the first version. The server can read messages.
- Clients are desktop only.
