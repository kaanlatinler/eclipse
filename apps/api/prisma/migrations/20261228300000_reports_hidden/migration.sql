-- Whoever owned the server when it was reported never reads that report, although they may hand
-- the server over or delete it. And they do not read in the audit log what became of it.
ALTER TABLE "reports" ADD COLUMN "targetOwnerId" UUID;
UPDATE "reports" AS r SET "targetOwnerId" = s."ownerId"
FROM "servers" AS s WHERE s."id" = r."targetServerId";
ALTER TABLE "audit_logs" ADD COLUMN "hiddenFrom" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
