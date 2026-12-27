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

- **Passwords**: Argon2id, 46 MiB, 1 iteration, parallelism 1. Length 10 to 128. No composition rules. Tune on production hardware.
- **Access token**: JWT, 10 minutes, carries user and session ID, held in renderer memory. Every request also reads the session from PostgreSQL, so revoking one takes effect on the next request.
- **Refresh token**: 256 random bits, stored as a SHA-256 hash, rotated on every use, 30-day sliding and 90-day absolute lifetime.
- **Reuse detection**: a refresh token used again revokes its whole session and writes an audit entry. There is one exception: for 30 seconds the previous token still works, because an answer can be lost on the way. The main process allows one refresh at a time.
- **Storage on the device**: the refresh token exists only in the main process, encrypted with Electron `safeStorage` and bound to the API's address. If Linux has no keyring, it stays in memory, the app says so, and the user signs in again after a restart. It is never written in plain text.
- **Emailed codes**: ten random characters (50 bits), typed into the app. Stored as an HMAC under a key derived from `AUTH_SECRET`, single use, and only the newest works. Verification lasts 24 hours, an email change one hour, a password reset 30 minutes. There are no links, so nothing leaks through logs or mail scanners. Verifying an address also needs the password of the registration, so nobody can slip their own registration under the owner's code. A reset revokes every session, and any change of credentials voids all codes.
- **Enumeration**: registration, resend and reset give the same response whether or not the address exists, and do the work that differs in the background. Login does the same hashing work for unknown addresses, and treats an unverified account as a wrong password. Registering an address that is taken sends its owner an email. Usernames are public by design. Unverified accounts are deleted after 7 days.
- **Throttling**: Redis counters per network, per account and per pair, counted before the attempt so that parallel guesses do not slip through. Waits double after repeated attempts. Limits that a stranger can use up for somebody else stay short, 30 seconds for signing in and 10 minutes for mail, so nobody is locked out for long. Someone with many networks can still keep such a wait going. IPv6 clients are counted per /64. One signed-in person makes at most 200 requests at once and then 20 a second, whatever they ask for, and two searches at a time, so nobody can keep all database connections busy alone.
- **Sensitive changes** (password, email, deactivation, deletion) require the current password.
- **Audit**: sign-ins, failures, password and email changes, revocations and token reuse are recorded for 180 days, without secrets. Two lost refresh answers in a row look like token reuse and end the session.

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

- Channel overrides follow the same rules: only for roles and members below the actor, and only for permissions the actor has in that channel. Taking a permission away needs it too. For a category this counts in every channel inside it.
- A role carries its overrides. Whoever gives, takes or deletes a role needs those permissions in those channels as well.
- A channel that leaves its category, or whose category is deleted, keeps the category's overrides as its own. A private channel never opens because of a move. Moving one into a category needs `MANAGE_CHANNELS` there, and the right to give what the category allows.
- What a channel denies one person stays when that person leaves, so coming back does not lift it. Roles end with the membership. To keep somebody out for good, ban them.
- Deleting or transferring a server needs the current password.
- An invitation that is unknown, expired, revoked, used up, or closed to a banned person gives one and the same answer.
- Only people who are or were in a server can be banned from it. Anyone else gets a 404, whether or not the account exists.
- IDs are lowercased when they arrive, so that one person cannot be addressed as two.

An ID the caller may not see returns 404, the same as one that does not exist.

`SocialPolicy` decides contact between two people and what one sees of the other. Every path uses it: friend requests, conversations, groups, server invitations and mentions, and calls. A block cuts all of them, in both directions.

- Somebody can write in a conversation of two if the other person takes messages from them now, or has written there. So whoever was written to can answer, and a conversation opened in advance gives no right for later.
- In a conversation of two, a block ends writing, editing, reacting, pinning and typing. Both can still read what they have, and delete their own messages.
- In a server or group that both are in, the one who blocked hears nothing of the other: no notification, no unread count, and the app folds the messages away. Nobody can put the two into a new group together.
- Only the owner of a group adds people, so nobody can bring back whom the owner removed.
- A refusal says the same for a block, a privacy setting and an account that does not exist, so nobody learns which it was. The person who was blocked gets no event unless they lose a friendship or a request by it, and mentions and search look as before. What remains: somebody who can no longer write can guess why, and a third person who may write to both notices that the two cannot be put into one group.
- Each person decides who can ask for friendship, start a conversation, see their presence and see their profile: everyone, people from shared servers, friends or nobody. Whoever is invisible looks offline everywhere. The list of members of a server follows the same settings.
- Notifications hold no text. The beginning of a message is read when somebody asks for the list, and only if they can still see it. Conversations create no notifications at all, only unread counts.
- Whoever is added to a group sees its history. The app says so before.

