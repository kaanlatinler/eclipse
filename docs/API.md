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
`<place>` is `channels/:id` or `conversations/:id`. Both use the same handlers and shapes.

| | |
| --- | --- |
| `GET · POST /<place>/messages` | |
| `GET /<place>/pins`, `PUT /<place>/read` | |
| `PATCH · DELETE /messages/:id` | |
| `PUT · DELETE /messages/:id/reactions/:emoji`, `PUT · DELETE /messages/:id/pin` | |
| `GET · POST /conversations`, `PATCH /conversations/:id` | |
| `PUT · DELETE /conversations/:id/members/:userId` | Deleting yourself leaves |

### files, media, search, notifications
| | |
| --- | --- |
| `POST /files`, `POST /files/:id/complete`, `GET /files/:id/url`, `DELETE /files/:id` | Signed upload, verification, signed download |
| `POST /channels/:id/voice/token` | Join a voice channel |
| `PATCH · DELETE /channels/:id/voice/participants/:userId` | Server mute, disconnect |
| `POST /conversations/:id/calls`, `POST /calls/:id/token`, `POST /calls/:id/decline`, `POST /calls/:id/leave` | |
| `POST /media/webhook` signed by LiveKit | |
| `GET /search?q=&type=messages\|servers\|channels\|conversations` | |
| `GET /notifications`, `PUT /notifications/read`, `GET · PUT /notification-settings` | |
| `POST /reports` | Report a user, message or server |

### admin
Platform administrators only: `GET /admin/reports`, `POST /admin/reports/:id/resolve`, `GET /admin/users`, `POST /admin/users/:id/suspend`, `POST /admin/users/:id/reinstate`, `DELETE /admin/servers/:id`, `GET /admin/audit-log`.

### health
`GET /health/live` and `GET /health/ready`, outside `/v1`. Nginx does not expose them.

## Socket.IO

The handshake carries `auth: { token }`. Before the token expires the client emits `session:refresh` with a new one, or the server disconnects it.

**Client to server** (validated, rate limited, acknowledged):

| Event | Payload |
| --- | --- |
| `session:refresh` | `token` |
| `typing:start` | `channelId` or `conversationId` |
| `presence:set` | `ONLINE`, `IDLE`, `DND` or `INVISIBLE` |
| `presence:activity` | `idle: boolean` |

**Server to client**:

| Room | Events |
| --- | --- |
| `user` | `notification:created`, `notification:read`, `friend:request`, `friend:added`, `friend:removed`, `block:changed`, `conversation:added`, `conversation:removed`, `server:added`, `server:removed`, `access:changed`, `read:updated`, `call:ringing`, `call:stopped`, `settings:updated`, `presence:changed` |
| `session` | `session:revoked` |
| `server` | `server:updated`, `member:joined`, `member:left`, `member:updated`, `role:created`, `role:updated`, `role:deleted` |
| `channel` | `channel:created`, `channel:updated`, `channel:deleted`, `voice:state` |
| `channel`, `conversation` | `message:created`, `message:updated`, `message:deleted`, `reaction:added`, `reaction:removed`, `pin:changed`, `typing:started` |
| `conversation` | `conversation:updated`, `call:updated` |

`access:changed` tells a client that its view of a server changed, and it refetches. It carries no channel names.
