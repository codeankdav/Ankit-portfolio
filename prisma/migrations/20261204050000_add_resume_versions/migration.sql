-- CreateEnum
CREATE TYPE "ResumeVersionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- AlterTable
ALTER TABLE "Resume" ADD COLUMN "activeVersionId" TEXT;

-- CreateTable
CREATE TABLE "ResumeVersion" (
    "id" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sizeBytes" INTEGER,
    "checksumSha256" TEXT,
    "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
    "status" "ResumeVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "uploadedById" TEXT,
    "publishedById" TEXT,
    "restoredFromId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Resume_activeVersionId_key" ON "Resume"("activeVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "ResumeVersion_versionNumber_key" ON "ResumeVersion"("versionNumber");

-- CreateIndex
CREATE INDEX "ResumeVersion_status_versionNumber_idx" ON "ResumeVersion"("status", "versionNumber");

-- CreateIndex
CREATE INDEX "ResumeVersion_createdAt_idx" ON "ResumeVersion"("createdAt");

-- Enforce strictly at most one active resume version at PostgreSQL level
CREATE UNIQUE INDEX "ResumeVersion_single_active_idx" ON "ResumeVersion"("isActive") WHERE "isActive" = true;

-- Backfill existing active Resume row non-destructively (if present)
INSERT INTO "ResumeVersion" (
    "id",
    "versionNumber",
    "url",
    "filename",
    "mimeType",
    "status",
    "isActive",
    "version",
    "publishedAt",
    "createdAt",
    "updatedAt"
)
SELECT
    'rv_' || r."id",
    1,
    r."url",
    r."filename",
    'application/pdf',
    'ACTIVE'::"ResumeVersionStatus",
    true,
    1,
    r."updatedAt",
    r."createdAt",
    r."updatedAt"
FROM "Resume" r
ORDER BY r."createdAt" DESC
LIMIT 1;

UPDATE "Resume" r
SET "activeVersionId" = 'rv_' || r."id"
WHERE EXISTS (
    SELECT 1 FROM "ResumeVersion" rv WHERE rv."id" = 'rv_' || r."id"
);
