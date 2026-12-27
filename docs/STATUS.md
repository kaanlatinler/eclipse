# Status

**Current phase: 10, the production release. Everything is built. What is missing for opening it to people is under “Ready for release?”.**

A feature is marked done only after a test has exercised it, not when its code exists.

| Phase | Result | State |
| --- | --- | --- |
| 0 | Architecture, security boundaries, data model, contracts | Done |
| 1 | Monorepo. API, desktop, PostgreSQL, Redis, storage and LiveKit start. CI runs | Done |
| 2 | Accounts: register, verify, login, rotation, reset, sessions, security tests | Done |
| 3 | Profiles, servers, members, roles, permissions, invitations, channels | Done |
| 4 | Messages: real time, edits, replies, reactions, attachments, unread, search | Done |
| 5 | Friends, blocks, direct and group conversations, notifications | Done |
| 6 | Voice, video, group calls, screen sharing, tested with several real clients | Done |
| 7 | Complete desktop interface and native integration | Done |
| 8 | Reports, moderation, administration | Done |
| 9 | Full test suite, security review, profiling, platform checks | Done |
| 10 | Production Compose, installers, updates, backup and restore drill | In review |

From phase 2 on, each phase ships its own screens, so the app is usable end to end throughout. Phase 7 completes and polishes them.

## Needed from the project owner

| What | When |
| --- | --- |
| Domain name, server, SMTP account, S3 bucket | To put it online. [DEPLOYMENT.md](DEPLOYMENT.md) says what each has to be like |
| Windows code-signing certificate, Apple Developer account | Before strangers install it. Without them installers build but are unsigned, and macOS auto-update does not work |

## Ready for release?

Ready for a first server and a small circle of people who know what they are trying. Not yet for the public. No critical or high security problem is known. Nobody outside of this project has reviewed it, and this is no certification.

| What was asked for | State | What stands behind it |
| --- | --- | --- |
| Accounts, servers, channels, permissions, messages, files, friends, calls, moderation | Works | API and desktop tests, listed below |
| Several real people and apps at once | Works | Up to four running apps on one machine. Not yet over the internet |
| Windows, macOS, Linux | Works in CI | All tests run on the three systems. Real cameras, microphones and screens are untested |
| Installers | Built, unsigned | Need the two certificates |
| Updates | Tried on Linux | Windows and macOS need a signed build to try |
| Production setup | Works on one machine | With TLS, a certificate from a test authority and its renewal, mail and storage over TLS. Next to another Nginx as well. Not yet on a public server |
| Backup and recovery | Works | A backup restored into place, and checked without touching anything. CI repeats it |
| Load | Measured for 20,000 accounts and 300 connections | More is an estimate |

Before opening it to the public:

1. Put it on a server and go through “Is it working?” in [MEDIA-DEPLOYMENT.md](MEDIA-DEPLOYMENT.md) with two real people on different networks.
2. Sign the installers, install each on a real computer, and let it update once.
3. Restore a backup on another host.
4. Write terms of use and a privacy notice. The app keeps email addresses, client addresses of sessions, and messages.
5. Have somebody independent test the security.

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
- A conversation between two running apps: typing, answers, files, unread marks, history, search, a lost connection, a channel that is hidden while open, and messages that arrive while the history or the marks are loading.
- Friends, privacy and blocks: each way of contact in both directions, concurrent requests, equal answers for a block, a setting and nobody, and the ways around the rules that a separate review found. Presence over several devices and two API instances.
- Conversations: every endpoint as an outsider, groups through joining, removal and a last person leaving, deleted accounts. Notifications: levels, reading, and that they go when the message or the access goes.
- Three people in three running apps: requests, being away, direct and group messages, notifications of the operating system with and without text, an invitation, a block.
- Voice and calls on the server, with real LiveKit participants: who gets in, what they may send, being taken out by a lost right, kick, ban, block or ended session, not coming back with an old token even if they were not connected, the limit of a channel, Redis losing its data, ringing somebody again and again, one place at a time, ringing, answering, declining, missing, and groups.
- Three people in three running apps with made-up cameras and microphones: hearing each other, muting, three cameras at once, a shared screen, a moderator taking somebody out, calls between two and in a group of three, push to talk, changing devices during a call, an API that is away while somebody joins. By hand: LiveKit restarting during a call, after which all three came back in about a second, and muting at six moments of a repaired connection, after which nothing was sent.
- TURN with the production settings, on one machine: video through UDP, and through TLS on port 443 with UDP blocked.
- Pictures: type, size and exact dimensions, somebody else's file, a file of another kind, replacing, removing, cleanup. In two running apps: a server and a person get a picture that the other one sees.
- The desktop app itself: closing to the tray, invitation links, the global mute key, coming back after a crash of the interface, and where the window opens. First steps of a new account, finding servers, channels and people by keyboard, moving between places, the member panel, compact view, and a page that fails while the rest goes on.
- Reports, the moderation log and platform administration: every endpoint as an outsider, a member, a moderator without the channel and an ordinary person, what each side learns of the other's reports, reports about oneself, two people closing the same one, flooding, a suspended account's sessions, connections and sign-in, and that deleting a server or suspending takes the password.
- Four people in four running apps: reporting a message to the moderators and past them, handling both, a notification of the deleted message, suspending somebody who is out at once, and deleting a server. The command that makes somebody an administrator.
- Updating, by hand on Linux: an installed AppImage found the next version on a local server, loaded it, replaced itself and started again.
- Windows and macOS: all tests and building the installers run there in CI. Nobody has installed the app there by hand yet, and the installers are unsigned. The deb is built but not installed anywhere.
- The production setup on one machine, with the real app built for it: signing up by mail, a server, a message with a file, a voice channel, and somebody whose app was killed. Getting and renewing the certificate, with calls coming back. A backup, checking it, and restoring it. `check` notices a stopped service and a certificate that is about to end.
- Under load, on one machine with 20,000 people and 2.3 million messages: every list and search, sending, 300 connections at once, and deleting a server with half a million messages. The numbers are in [ARCHITECTURE.md](ARCHITECTURE.md). In the app: scrolling through thousands of messages without growing or jumping.
- One person asking for too much at once, searching too often, and an API instance that stops while it looks at a voice room.

- The website in `website/`, in Chromium: every page and link, seven widths from 320 to 2560, automated accessibility checks, keyboard, mobile menu, search, reduced motion, without JavaScript, and with a sample release. Its files behind a real Nginx.

## Website

Built, in `website/`, and online at https://eclipsechat.oriondevelopment.com.tr since 2026-12-27. [Its README](../website/README.md) says how to change and publish it. Missing from the project owner:

- A support email, and an invitation to an official server.
- Everything that `website/src/config/legal.ts` leaves empty, and a lawyer who reads both texts. Until then both pages say that they are drafts.
- A published release. Until then the website offers no download.

## Known limitations

- End-to-end encryption is not planned for the first version. The server can read messages.
- Clients are desktop only.
- A new display name or picture shows up for others when they load the server or its messages again.
- Push to talk works only while the window of Eclipse is in front.
- Sharing a screen does not share the sound of the computer.
- On Linux with Wayland, screen sharing depends on the desktop's own dialog and is not tested.
- Search finds whole words, not parts of them.
- A reported file is gone once its author deletes the message. The report keeps the name.
- Somebody whom moderators took out of a server, or whose message they deleted, is not told the reason.
- A link preview is lost if the API stops in the seconds before it is ready.
- Somebody whose connection crashes is shown as online for up to 75 seconds, and in lists that are already open until those are read again.
- Passwords are not checked against lists of leaked ones, and there is no second factor.
- An email is lost if the API stops in the seconds before it is delivered. Asking for another code solves it.