### Reports and moderation

- Whoever reports a message in a server chooses who sees it: the server's moderators, or the people who run Eclipse. Neither is shown what was sent to the other, so moderators who protect somebody are not told that they were passed by. If an administrator then deletes the message, the server's log says so, and they can guess. Reports about people and servers always go to the people who run Eclipse.
- Moderators see that a message was reported and why, not by whom. They only see reports from channels where they have `MANAGE_MESSAGES`, and nothing about reports on themselves: not in the list, the log or a live event. If only the author of a message moderates its channel, a report to the moderators is refused, and the app says who else to send it to. What the reporter writes in the text field can give them away.
- A report keeps the text as it was, so deleting the message does not destroy it. Of files it keeps only the names: when the author deletes the message, they are gone. Closed reports are deleted after 180 days, and open ones stay until somebody closes them. Reports to the moderators go with their channel, because nobody could see them any more.
- One person has at most one open report about the same thing to the same readers, sends ten in a row, then one every two minutes, and has at most 100 open.
- The moderation log needs `BAN_MEMBERS` or `MANAGE_SERVER`. Entries about a channel that the reader cannot see are left out. Whoever is not an administrator of the server does not see entries about deleted channels either, because nothing tells any more whether they were private.
- Somebody who is kicked or banned, or whose message is deleted by a moderator, is told so, but not by whom.

### Platform administration

- Administrators of the platform are a flag in the database. No endpoint sets it, only `pnpm admin` on the server. Every request to `/admin` reads it again, and answers 404 to everybody else.
- They get no other rights: not into servers, conversations or files. They see a message or file only if somebody reported it to them. Opening such a file, deleting such a message, closing reports, suspending, reinstating and deleting servers go to the audit log. Looking at the lists does not.
- Suspending an account and deleting a server need a reason and the administrator's own password. Administrators cannot suspend each other or themselves: that takes the command line first.
- A suspension ends every session, connection and call. The person gets the reason by mail, and so does the owner of a deleted server.
- They do not see reports about themselves or their own servers, nor how many there are, nor in the audit log what became of them. Whoever owned a server when it was reported stays shut out, also after they gave it away or deleted it. With only one administrator nobody does, so appoint at least two.
- They see names and the IP addresses in the audit log, not email addresses.

## Voice, video and screen sharing

- Only the API knows LiveKit's secret. A ticket is good for one minute, one room and one identity, and says what its owner may send. Nobody may send data messages or change their name or rights in a room.
- LiveKit opens no room for a token. Only the API does.
- Losing `VIEW_CHANNEL` or `CONNECT`, leaving the server or group, a ban, a block in a conversation of two, and the end of the session each take the person out of the room, usually within a second and always within about 30. The old token is void then, also for somebody who was not connected at that moment. Losing `SPEAK`, `USE_VIDEO` or `SHARE_SCREEN` stops what they are sending.
- The sound of a shared screen is not accepted, because it would be a way to talk without `SPEAK`. Whoever gets the right to talk while they listen starts muted.
- Muting closes the microphone in the app at once, also while the connection is being repaired. Afterwards the app sets the microphone again to what the person chose.
- Starting a call is limited to five in a row for one conversation, then one a minute, and ten for everything together. Several missed calls from one person are one notification.
- Who is in a voice channel is told only to people who can see that channel.
- A call to somebody who blocked the caller does not start in a conversation of two. In a group it does, but does not ring for them, and leaves no missed call. The caller cannot tell this from somebody who ignores the call: a group call ends early only if everybody else declined, and whoever did not hear it counts as silent.
- The webhook is accepted only with LiveKit's signature over its body, and is only a reason to look. What it says is not used.
- Media is encrypted between each app and LiveKit, not from end to end: whoever runs the LiveKit server could listen.
- The microphone and camera open only for a call or a test the person started, and close with it.

## Files

- Allowed types are a list of extension, MIME type and magic bytes that must agree. SVG, HTML and executables are refused.
- The upload is copied to a key that no URL was ever signed for, and the copy is what gets checked and served. Using the upload URL again changes nothing.
- A file can be downloaded by whoever can see its message, with a URL that lasts ten minutes. Losing access therefore takes up to ten minutes for a URL somebody already has. Deleting the message deletes the file at once.
- Size per file and storage per person are limited. A deleted file counts until its upload URL has ended, because the space could be filled again until then.
- Object keys are random. The original name is only metadata, returned through `Content-Disposition: attachment`.
- Pictures of people and servers are PNG files of exactly 256 by 256 pixels and at most 300 KB. The app makes them from whatever the person chooses, which also drops hidden data such as the place a photo was taken. The API reads the size from the file itself, so nobody can make others decode a huge picture.
- Such a picture is fetched by its ID, by anybody signed in who has it. IDs come only with the person or server. A URL lasts an hour, and ends at once when the picture is replaced or its server deleted. Attachments are never given out this way.
- The bucket is private. Signed URLs fix the content type, and always say download.

