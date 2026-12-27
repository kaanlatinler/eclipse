-- A large, made-up community, for measuring. See docs/DEVELOPMENT.md. Never run it on real data.
-- run.js fills in :passwordHash, the same for everybody.
SET synchronous_commit = off;
BEGIN;
SELECT setseed(0.42);

-- 20,000 people. person_1 owns server 1.
CREATE TEMP TABLE people AS
  SELECT n, uuidv7(-interval '400 days' + n * interval '1 second') AS id FROM generate_series(1, 20000) AS n;
CREATE UNIQUE INDEX ON people (n);
INSERT INTO "users" ("id", "username", "email", "emailVerifiedAt", "passwordHash", "updatedAt")
  SELECT id, 'person_' || n, 'person_' || n || '@perf.example', now(), :passwordHash, now() FROM people;
INSERT INTO "user_profiles" ("userId", "displayName", "updatedAt")
  SELECT id, 'Person ' || n, now() FROM people;
INSERT INTO "user_settings" ("userId", "updatedAt") SELECT id, now() FROM people;

-- Server 1 has 10,000 members and 100 channels. 299 others have 100 members and 20 channels.
CREATE TEMP TABLE places AS
  SELECT n, uuidv7(-interval '399 days') AS id FROM generate_series(1, 300) AS n;
INSERT INTO "servers" ("id", "name", "ownerId", "updatedAt")
  SELECT places.id, 'Server ' || places.n, people.id, now()
  FROM places JOIN people ON people.n = CASE places.n WHEN 1 THEN 1 ELSE places.n * 60 END;
INSERT INTO "server_members" ("serverId", "userId", "joinedAt")
  SELECT places.id, people.id, now() - interval '398 days' FROM places JOIN people
    ON people.n <= 10000 AND places.n = 1;
-- The first 60 people are in the first 100 servers, the others spread out.
INSERT INTO "server_members" ("serverId", "userId", "joinedAt")
  SELECT places.id, people.id, now() - interval '398 days' FROM places JOIN people
    ON (people.n <= 60 AND places.n <= 100)
      OR people.n BETWEEN places.n * 60 AND places.n * 60 + 60
  WHERE places.n > 1;

CREATE TEMP TABLE positions AS
  SELECT places.n AS place, places.id AS "serverId", role.position, uuidv7() AS id
  FROM places CROSS JOIN generate_series(0, 9) AS role(position);
INSERT INTO "roles" ("id", "serverId", "kind", "name", "position", "updatedAt")
  SELECT id, "serverId", (CASE position WHEN 0 THEN 'MEMBER' ELSE 'CUSTOM' END)::"RoleKind",
    'Role ' || position, position, now() FROM positions;
INSERT INTO "role_permissions" ("roleId", "permission")
  SELECT id, permission::"Permission" FROM positions CROSS JOIN unnest(
    ARRAY['VIEW_CHANNEL', 'SEND_MESSAGES', 'ATTACH_FILES', 'CONNECT', 'SPEAK']
  ) AS permission;
INSERT INTO "member_roles" ("serverId", "userId", "roleId")
  SELECT member."serverId", member."userId", positions.id
  FROM "server_members" AS member JOIN positions USING ("serverId")
  WHERE position > 0 AND random() < 0.15;

CREATE TEMP TABLE rooms AS
  SELECT row_number() OVER (ORDER BY places.n, c) AS n, places.n AS place, places.id AS "serverId", c,
    uuidv7(-interval '398 days') AS id
  FROM places CROSS JOIN LATERAL generate_series(1, CASE places.n WHEN 1 THEN 100 ELSE 20 END) AS c;
INSERT INTO "channels" ("id", "serverId", "type", "name", "position", "updatedAt")
  SELECT id, "serverId", 'TEXT', 'channel-' || c, c, now() FROM rooms;
-- Every tenth channel is for one role only.
INSERT INTO "channel_permissions" ("serverId", "channelId", "roleId", "permission", "effect")
  SELECT rooms."serverId", rooms.id, positions.id, 'VIEW_CHANNEL',
    (CASE position WHEN 0 THEN 'DENY' ELSE 'ALLOW' END)::"PermissionEffect"
  FROM rooms JOIN positions USING ("serverId") WHERE c % 10 = 0 AND position IN (0, 1);

-- 2,000,000 messages in channels over a year. A quarter of them in one channel.
CREATE TEMP TABLE lines AS
  SELECT n, uuidv7(-interval '365 days' * (1 - n / 2000001.0)) AS id,
    now() - interval '365 days' * (1 - n / 2000001.0) AS "at",
    CASE WHEN random() < 0.25 THEN 1 ELSE 1 + floor(random() * 6080)::int END AS room,
    1 + floor(random() * 60)::int AS author
  FROM generate_series(1, 2000000) AS n;
