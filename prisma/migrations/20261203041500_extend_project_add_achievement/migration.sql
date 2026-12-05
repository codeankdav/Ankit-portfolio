-- CreateEnum
CREATE TYPE "AchievementCategory" AS ENUM ('HACKATHON', 'INTERNSHIP', 'COURSE', 'CERTIFICATION');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "displayOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "screenshots" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Achievement" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "AchievementCategory" NOT NULL DEFAULT 'CERTIFICATION',
    "issuingOrganization" TEXT,
    "issueDate" TIMESTAMP(3),
    "credentialId" TEXT,
    "verificationUrl" TEXT,
    "certificateUrl" TEXT,
    "certificateMime" TEXT,
    "description" TEXT,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Achievement_published_category_displayOrder_issueDate_idx" ON "Achievement"("published", "category", "displayOrder", "issueDate");

-- CreateIndex
CREATE INDEX "Achievement_published_featured_displayOrder_createdAt_idx" ON "Achievement"("published", "featured", "displayOrder", "createdAt");

-- CreateIndex
CREATE INDEX "Project_published_displayOrder_featured_createdAt_idx" ON "Project"("published", "displayOrder", "featured", "createdAt");