## Link previews (SSRF)

Only `http` and `https` on ports 80 and 443. Every address of the host must be public, and the check is part of the lookup that makes the connection, so a name cannot change in between. The check repeats for each redirect, at most three. Names are resolved without the thread pool that the rest of the process needs. Reading stops where the head of the page ends, so a page cannot keep the parser busy. Limits: 5 seconds, 512 KB, HTML only, one message per person at a time. The address of a page is deleted with the last message that has it, and never stored if the page had nothing to show. The client receives plain text fields.

## Electron

- `contextIsolation` on, `nodeIntegration` off, `sandbox` on, `webSecurity` on. Fuses disable `RunAsNode`, `NODE_OPTIONS` and the inspector, and enforce ASAR integrity.
- The Content Security Policy allows scripts only from the app, and connections only to the configured API, LiveKit and storage hosts.
- Navigation and new windows are denied. External `https`, `http` and `mailto` links open in the system browser after a check.
- Permission requests are denied, except microphone, camera and choosing a speaker for the app's own page. macOS asks the person as well.
- Notifications of the operating system go through one IPC call with a length limit. They show text only if the person allows it, and none in “Do not disturb”.
- Files are saved through one IPC call that accepts only URLs of the configured bucket.
- Screen sharing: the main process lists sources and remembers what it offered. It accepts only an ID from that list, once, and the recording has to begin within ten seconds. Without a choice every request to record the screen is refused, and one choice is good for one recording. What remains: if somebody else's code ran inside the page, it could see the small pictures of the windows, and use the one permission after a choice for another window, because Chromium does not tell the main process which one an old-style request names. The CSP and the sandbox are there to keep such code out.
- Message content is rendered as React nodes from a parser. `dangerouslySetInnerHTML` is banned by lint.
- A link such as `eclipse://invite/<code>` is accepted only in exactly that form. It shows the invitation, and joining takes a click.
- Settings of the computer (tray, start at login, mute key) are changed through one IPC call with a fixed shape, and only an F key or a combination can become a global shortcut.
- If the interface crashes, the main process loads it again. Crash reports stay on the computer and are never sent.
- Updates come only from the https address that was fixed into the build. The updater checks the SHA-512 of the package, and on Windows and macOS also the signature, if the installed copy is signed. **An unsigned build trusts whoever controls that address**, so publish updates only for signed builds.

## Threats and tests

| Threat | Control | Test |
| --- | --- | --- |
| IDOR, broken access control | `PermissionService`, membership-scoped queries | Every ID-taking endpoint is called by an outsider and must return 404 |
| Privilege escalation | Hierarchy and grant rules in the transaction | Role matrix, concurrent role change |
| Token theft and replay | Rotation, reuse detection, live session check | Reused refresh token kills the session |
| Session fixation | A session ID is created only at login | Client-supplied IDs are ignored |
| Brute force | Throttling per IP and account | Counter and delay tests |
| Socket bypass, private channel leaks | Server-chosen rooms, recomputed on change | An outsider socket receives nothing. A removed member receives nothing afterwards |
| Contact in spite of a block | `SocialPolicy` on every path | Each path in both directions: requests, messages, edits, reactions, groups, invitations, mentions |
| XSS | No raw HTML, strict CSP | Payload corpus in end-to-end tests |
| CSRF | No ambient credentials, strict origins | Foreign origin and cookie-only requests fail |
| SQL injection | Prisma parameters, tagged raw SQL only | Payload corpus on search |
| Malicious upload | Agreement of extension, type and content | Mismatch and oversize corpus |
| SSRF | Address pinning | Private, loopback, metadata and redirect cases |
| Moderators cover for each other, or take revenge on whoever reports | A separate way to the people who run Eclipse, no names for moderators | What each side sees and hears of the other's reports |
| Misuse of administration | Checked per request, only reported content, password and reason, audit log | Every endpoint as an ordinary person, content that nobody reported |
| Media without permission | Limited short tokens, room service enforcement | With real participants: a listener cannot publish, somebody who was removed cannot come back, a lost right stops the picture |

## Secrets

All secrets come from the environment and are validated at start. `scripts/production.sh init` makes those of production at random, in a file that only its owner can read. Mail in production is refused unless the connection is encrypted. The API refuses to start in production with a missing, short or development value. Secrets, tokens, passwords and message content are never logged.
