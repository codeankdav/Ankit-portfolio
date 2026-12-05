import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  clearAuthCookies,
  consumeSensitiveActionGrant,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const now = new Date();

    await db.$transaction(async (tx) => {
      await consumeSensitiveActionGrant({
        request,
        session,
        action: "MFA_DISABLE",
        resourceKey: null,
        requireMfaEnrolled: true,
        tx,
      });

      await tx.admin.update({
        where: { id: session.adminId },
        data: {
          totpEnabled: false,
          totpSecretEnc: null,
          totpPendingEnc: null,
          totpPendingExpiresAt: null,
          totpPendingMode: null,
          lastTotpStep: null,
          sessionVersion: { increment: 1 },
        },
      });

      await tx.recoveryCode.deleteMany({
        where: { adminId: session.adminId },
      });

      await tx.adminSession.updateMany({
        where: { adminId: session.adminId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: "MFA_DISABLED",
        },
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "MFA_DISABLED",
          resourceType: "Admin",
          resourceId: session.adminId,
          summary:
            "Disabled two-factor authentication after step-up confirmation and revoked all active sessions.",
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

    console.error("MFA disable error:", error);
    return NextResponse.json(
      { error: "Unable to disable two-factor authentication." },
      { status: 500 }
    );
  }
}
