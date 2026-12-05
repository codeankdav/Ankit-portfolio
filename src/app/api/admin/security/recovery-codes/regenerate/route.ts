import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  consumeSensitiveActionGrant,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { TotpConfigError, generateRecoveryCodeBatch } from "@/lib/totp";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const batch = generateRecoveryCodeBatch();

    await db.$transaction(async (tx) => {
      await consumeSensitiveActionGrant({
        request,
        session,
        action: "RECOVERY_REGENERATE",
        resourceKey: null,
        requireMfaEnrolled: true,
        tx,
      });

      await tx.recoveryCode.deleteMany({
        where: { adminId: session.adminId },
      });

      await tx.recoveryCode.createMany({
        data: batch.map((item) => ({
          adminId: session.adminId,
          codeHash: item.codeHash,
        })),
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "RECOVERY_CODES_REGENERATED",
          resourceType: "Admin",
          resourceId: session.adminId,
          summary: `Regenerated ${batch.length} single-use recovery codes and invalidated previous codes.`,
          metadata: { recoveryCodeCount: batch.length },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    });

    return NextResponse.json(
      {
        success: true,
        recoveryCodes: batch.map((item) => item.plaintext),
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

    if (error instanceof TotpConfigError) {
      return NextResponse.json(
        { error: "Server recovery configuration is unavailable.", code: "TOTP_CONFIG_ERROR" },
        { status: 500 }
      );
    }

    console.error("Recovery code regeneration error:", error);
    return NextResponse.json(
      { error: "Unable to regenerate recovery codes." },
      { status: 500 }
    );
  }
}
