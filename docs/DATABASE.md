# Database

PostgreSQL 18 through Prisma 7. The model is [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma). This page covers what the schema file cannot say.

## Conventions

- Primary keys are UUIDv7 made by the database, so an ID also sorts by creation time. Pages use the last ID as the cursor. There is no `OFFSET`.
- Times are `timestamptz` in UTC.
- Text is stored as typed, except `username` and `email`, which are lowercase.
- Tokens are stored only as SHA-256 hashes.

## Integrity the database enforces

| Rule | How |
| --- | --- |
| Roles, members' roles and channel overrides for roles cannot cross servers | Composite foreign keys that include `serverId` |
| A channel's category is in the same server | Composite foreign key |
| A message is in a channel or a conversation, never both | `CHECK` on `scope` and `channelId`, and a foreign key on `(messageId, scope)` |
| A resent message is not duplicated | Unique `(authorId, clientNonce)` |
| One conversation per pair of people | Unique `directKey` |
| One friendship per pair, none with oneself | `CHECK (userAId < userBId)` |
| No self-block or self-request | `CHECK` |
| An override targets one role or one member | `CHECK` |
| A notification setting targets one place | `CHECK` |
| One Member role per server | Partial unique index |
| One open call per conversation | Partial unique index |
| An invitation is not used more than allowed | `CHECK (useCount <= maxUses)` |

The `CHECK` constraints, partial indexes and the search indexes are hand-written in the migrations.

The application must keep one rule itself: a server's owner is one of its members. Creation, transfer, leaving, kicks and bans all lock the server row first.

## Locks

Operations that depend on roles, membership or ownership start with `SELECT … FOR UPDATE` on the server row. Changes in one server happen one after another, and two concurrent edits cannot combine into an escalation. Messages do not take this lock.

Anything between people locks their user rows in the order of the IDs, so a block and a request at the same moment cannot both win. The order is always server, then user. Deleting an account locks all of the person's servers first.

## Deletion

| Deleted | Result |
| --- | --- |
| Account | The row stays as a tombstone: email, password, profile, devices and sessions are erased and the username is replaced. Messages keep an author shown as "Deleted user". Owned servers must be transferred or deleted first. Groups go on with another owner |
| The last person leaves a group | The conversation and everything in it |
| Server | Everything in it, by cascade. Its files belong to no message then, and the hourly cleanup removes them |
| Channel | Its messages, by cascade |
| Category | Its channels move to the top level |
| Message | The row stays with empty content, so replies and paging hold. Attachments are deleted |
| Membership | Roles and personal allowances. Personal denials stay |
| Role | Assignments and overrides, by cascade |

`moderation_logs` and `audit_logs` are append-only. Audit entries and closed reports are kept for 180 days. An open report to the platform outlives the message or server it is about. One to the moderators goes with its channel.

## Search

`messages`, `servers` and `channels` have a GIN index on `to_tsvector('simple', …)`. The `simple` configuration is used, because content can be in any language. Users are matched by prefix on `username` and `displayName`. Every search names the channels the caller can see, so nothing is filtered after the fact.

`messages` also has a partial index on messages that mention everyone, for counting unread mentions.

## Migrations

- `prisma migrate dev` creates one. Read the SQL before committing it.
- `prisma migrate deploy` applies them in production, as a separate step before the new API version starts.
- Destructive changes take two releases: stop using the column, then drop it.
