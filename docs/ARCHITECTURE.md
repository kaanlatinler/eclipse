# Architecture

## System

```
 Eclipse desktop (Electron)
 ┌───────────────────────────────┐
 │ renderer (React, sandboxed)   │──── REST + Socket.IO ───┐
 │   access token in memory      │                         │
 │   LiveKit client SDK          │──── WebRTC ──────┐      │
 ├───────────────────────────────┤                  │      │
 │ main process                  │──── /auth ───────┼──────┤
 │   refresh token (OS keychain) │                  │      ▼
 └───────────────────────────────┘                  │   Nginx (TLS)
          │ signed PUT/GET                          │      │
          ▼                                         ▼      ▼
   S3-compatible storage ◄──── verify ────  LiveKit SFU   API (NestJS)  ×N
                                            + TURN  │      │       │
                                               ▲    └─webhooks─►   │
                                               └── room control ───┤
                                                                   ▼
                                                        PostgreSQL   Redis
```

- **API** is a modular monolith. It is stateless, so it scales by adding instances. PostgreSQL is the source of truth.
- **Redis** holds what can be lost: presence, voice occupancy, rate-limit counters and the Socket.IO adapter.
- **LiveKit** carries all audio and video. The API issues tokens and controls rooms, and never touches media.
- **Object storage** holds files. Clients transfer bytes directly with short-lived signed URLs.

## Repository

```
apps/api            NestJS backend and Prisma schema
apps/desktop        Electron main, preload and React renderer
packages/shared     Zod contracts, event names, permission evaluation (used by both apps)
packages/config     Shared TypeScript, ESLint and Prettier configuration
infra/              docker, nginx, livekit
docs/
```

`packages/shared` is the only code both apps import. It has no I/O and depends only on Zod.

## Backend modules

Each module owns its tables. Another module reads or writes them only through the owner's exported service. There are two exceptions, because every module depends on them and they must see one consistent state: `PermissionService` reads `servers`, `members` and `channels` itself, and `SocialPolicy` reads whether two people share a server or a conversation.

| Module | Owns |
| --- | --- |
| `auth` | Credentials, sessions, refresh tokens, devices, emailed codes. Also owns the credential and status columns of `users` |
| `users` | Users and profiles |
| `social` | Settings, friend requests, friendships, blocks, and the one `SocialPolicy` that decides who may contact whom and who sees what of a person |
| `presence` | Who is connected, idle or away. Only in Redis |
| `servers` | Servers, members, bans, invitations |
| `permissions` | Roles, role permissions, channel overrides, and `PermissionService` |
| `channels` | Channels, categories, ordering |
| `messaging` | Messages, reactions, pins, mentions, read state, link previews, for channels and conversations |
| `places` | No tables. Finds a channel or conversation for somebody, with what they may do there |
| `conversations` | Direct and group conversations and their members |
| `files` | Upload lifecycle, signed URLs, quotas |
| `media` | LiveKit tokens, voice state, calls, webhooks |
| `notifications` | Notifications and delivery preferences |
| `moderation` | Reports, moderation log, platform administration |
| `audit` | Security audit log |
| `removal` | No tables. Has the owners of deleted servers and channels erase what was in them, little by little |
| `realtime` | Socket.IO gateway, room membership, event publishing |
| `mail`, `health` | Email transport, liveness and readiness |

Domain modules never use Socket.IO directly. They call `RealtimePublisher` after their transaction commits, so a rolled-back write is never broadcast.

## Decisions

| # | Decision | Reason |
| --- | --- | --- |
| 1 | Node 24 LTS everywhere | NestJS 12 is ESM-only, and Jest can load it only on Node 24.9 or later |
| 2 | TypeScript 6.0, not 7 | `typescript-eslint` and `ts-jest` do not support 7 yet |
| 3 | Prisma 7.10, not 8 | Prisma 8 has just been released, changes the migration format, and has known gaps. Version 7 still gets fixes |
| 4 | PostgreSQL 18 | Built-in `uuidv7()` gives time-ordered IDs from one clock, whichever API instance handles the write |
| 5 | Zod contracts in `packages/shared`, validated by Nest's standard-schema pipe | One definition for validation and client types, and no `class-validator` |
| 6 | No cookies. The refresh token stays in the Electron main process | The client is a desktop app on a custom origin. Without ambient credentials, CSRF has nothing to ride on. See SECURITY.md |
| 7 | LiveKit's embedded TURN server | Its credentials are issued per participant by LiveKit. A separate coturn stays possible through `rtc.turn_servers` |
| 8 | SeaweedFS for local S3 | MinIO no longer publishes community images. Production can use any S3-compatible provider |
| 9 | `Message` is the single message table, `DirectMessage` its subtype | Replies, reactions, attachments and pins have one implementation for channels and conversations |
| 10 | Owner is `Server.ownerId`, not a role row | There is exactly one owner, transfer is one atomic update, and a role edit can never touch it |
| 11 | Two permissions beyond the brief: `VIEW_CHANNEL` and `ADMINISTRATOR` | Private channels need the first. The second makes the Administrator role immune to channel overrides, so admins cannot be locked out |
| 12 | Group calls run in group conversations. Voice channels are always-open rooms | A call has ringing, invitations and an end. A voice channel has only occupants |
| 13 | pnpm workspaces, no build orchestrator | Four packages do not justify one |

## Real time

One Socket.IO connection per client, authenticated in the handshake with the access token.

Rooms: `user:<id>`, `server:<id>`, `channel:<id>`. A conversation has no room: it has at most ten people, so its events go to the people who are in it at that moment, and nobody can be left in a room by mistake.

