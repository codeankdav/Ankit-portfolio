import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  clearAuthCookies,
  consumeSensitiveActionGrant,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { validateAdminPasswordPolicy } from "@/lib/totp";

class PasswordReuseError extends Error {
  constructor() {
    super("New password must be different from your current password.");
    this.name = "PasswordReuseError";
  }
}

const passwordChangeSchema = z.object({
  newPassword: z.string(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsed = passwordChangeSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid password change payload." },
        { status: 400 }
      );
    }

    const policyCheck = validateAdminPasswordPolicy(parsed.data.newPassword);
    if (!policyCheck.ok) {
      return NextResponse.json(
        { error: policyCheck.error, code: "PASSWORD_POLICY_VIOLATION" },
        { status: 400 }
      );
    }

    const now = new Date();
    const nextHash = await bcrypt.hash(policyCheck.value, 12);

    await db.$transaction(async (tx) => {
      await consumeSensitiveActionGrant({
        request,
        session,
        action: "PASSWORD_CHANGE",
        resourceKey: null,
        requireMfaEnrolled: true,
        tx,
      });

      const admin = await tx.admin.findUnique({
        where: { id: session.adminId },
        select: { id: true, passwordHash: true },
      });
      if (!admin) {
        throw new Error("UNAUTHORIZED");
      }

      const sameAsCurrent = await bcrypt.compare(policyCheck.value, admin.passwordHash);
      if (sameAsCurrent) {
        throw new PasswordReuseError();
      }

      await tx.admin.update({
        where: { id: admin.id },
        data: {
          passwordHash: nextHash,
          sessionVersion: { increment: 1 },
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });

      await tx.adminSession.updateMany({
        where: { adminId: admin.id, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: "PASSWORD_CHANGED",
        },
      });

      await recordAuditEvent(
        {
          adminId: admin.id,
          action: "PASSWORD_CHANGED",
          resourceType: "Admin",
          resourceId: admin.id,
          summary:
            "Updated administrator password, incremented sessionVersion, and revoked all sessions.",
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    });

    await clearAuthCookies();

    return NextResponse.json(
      {
        success: true,
        requiresRelogin: true,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) {
      secError.headers.set("Cache-Control", "private, no-store, max-age=0");
      return secError;
    }

    if (error instanceof PasswordReuseError) {
      return NextResponse.json(
        { error: error.message, code: "PASSWORD_REUSE_BLOCKED" },
        {
          status: 400,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    console.error("Password change error:", error);
    return NextResponse.json(
      { error: "Unable to update administrator password." },
      { status: 500 }
    );
  }
}
