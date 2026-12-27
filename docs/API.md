# API

Base path `/v1`. JSON. Authentication is `Authorization: Bearer <access token>` unless marked public. The Zod schemas in `packages/shared` are the exact contract. This page is the map, and [STATUS.md](STATUS.md) says which parts exist.

## Conventions

- **Errors**: `{ "error": { "code": "INVITATION_INVALID", "message": "…", "fields"?: { … } } }`. Clients act on `code`.
- **404** means missing or not visible to you. **403** means visible, but not allowed.
- **Pages**: `?before=<id>&limit=50` (or `after`) returns `{ items, nextCursor }`. The limit is at most 100.
- **Rate limits**: `429` with `Retry-After`.
- **Message creation** takes a `clientNonce` (UUID). Repeating it returns the original message.

## REST

### auth
| | |
| --- | --- |
| `POST /auth/register` public | Create an account, send verification |
| `POST /auth/login` public | Access and refresh token |
| `POST /auth/refresh` public | Rotate the refresh token |
| `POST /auth/logout` | End this session |
| `POST /auth/email/verify` public, `POST /auth/email/resend` public | Email, password and code. Resend always answers 202 |
| `POST /auth/password/forgot` public, `POST /auth/password/reset` public | Email, code and new password. Forgot always answers 202 |
| `POST /auth/password/change`, `POST /auth/email/change` | Need the current password |
| `POST /auth/email/change/confirm` | Code sent to the new address |
| `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `DELETE /auth/sessions` | List, revoke one, revoke all others |
| `POST /auth/deactivate`, `POST /auth/delete-account` | Need the current password |

### users and social
| | |
| --- | --- |
| `GET /users/me`, `PATCH /users/me/profile` | Display name, bio, color, custom status |
| `PUT /users/me/avatar` | `fileId` of an uploaded picture, or null |
| `GET · PATCH /users/me/settings` | Chosen presence, four privacy settings, desktop notifications, density, and whether the first steps are done |
| `GET /users/:id` | A person as their privacy settings show them to you, and what you can do with them |
| `GET /users/search?q=` | Beginning of a name. Only friends, people you talk to and people from your servers |
| `GET /friends`, `DELETE /friends/:userId` | Friends with their presence, open requests and blocked people in one answer |
| `POST /friend-requests`, `POST /friend-requests/:id/accept`, `DELETE /friend-requests/:id` | By `userId` or `username`. Delete declines or withdraws. Asking somebody who has asked you accepts |
| `PUT · DELETE /blocks/:userId` | |

### conversations
| | |
| --- | --- |
| `GET /conversations`, `GET /conversations/:id` | Newest first. A direct one appears for the other person with the first message |
| `POST /conversations` | `{ type: "DIRECT", userId }` opens the one that exists or a new one. `{ type: "GROUP", userIds, name }` starts a group of at most 10 |
| `PATCH /conversations/:id` | Name of a group |
| `POST /conversations/:id/hide` | Out of the list until the next message |
| `PUT · DELETE /conversations/:id/members/:userId` | The owner of a group adds and removes. Everybody can remove themselves |

### servers
| | |
| --- | --- |
| `GET /servers`, `POST /servers`, `GET · PATCH /servers/:id` | One server comes with its roles, the channels you can see, and your permissions |
| `PUT /servers/:id/icon` | The same as for an avatar, with `MANAGE_SERVER` |
| `GET /channels` | Every channel you can go to, in all your servers, to find one by name |
| `POST /servers/:id/transfer`, `POST /servers/:id/delete` | Need the current password |
| `POST /servers/:id/leave` | |
| `GET /servers/:id/members?q=`, `PATCH · DELETE /servers/:id/members/:userId` | With presence, as far as you may see it. Delete kicks |
| `GET /servers/:id/bans`, `PUT · DELETE /servers/:id/bans/:userId` | |
| `GET · POST /servers/:id/invitations`, `DELETE /servers/:id/invitations/:id` | |
| `GET /invitations/:code`, `POST /invitations/:code/accept`, `POST /invitations/:code/send` | Preview, join, put it in front of somebody who takes messages from you |
| `POST /servers/:id/roles`, `PATCH · DELETE /servers/:id/roles/:roleId`, `PUT /servers/:id/roles/order` | |
| `PATCH /servers/:id/members/:userId/roles` | Roles to add and to remove |
| `POST /servers/:id/channels`, `PUT /servers/:id/channels/order` | |
| `PATCH · DELETE /channels/:id`, `GET · PATCH /channels/:id/permissions` | Patch takes only the differences, so two editors do not undo each other |
| `GET /servers/:id/reports?open=&before=` | Reported messages of the channels where you have `MANAGE_MESSAGES`. Never says who reported them |
| `POST /servers/:id/reports/:id/resolve` | `status` is `RESOLVED` or `DISMISSED`, with a `note`. Closes every open report to the moderators about the same message. `OUT_OF_DATE` if somebody was faster |
| `GET /servers/:id/moderation-log?userId=&before=` | Needs `BAN_MEMBERS` or `MANAGE_SERVER` |

### messages
A place is a channel or a conversation. Their IDs are unique together, so messages have one set of endpoints.

| | |
| --- | --- |
| `GET /places/:id/messages` | Oldest first. `?before`, `?after` or `?around=<id>`, `&limit`. Returns `{ items, older, newer }`, where a cursor is null at the end of the history |
| `POST /places/:id/messages` | `clientNonce`, `content`, `replyToId`, `attachmentIds` |
| `GET /places/:id/pins`, `PUT /places/:id/read`, `POST /places/:id/typing` | Reading only moves forward |
| `GET /unread` | Places with something new, where reading stopped, and how many messages are meant for you: mentions in channels, everything in conversations |
| `PATCH · DELETE /messages/:id` | Edit your own. Delete your own, or any with `MANAGE_MESSAGES` |
| `PUT · DELETE /messages/:id/reactions/:emoji`, `PUT · DELETE /messages/:id/pin` | |
| `GET /servers/:id/search?q=&channelId=&before=` | Whole words, newest first, only in channels you can see |
| `GET /conversations/:id/search?q=&before=` | The same in one conversation |

### files, media, notifications
| | |
| --- | --- |
| `POST /files`, `POST /files/:id/complete`, `GET /files/:id/url`, `DELETE /files/:id` | Signed upload, verification, signed download. `purpose` is `ATTACHMENT`, `AVATAR` or `SERVER_ICON` |
| `POST /files/pictures` | URLs for up to 100 pictures of people and servers at once |
| `GET /servers/:id/voice` | Who is in the voice channels you can see |
| `POST /channels/:id/voice` | Join. Returns the address of LiveKit and a token for it |
| `DELETE /channels/:id/voice/:userId` | Take somebody below you out, with `MANAGE_MEMBERS` |
| `POST /conversations/:id/call` | Join the call there, or start one. Returns the same |
| `GET /calls`, `POST /calls/:id/decline` | Calls going on in your conversations, and whether they ring for you |
| `PUT /voice/state`, `DELETE /voice` | Say that you are muted or not listening. Leave wherever you are |
| `POST /media/webhook` | For LiveKit, which signs it |
| `GET /notifications`, `PUT /notifications/read` | Mentions, answers, friend requests, server invitations, missed calls and what moderators did to you, for 90 days. Checked again at each reading: what you can no longer see is not there |
| `GET · PUT /notification-settings` | `ALL`, `MENTIONS` or `NONE` for a server, a channel or a conversation. `null` returns to the default |
| `POST /reports` | Report a `USER`, `MESSAGE` or `SERVER` that you can see. `to` is `SERVER` for the moderators, only for a message in a channel, or `PLATFORM` |

### admin
For platform administrators. Everybody else gets a 404.

| | |
| --- | --- |
| `GET /admin/reports?open=&type=&userId=&before=`, `POST /admin/reports/:id/resolve` | Reports to the people who run Eclipse, with who sent them |
| `POST /admin/reports/:id/remove-message`, `GET /admin/reports/:id/files/:fileId/url` | Delete a reported message, open a file in it |
| `GET /admin/users?q=&status=&before=`, `GET /admin/users/:id` | `q` is the beginning of a name |
| `POST /admin/users/:id/suspend`, `POST /admin/users/:id/reinstate` | Suspending takes a `reason` and the administrator's `currentPassword` |
| `GET /admin/servers?q=&before=`, `POST /admin/servers/:id/delete` | Deleting takes the same two |
| `GET /admin/audit-log?userId=&admin=&before=` | |

### health
`GET /health/live` and `GET /health/ready`, outside `/v1`. Nginx does not expose them.

## Socket.IO

The handshake carries `auth: { token }`. Before the token expires the client emits `session:refresh` with a new one, or the server disconnects it.

The server sends `ready` when every room is joined. The client then reads again what it shows, because nothing that happened before is repeated. A refused handshake fails with `UNAUTHENTICATED`, or with `BUSY` when somebody has more than 20 connections or opens them too fast. A transport carries one socket and closes with it.

The client has two events: `session:refresh` with `{ token }`, answered with `{ ok }`, and `presence:idle` with `{ idle }` when somebody leaves the computer or returns. Everything else a person does goes through REST, where one guard, one validation and one rate limiter cover it.

| Room | Events |
| --- | --- |
| `server` | `server:changed` with the server's ID, at most once a second. Something in it changed, or what you can see of it. The client reads the server again. The event says nothing else, so it cannot tell anybody about a hidden channel |
| `channel` | `message:created`, `message:updated` (also for pins and link previews), `message:deleted`, `reaction:added`, `reaction:removed`, `typing:started`, `voice:changed` with everybody who is in the voice channel now |
| `user` | `read:updated`, `settings:changed`, `friends:changed`, `conversation:changed`, `presence:changed`, `notification:created`, `notifications:changed`, `call:changed`, `reports:changed` for whoever may read them, and the message events of conversations |

Message events leave out reactions, because `mine` differs from person to person. Events that end in `changed` only say what to read again. The exact shapes are in `packages/shared/src/events.ts`.
