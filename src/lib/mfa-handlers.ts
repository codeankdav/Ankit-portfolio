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
import {
  TotpConfigError,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodeBatch,
  generateTotpEnrollmentMaterial,
  verifyTotpCode,
} from "@/lib/totp";

const PENDING_TOTP_TTL_MS = 10 * 60 * 1000;

const startEnrollSchema = z.object({
  password: z.string().min(1).max(128).optional(),
});

const verifyEnrollSchema = z.object({
  code: z.string().trim().min(6).max(12),
});

export async function handleStartTotpSetup(
  request: NextRequest,
  mode: "ENROLL" | "REPLACE"
) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const body = startEnrollSchema.safeParse(await request.json().catch(() => ({})));
    if (!body.success) {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const admin = await db.admin.findUnique({
      where: { id: session.adminId },
      select: {
        id: true,
        passwordHash: true,
        totpEnabled: true,
      },
    });

    if (!admin) {
      return NextResponse.json({ error: "Administrator not found." }, { status: 404 });
    }

    if (mode === "ENROLL") {
      if (admin.totpEnabled) {
        return NextResponse.json(
          {
            error: "Two-factor authentication is already enabled. Use MFA replacement instead.",
            code: "MFA_ALREADY_ENABLED",
          },
          { status: 409 }
        );
      }
      const password = body.data.password?.trim() || "";
      if (!password) {
        return NextResponse.json(
          { error: "Current password is required to start 2FA enrollment." },
          { status: 400 }
        );
      }
      const ok = await bcrypt.compare(password, admin.passwordHash);
      if (!ok) {
        await recordAuditEvent({
          adminId: admin.id,
          action: "STEPUP_REJECTED",
          resourceType: "Admin",
          resourceId: admin.id,
          summary: "Rejected 2FA enrollment start due to invalid current password.",
          metadata: { mode },
          request,
          success: false,
        });
        return NextResponse.json(
          { error: "Current password is incorrect." },
          { status: 401 }
        );
      }
    } else {
      await consumeSensitiveActionGrant({
        request,
        session,
        action: "MFA_REPLACE",
        resourceKey: null,
        requireMfaEnrolled: true,
      });
    }

    const material = await generateTotpEnrollmentMaterial();
    const pendingEnc = encryptTotpSecret(material.base32Secret);
    const expiresAt = new Date(Date.now() + PENDING_TOTP_TTL_MS);

    await db.$transaction(async (tx) => {
      await tx.admin.update({
        where: { id: admin.id },
        data: {
          totpPendingEnc: pendingEnc,
          totpPendingExpiresAt: expiresAt,
          totpPendingMode: mode,
        },
      });

      await recordAuditEvent(
        {
          adminId: admin.id,
          action: "MFA_ENROLL_STARTED",
          resourceType: "Admin",
          resourceId: admin.id,
          summary:
            mode === "ENROLL"
              ? "Started two-factor authenticator enrollment."
              : "Started replacement of active two-factor authenticator.",
          metadata: { mode },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    });

    return NextResponse.json(
      {
        mode,
        qrDataUrl: material.qrDataUrl,
        manualSecret: material.manualSecret,
        otpauthUri: material.otpauthUri,
        expiresAt: expiresAt.toISOString(),
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (error instanceof TotpConfigError) {
      return NextResponse.json(
        { error: "Server two-factor encryption configuration is unavailable.", code: "TOTP_CONFIG_ERROR" },
        { status: 500 }
      );
    }

    console.error("Start TOTP setup error:", error);
    return NextResponse.json(
      { error: "Unable to initiate two-factor authenticator setup." },
      { status: 500 }
    );
  }
}

export async function handleVerifyTotpSetup(
  request: NextRequest,
  mode: "ENROLL" | "REPLACE"
) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsed = verifyEnrollSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter the 6-digit code from your authenticator app." },
        { status: 400 }
      );
    }

    const now = new Date();
    const admin = await db.admin.findUnique({
      where: { id: session.adminId },
      select: {
        id: true,
        totpEnabled: true,
        totpPendingEnc: true,
        totpPendingExpiresAt: true,
        totpPendingMode: true,
      },
    });

    if (
      !admin ||
      !admin.totpPendingEnc ||
      !admin.totpPendingExpiresAt ||
      admin.totpPendingMode !== mode
    ) {
      return NextResponse.json(
        {
          error: "No active two-factor setup was found. Start setup again.",
          code: "MFA_PENDING_MISSING",
        },
        { status: 400 }
      );
    }

    if (admin.totpPendingExpiresAt <= now) {
      await db.admin.update({
        where: { id: admin.id },
        data: {
          totpPendingEnc: null,
          totpPendingExpiresAt: null,
          totpPendingMode: null,
        },
      });
      return NextResponse.json(
        {
          error: "Two-factor setup window expired. Generate a new setup secret.",
          code: "MFA_PENDING_EXPIRED",
        },
        { status: 400 }
      );
    }

    if (mode === "ENROLL" && admin.totpEnabled) {
      return NextResponse.json(
        { error: "Two-factor authentication is already active.", code: "MFA_ALREADY_ENABLED" },
        { status: 409 }
      );
    }
    if (mode === "REPLACE" && !admin.totpEnabled) {
      return NextResponse.json(
        { error: "Two-factor authentication is not active.", code: "MFA_NOT_ENABLED" },
        { status: 409 }
      );
    }

    const secret = decryptTotpSecret(admin.totpPendingEnc);
    const check = verifyTotpCode(secret, parsed.data.code, now.getTime());
    if (!check.valid || check.matchedStep === null) {
      await recordAuditEvent({
        adminId: admin.id,
        action: "AUTH_2FA_VERIFY_FAILURE",
        resourceType: "Admin",
        resourceId: admin.id,
        summary: `Rejected invalid TOTP confirmation code during MFA ${mode.toLowerCase()}.`,
        metadata: { mode },
        request,
        success: false,
      });
      return NextResponse.json(
        { error: "Verification code does not match. Check device time and try again." },
        { status: 400 }
      );
    }

    const recoveryBatch = generateRecoveryCodeBatch();
    const rotatedEnc = encryptTotpSecret(secret);

    const committed = await db.$transaction(async (tx) => {
      const guard = await tx.admin.updateMany({
        where: {
          id: admin.id,
          totpPendingMode: mode,
          totpPendingExpiresAt: { gt: now },
          totpEnabled: mode === "REPLACE",
        },
        data: {
          totpEnabled: true,
          totpSecretEnc: rotatedEnc,
          totpPendingEnc: null,
          totpPendingExpiresAt: null,
          totpPendingMode: null,
          lastTotpStep: check.matchedStep,
          sessionVersion: { increment: 1 },
        },
      });

      if (guard.count !== 1) {
        return false;
      }

      await tx.recoveryCode.deleteMany({
        where: { adminId: admin.id },
      });

      await tx.recoveryCode.createMany({
        data: recoveryBatch.map((item) => ({
          adminId: admin.id,
          codeHash: item.codeHash,
        })),
      });

      await tx.adminSession.updateMany({
        where: { adminId: admin.id, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: mode === "ENROLL" ? "MFA_ENROLLED" : "MFA_REPLACED",
        },
      });

      await recordAuditEvent(
        {
          adminId: admin.id,
          action: mode === "ENROLL" ? "MFA_ENROLL_COMPLETED" : "MFA_REPLACED",
          resourceType: "Admin",
          resourceId: admin.id,
          summary:
            mode === "ENROLL"
              ? "Activated TOTP two-factor authentication, issued 10 recovery codes, and revoked existing sessions."
              : "Replaced active TOTP authenticator, rotated recovery codes, and revoked existing sessions.",
          metadata: {
            mode,
            recoveryCodeCount: recoveryBatch.length,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return true;
    },
    { maxWait: 10000, timeout: 20000 }
    );

    if (!committed) {
      return NextResponse.json(
        { error: "Two-factor setup state changed concurrently. Please try again." },
        { status: 409 }
      );
    }

    await clearAuthCookies();

    return NextResponse.json(
      {
        success: true,
        mode,
        recoveryCodes: recoveryBatch.map((item) => item.plaintext),
        requiresRelogin: true,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (error instanceof TotpConfigError) {
      return NextResponse.json(
        { error: "Server two-factor encryption configuration is unavailable.", code: "TOTP_CONFIG_ERROR" },
        { status: 500 }
      );
    }

    console.error("Verify TOTP setup error:", error);
    return NextResponse.json(
      { error: "Unable to complete two-factor authenticator setup." },
      { status: 500 }
    );
  }
}
