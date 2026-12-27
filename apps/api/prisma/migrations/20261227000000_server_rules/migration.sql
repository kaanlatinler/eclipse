ALTER TYPE "ModerationAction" ADD VALUE 'MEMBER_RENAMED';
ALTER TYPE "ModerationAction" ADD VALUE 'MEMBER_LEFT';
ALTER TYPE "ModerationAction" ADD VALUE 'INVITATION_CREATED';

-- A personal denial outlives the membership, so that leaving and coming back does not lift it.
ALTER TABLE "channel_permissions" DROP CONSTRAINT "channel_permissions_serverId_userId_fkey";
ALTER TABLE "channel_permissions" ADD CONSTRAINT "channel_permissions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "channel_permissions_userId_idx" ON "channel_permissions"("userId");
