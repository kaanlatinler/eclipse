-- CreateEnum
CREATE TYPE "ReportAudience" AS ENUM ('SERVER', 'PLATFORM');

-- DropIndex
DROP INDEX "reports_status_id_idx";

-- AlterTable
ALTER TABLE "reports" ADD COLUMN "audience" "ReportAudience" NOT NULL DEFAULT 'PLATFORM';

-- CreateIndex
CREATE INDEX "reports_audience_status_id_idx" ON "reports"("audience", "status", "id" DESC);
