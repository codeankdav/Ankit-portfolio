-- AlterTable
ALTER TABLE "Admin" ADD COLUMN     "totpPendingEnc" TEXT,
ADD COLUMN     "totpPendingExpiresAt" TIMESTAMP(3),
ADD COLUMN     "totpPendingMode" TEXT;

-- CreateTable
CREATE TABLE "SensitiveActionGrant" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "grantHash" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resourceKey" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SensitiveActionGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SensitiveActionGrant_adminId_sessionId_action_consumedAt_ex_idx" ON "SensitiveActionGrant"("adminId", "sessionId", "action", "consumedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "SensitiveActionGrant_expiresAt_idx" ON "SensitiveActionGrant"("expiresAt");

-- AddForeignKey
ALTER TABLE "SensitiveActionGrant" ADD CONSTRAINT "SensitiveActionGrant_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SensitiveActionGrant" ADD CONSTRAINT "SensitiveActionGrant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AdminSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
