import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { validateAdminPasswordPolicy } from "../src/lib/totp";

const db = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email) {
    throw new Error("Set ADMIN_EMAIL before running create-admin.");
  }

  const policy = validateAdminPasswordPolicy(password);
  if (!policy.ok) {
    throw new Error(`Invalid ADMIN_PASSWORD: ${policy.error}`);
  }

  const passwordHash = await bcrypt.hash(policy.value, 12);
  const now = new Date();

  await db.$transaction(async (tx) => {
    const existing = await tx.admin.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });

    if (!existing) {
      await tx.admin.create({
        data: {
          email,
          passwordHash,
        },
      });
      console.log("Admin account created successfully.");
      return;
    }

    // Preserve active 2FA configuration while invalidating existing sessions
    await tx.admin.update({
      where: { id: existing.id },
      data: {
        passwordHash,
        sessionVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });

    await tx.adminSession.updateMany({
      where: {
        adminId: existing.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: "ADMIN_SCRIPT_PASSWORD_RESET",
      },
    });

    await tx.auditLog.create({
      data: {
        adminId: existing.id,
        action: "PASSWORD_CHANGED",
        resourceType: "Admin",
        resourceId: existing.id,
        summary: "Updated administrator password via CLI and revoked all prior sessions.",
        success: true,
      },
    });

    console.log("Admin password rotated and prior sessions revoked (2FA preserved).");
  });
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
