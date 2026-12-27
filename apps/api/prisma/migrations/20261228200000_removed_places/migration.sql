-- Deleting a place with a million messages takes minutes. It disappears at once, and what was in
-- it is erased afterwards.
ALTER TABLE "servers" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
ALTER TABLE "channels" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
CREATE INDEX "servers_removed_idx" ON "servers" ("id") WHERE "deletedAt" IS NOT NULL;
CREATE INDEX "channels_removed_idx" ON "channels" ("id") WHERE "deletedAt" IS NOT NULL;