INSERT INTO "messages" ("id", "scope", "channelId", "authorId", "clientNonce", "content", "mentionsEveryone", "createdAt")
  SELECT lines.id, 'CHANNEL', rooms.id, people.id, gen_random_uuid(),
    'word' || (lines.n % 5000) || ' the quick brown fox jumps over number' || lines.n
      || CASE WHEN lines.n % 4 = 0 THEN ' common' ELSE '' END,
    lines.n % 1000 = 0, lines.at
  FROM lines JOIN rooms ON rooms.n = lines.room JOIN people ON people.n = lines.author
  ORDER BY lines.n;
INSERT INTO "message_reactions" ("messageId", "userId", "emoji")
  SELECT lines.id, people.id, emoji FROM lines JOIN people ON people.n <= 5
  CROSS JOIN unnest(ARRAY['👍', '🎉']) AS emoji WHERE lines.n % 25 = 0;
INSERT INTO "message_mentions" ("messageId", "userId")
  SELECT lines.id, people.id FROM lines JOIN people ON people.n = 1 + lines.n % 60 WHERE lines.n % 10 = 0;
INSERT INTO "channel_read_states" ("userId", "channelId", "lastReadMessageId", "updatedAt")
  SELECT people.id, rooms.id, uuidv7(-interval '1 day' * (1 + floor(random() * 30))), now()
  FROM rooms JOIN people ON people.n <= 60 AND rooms.place <= 100 WHERE random() < 0.8;

-- Everybody up to 60 has 200 conversations, together with 300,000 messages.
CREATE TEMP TABLE talks AS
  SELECT row_number() OVER () AS n, a.id AS "a", b.id AS "b", uuidv7(-interval '300 days') AS id
  FROM people AS a JOIN people AS b ON a.n <= 60 AND b.n BETWEEN a.n * 200 AND a.n * 200 + 199;
INSERT INTO "direct_conversations" ("id", "type", "directKey", "lastMessageAt")
  SELECT id, 'DIRECT', least("a", "b") || ':' || greatest("a", "b"), now() - n * interval '1 minute' FROM talks;
INSERT INTO "direct_conversation_members" ("conversationId", "userId", "joinedAt", "wroteAt")
  SELECT id, person, now() - interval '300 days', now() FROM talks CROSS JOIN unnest(ARRAY["a", "b"]) AS person;
INSERT INTO "friendships" ("userAId", "userBId") SELECT least("a", "b"), greatest("a", "b") FROM talks;
CREATE TEMP TABLE whispers AS
  SELECT n, uuidv7(-interval '290 days' * (1 - n / 300001.0)) AS id,
    now() - interval '290 days' * (1 - n / 300001.0) AS "at", 1 + n % 12000 AS talk
  FROM generate_series(1, 300000) AS n;
INSERT INTO "messages" ("id", "scope", "authorId", "clientNonce", "content", "createdAt")
  SELECT whispers.id, 'DIRECT', CASE WHEN whispers.n % 7 < 3 THEN talks."a" ELSE talks."b" END,
    gen_random_uuid(), 'direct number' || whispers.n, whispers.at
  FROM whispers JOIN talks ON talks.n = whispers.talk;
INSERT INTO "direct_messages" ("messageId", "conversationId")
  SELECT whispers.id, talks.id FROM whispers JOIN talks ON talks.n = whispers.talk;

INSERT INTO "notifications" ("id", "userId", "type", "actorId", "serverId", "channelId", "messageId", "createdAt")
  SELECT uuidv7(lines.at - now()), reader.id, 'MENTION', writer.id, rooms."serverId", rooms.id, lines.id, lines.at
  FROM lines JOIN people AS reader ON reader.n = 1 + lines.n % 60
  JOIN people AS writer ON writer.n = lines.author JOIN rooms ON rooms.n = lines.room WHERE lines.n % 10 = 0;
INSERT INTO "audit_logs" ("id", "userId", "event", "createdAt")
  SELECT uuidv7(-interval '1 minute' * line.n), people.id, 'login.succeeded', now() - interval '1 minute' * line.n
  FROM generate_series(1, 200000) AS line(n) JOIN people ON people.n = 1 + line.n % 20000;
INSERT INTO "moderation_logs" ("id", "serverId", "actorId", "action", "targetUserId", "createdAt")
  SELECT uuidv7(-interval '1 minute' * line.n), places.id, a.id, 'MEMBER_KICKED', b.id, now() - interval '1 minute' * line.n
  FROM generate_series(1, 50000) AS line(n) JOIN places ON places.n = 1
  JOIN people AS a ON a.n = 1 JOIN people AS b ON b.n = 1 + line.n % 20000;
COMMIT;
