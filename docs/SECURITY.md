# Security

This describes the design. [STATUS.md](STATUS.md) says which parts are built and tested. Nothing here is a certification.

## Trust boundaries

| Boundary | Rule |
| --- | --- |
| Renderer → main process | The renderer is treated as compromised. IPC is a fixed list of channels. The sender frame and every payload are validated |
| Desktop → API | Every input is validated and every action authorized on the server. Client permission checks only shape the interface |
| Desktop → LiveKit | A token from the API, for one room and one identity |
| Desktop → storage | A signed URL for one object and one operation |
| LiveKit → API | The webhook signature is verified against the raw body |
| API → internet | Only link previews and mail. Previews pass the SSRF rules below |
| Internet → PostgreSQL, Redis | None. Both are on an internal network only |

## Authentication

- **Passwords**: Argon2id, 19 MiB, 2 iterations, parallelism 1 or stronger, tuned on production hardware. Length 10 to 128. No composition rules.
- **Access token**: JWT, 10 minutes, carries user and session ID, held in renderer memory. Each request also checks that the session is live, through a short Redis cache that revocation clears.
- **Refresh token**: 256 random bits, stored as a SHA-256 hash, rotated on every use, 30-day sliding and 90-day absolute lifetime.
- **Reuse detection**: a refresh token used twice revokes its whole session and writes an audit entry. The main process allows one refresh at a time, so a normal client never triggers it.
- **Storage on the device**: the refresh token exists only in the main process, encrypted with Electron `safeStorage`. If Linux has no keyring, it stays in memory and the user signs in again after a restart. It is never written in plain text.
- **Email tokens**: 256 random bits, stored hashed, single use. Verification lasts 24 hours, password reset 30 minutes. A reset revokes every session. Links carry the token in the URL fragment, so it stays out of server logs, and a mail scanner that opens the link does not consume it.
- **Enumeration**: login, registration and reset give the same response, and do the same hashing work, whether or not the address exists. Registering an address that is taken sends its owner an email. Usernames are public by design.
- **Throttling**: Redis counters per IP, per account, and per pair. Delay grows after repeated failures. There is no hard lockout, because that would let anyone lock out anyone.
- **Sensitive changes** (password, email, deactivation, deletion) require the current password.

### No cookies, no CSRF

The API sets no cookies and ignores any it receives. A request is authenticated only by an `Authorization` header that a foreign page cannot set. CORS and the Socket.IO handshake accept only the configured origins. If a browser client is added later, it needs `HttpOnly` cookies and CSRF tokens before it ships.

## Authorization

`PermissionService` is the only place that answers "may this user do this here". Evaluation is a pure function in `packages/shared`:

1. The owner has every permission.
2. Start from the union of the permissions of all the member's roles, including the default Member role.
3. `ADMINISTRATOR` gives every permission and stops here.
4. Apply the category's overrides, then the channel's. Within each: the default role, then the member's other roles together, then the member. In one step, allow beats deny. A later step beats an earlier one.
5. Without `VIEW_CHANNEL` nothing remains. Without `SEND_MESSAGES` there are no attachments or mass mentions. Without `CONNECT` there is no speaking, video or sharing.

Escalation rules, checked inside the transaction that makes the change:

- An actor changes only roles, and members whose highest role is, strictly below the actor's own highest role.
- An actor grants only permissions the actor has. Only the owner grants `ADMINISTRATOR`.
- The owner cannot be kicked, banned, demoted or leave. Ownership moves only by transfer, with the current password.

An ID the caller may not see returns 404, the same as one that does not exist.

`SocialPolicy` decides contact between two people and is used by every path: friend requests, direct messages, group invitations, server invitations, call invitations and mentions. A block cuts all of them, in both directions.

Platform administrators are a separate flag, set only from the server's command line. Their endpoints require it on every call and every action is logged.

## Files

- Allowed types are a list of extension, MIME type and magic bytes that must agree. SVG, HTML and executables are refused.
- Object keys are random. The original name is only metadata, returned through `Content-Disposition: attachment`.
- The bucket is private. Images are shown from signed URLs with `nosniff`.

## Link previews (SSRF)

Only `http` and `https` on ports 80 and 443. The host is resolved first, every address must be public, and the connection is pinned to the checked address. The check repeats for each redirect, at most three. Limits: 5 seconds, 512 KB, HTML only. The client receives plain text fields.

## Electron

- `contextIsolation` on, `nodeIntegration` off, `sandbox` on, `webSecurity` on. Fuses disable `RunAsNode`, `NODE_OPTIONS` and the inspector, and enforce ASAR integrity.
- The Content Security Policy allows scripts only from the app, and connections only to the configured API, LiveKit and storage hosts.
- Navigation and new windows are denied. External `https` and `mailto` links open in the system browser after a check.
- Permission requests are denied except camera, microphone, notifications, fullscreen and clipboard writes from the app's own origin.
- Screen sharing: the main process lists sources and remembers what it offered. It accepts only an ID from that list, once.
- Message content is rendered as React nodes from a parser. `dangerouslySetInnerHTML` is banned by lint.
- Deep links are parsed against a fixed set of routes, and never act without a click.
- Updates: signed packages over HTTPS.

## Threats and tests

| Threat | Control | Test |
| --- | --- | --- |
| IDOR, broken access control | `PermissionService`, membership-scoped queries | Every ID-taking endpoint is called by an outsider and must return 404 |
| Privilege escalation | Hierarchy and grant rules in the transaction | Role matrix, concurrent role change |
| Token theft and replay | Rotation, reuse detection, live session check | Reused refresh token kills the session |
| Session fixation | A session ID is created only at login | Client-supplied IDs are ignored |
| Brute force | Throttling per IP and account | Counter and delay tests |
| Socket bypass, private channel leaks | Server-chosen rooms, recomputed on change | An outsider socket receives nothing. A removed member receives nothing afterwards |
| XSS | No raw HTML, strict CSP | Payload corpus in end-to-end tests |
| CSRF | No ambient credentials, strict origins | Foreign origin and cookie-only requests fail |
| SQL injection | Prisma parameters, tagged raw SQL only | Payload corpus on search |
| Malicious upload | Agreement of extension, type and content | Mismatch and oversize corpus |
| SSRF | Address pinning | Private, loopback, metadata and redirect cases |
| Media without permission | Limited short tokens, room service enforcement | Listener cannot publish. A kicked user cannot rejoin |

## Secrets

All secrets come from the environment and are validated at start. The API refuses to start in production with a missing, short or development value. Secrets, tokens, passwords and message content are never logged.
