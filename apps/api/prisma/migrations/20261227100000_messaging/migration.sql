-- Counts unread mentions of everyone without reading every unread message.
CREATE INDEX "messages_everyone_idx" ON "messages" ("channelId", "id") WHERE "mentionsEveryone";
