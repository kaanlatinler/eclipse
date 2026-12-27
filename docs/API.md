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
| `GET /users/me`, `PATCH /users/me/profile`, `PATCH /users/me/settings` | Profile: display name, bio, color, custom status |
| `GET /users/:id`, `GET /users/search?q=` | Limited by privacy settings |
| `GET /friends`, `DELETE /friends/:userId` | |
| `GET /friend-requests`, `POST /friend-requests`, `POST /friend-requests/:id/accept`, `DELETE /friend-requests/:id` | Delete declines or cancels |
| `GET /blocks`, `PUT /blocks/:userId`, `DELETE /blocks/:userId` | |

### servers
| | |
| --- | --- |
| `GET /servers`, `POST /servers`, `GET · PATCH /servers/:id` | One server comes with its roles, the channels you can see, and your permissions |
| `POST /servers/:id/transfer`, `POST /servers/:id/delete` | Need the current password |
| `POST /servers/:id/leave` | |
| `GET /servers/:id/members?q=`, `PATCH · DELETE /servers/:id/members/:userId` | Delete kicks |
| `GET /servers/:id/bans`, `PUT · DELETE /servers/:id/bans/:userId` | |
| `GET · POST /servers/:id/invitations`, `DELETE /servers/:id/invitations/:id` | |
| `GET /invitations/:code`, `POST /invitations/:code/accept`, `POST /invitations/:code/send` | Preview, join, send to a friend |
| `POST /servers/:id/roles`, `PATCH · DELETE /servers/:id/roles/:roleId`, `PUT /servers/:id/roles/order` | |
| `PATCH /servers/:id/members/:userId/roles` | Roles to add and to remove |
| `POST /servers/:id/channels`, `PUT /servers/:id/channels/order` | |
| `PATCH · DELETE /channels/:id`, `GET · PATCH /channels/:id/permissions` | Patch takes only the differences, so two editors do not undo each other |
| `GET /servers/:id/moderation-log`, `GET /servers/:id/reports`, `POST /servers/:id/reports/:id/resolve` | |

### messages
| | |
| --- | --- |
| `GET /channels/:id/messages` | Oldest first. `?before`, `?after` or `?around=<id>`, `&limit`. Returns `{ items, older, newer }`, where a cursor is null at the end of the history |
| `POST /channels/:id/messages` | `clientNonce`, `content`, `replyToId`, `attachmentIds` |
| `GET /channels/:id/pins`, `PUT /channels/:id/read`, `POST /channels/:id/typing` | Reading only moves forward |
| `GET /unread` | Channels with something new, the number of mentions, and where reading stopped |
| `PATCH · DELETE /messages/:id` | Edit your own. Delete your own, or any with `MANAGE_MESSAGES` |
| `PUT · DELETE /messages/:id/reactions/:emoji`, `PUT · DELETE /messages/:id/pin` | |
| `GET /servers/:id/search?q=&channelId=&before=` | Whole words, newest first, only in channels you can see |

Phase 5 adds the same for conversations, together with `GET · POST /conversations`, `PATCH /conversations/:id` and `PUT · DELETE /conversations/:id/members/:userId`.

### files, media, notifications
| | |
| --- | --- |
| `POST /files`, `POST /files/:id/complete`, `GET /files/:id/url`, `DELETE /files/:id` | Signed upload, verification, signed download |
| `POST /channels/:id/voice/token` | Join a voice channel |
| `PATCH · DELETE /channels/:id/voice/participants/:userId` | Server mute, disconnect |
| `POST /conversations/:id/calls`, `POST /calls/:id/token`, `POST /calls/:id/decline`, `POST /calls/:id/leave` | |
| `POST /media/webhook` signed by LiveKit | |
| `GET /notifications`, `PUT /notifications/read`, `GET · PUT /notification-settings` | |
| `POST /reports` | Report a user, message or server |

### admin
Platform administrators only: `GET /admin/reports`, `POST /admin/reports/:id/resolve`, `GET /admin/users`, `POST /admin/users/:id/suspend`, `POST /admin/users/:id/reinstate`, `DELETE /admin/servers/:id`, `GET /admin/audit-log`.

### health
`GET /health/live` and `GET /health/ready`, outside `/v1`. Nginx does not expose them.

## Socket.IO

The handshake carries `auth: { token }`. Before the token expires the client emits `session:refresh` with a new one, or the server disconnects it.

The server sends `ready` when every room is joined. The client then reads again what it shows, because nothing that happened before is repeated. A refused handshake fails with `UNAUTHENTICATED`, or with `BUSY` when somebody has more than 20 connections or opens them too fast. A transport carries one socket and closes with it.

The client has one event, `session:refresh` with `{ token }`, answered with `{ ok }`. Everything else a person does goes through REST, where one guard, one validation and one rate limiter cover it.

| Room | Events |
| --- | --- |
| `server` | `server:changed` with the server's ID, at most once a second. Something in it changed, or what you can see of it. The client reads the server again. The event says nothing else, so it cannot tell anybody about a hidden channel |
| `channel` | `message:created`, `message:updated` (also for pins and link previews), `message:deleted`, `reaction:added`, `reaction:removed`, `typing:started` |
| `user` | `read:updated` |

Message events leave out reactions, because `mine` differs from person to person. Later phases add events for friends, conversations, presence, notifications and calls. The exact shapes are in `packages/shared/src/events.ts`.