- Only the server puts a socket in a room, after `PermissionService` or conversation membership allows it. Clients never name a room to join.
- `server:<id>` carries only what every member may see. Anything about a channel goes to `channel:<id>`.
- When a server changes in any way, every instance works out the rooms of its connected members again before it announces the change. `PermissionService.change` triggers this after each commit, so no caller can forget it. If the new rooms cannot be worked out, those people are disconnected and start over. The same happens on the other instances if Redis was gone while a change was announced, and every connection is checked from scratch each time it is extended, about every ten minutes.
- Presence is a set of connections in Redis, each with an expiry that a beat every 30 seconds extends, so a crash leaves no ghosts. It is combined with what the person chose, and only the combination goes out, to friends and people in shared conversations who may see it.
- When a session ends, every instance checks the connections of that person and hangs up on those whose session is over. A connection also ends with its access token unless the client sends a newer one.
- Messages are created over REST and announced over the socket. After a reconnect the client fetches the newest page and joins it with what it has, so a missed event is recovered and not lost.
- Messages of one place are stored one after another. IDs grow with time, so whoever has read up to an ID has not missed a smaller one.

## Media

1. The client asks the API to join a voice channel or the call of a conversation. If no call goes on there, this starts one.
2. The API checks access, opens the room and returns a ticket: a LiveKit token that lasts one minute, for one room and one identity (`<userId>:<sessionId>`), with publish sources limited to what the person may use: microphone, camera, screen. LiveKit renews it for as long as somebody is connected.
3. The client connects to LiveKit. Somebody can be in one place at a time, on one device. Joining somewhere else ends the first.
4. From then on one function decides, `RoomsService.inspect`. It asks LiveKit who is in the room, removes whoever may not be there or no longer fits in, takes away what somebody may no longer send, stores who is inside in Redis, and tells the others. It does not trust what happened before, so it can run at any time. It runs when a signed LiveKit webhook arrives, when access to a server or conversation changes, when a session ends, shortly after each ticket, and every 30 seconds in any case. A lost webhook or event therefore costs time, not safety. With several API instances, one of them takes each room.
5. Whoever is removed cannot return with the old token, because LiveKit's `token_revocation` is on. LiveKit renews tokens for ten minutes at a time, so the API remembers for twelve who could still have one for a room, whether they are connected or not. If one of them loses access, their token is voided, too.
6. If Redis loses its data, one instance finds the open rooms and calls again within about 30 seconds, by asking LiveKit and the database.

Whether somebody is muted or does not listen is their own word, and only shown to others. Camera and screen are read from LiveKit.

A call rings for 45 seconds. Between two people it ends when one of them goes. In a group it goes on while anybody is there. Whoever does not answer finds a missed call in their notifications. Sound and video never pass through the API or Socket.IO.

In the app, `voice/session.ts` holds the connection and `voice/voice.ts` the state around it. LiveKit's client repairs short interruptions itself. If the connection is gone for good, the app asks for a new ticket, several times over about a minute.

LiveKit nodes share Redis and scale horizontally. One room lives on one node. [MEDIA-DEPLOYMENT.md](MEDIA-DEPLOYMENT.md) says how to run it.

## Files

1. The client declares name, type, size and purpose. The API checks permission, quota, extension and size, creates a `PENDING` file and returns a signed `PUT` bound to that size, type and generated key.
2. The client uploads, then calls complete.
3. The API copies the object to a new key that nobody can write to, and reads the size and leading bytes of the copy. A mismatch between content, declared type and extension deletes it.
4. Only a `READY` file owned by the sender can be attached, or become the picture of the person or of a server they manage. A replaced picture is deleted. Downloads need access to the message, and return a signed URL that lasts minutes.

## Desktop

- **main**: windows, tray, deep links, updates, notifications, the refresh token, screen-source selection.
- **preload**: a small typed bridge, one function per operation. The main process checks the sender and the arguments of every call.
- Settings of the computer, with the place of the window, are in `preferences.json` in the app's data folder. Everything about the person is on the server.
- `electron-updater` loads a new version in the background. It is installed when the person quits, or at once if they ask.
- **renderer**: served from `app://eclipse`. TanStack Query holds server state, Zustand holds UI and media state, and one socket module writes events into the query cache. An event can overtake an answer that is still on its way, so whatever events change is read and changed through `lib/live-data.ts`. `lib/shortcuts.ts` lists every key, and the list in the app is made from it. An error while drawing a page is caught there, and the rest goes on. At most 300 messages of a place are loaded. Scrolling further lets go of those at the other end and loads them again on the way back.

## Deployment

One host runs Nginx, API, PostgreSQL, Redis and LiveKit with Docker Compose. Only Nginx (443, and 80 for certificates) and the LiveKit media and TURN ports are public. [DEPLOYMENT.md](DEPLOYMENT.md) says how. PostgreSQL is in a network without a way out. The API reaches LiveKit through Nginx, because LiveKit listens inside only for the host itself. The image of the API brings the migrations, so both are always of one version. Database backups are whole dumps, so up to a day can be lost. Point-in-time recovery comes with a managed PostgreSQL. To grow: add API instances, move PostgreSQL and Redis to managed services, then add LiveKit nodes.

An instance that stops first finishes looking at the voice rooms it has begun with and tells what it found. What is in its list for later, another instance or its next start takes up.

Measured in phase 9 on four cores shared by the API, PostgreSQL, Redis and the test itself, with 20,000 people, 300 servers and 2.3 million messages: half of the requests for the newest messages were answered within 12 ms and 95 % within 16, sending took 19 and 24 ms, and the unread marks of somebody in 100 servers with 2,000 channels 80 and 89 ms. 50 people at once got about 150 pages of messages a second from one instance. A connection takes about 2 MB of memory for somebody in 100 servers.
