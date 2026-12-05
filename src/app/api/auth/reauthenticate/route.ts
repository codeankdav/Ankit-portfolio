import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  SENSITIVE_ACTION_TYPES,
  claimAdminSecondFactorTx,
  handleAdminSecurityError,
  issueSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import {
  RATE_LIMIT_POLICIES,
  buildRateLimitResponse,
  buildScopedRateLimitKey,
  consumeRateLimitBucket,
} from "@/lib/rate-limit";
import { getTrustedClientIpHash } from "@/lib/request-security";

const reauthSchema = z.object({
  action: z.enum(SENSITIVE_ACTION_TYPES),
  resourceKey: z.string().trim().min(1).max(120).optional().nullable(),
  password: z.string().min(1).max(128),
  code: z.string().trim().max(24).optional(),
  recoveryCode: z.string().trim().max(64).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const ipHash = getTrustedClientIpHash(request) || "local";
    const bucket = await consumeRateLimitBucket(
      buildScopedRateLimitKey(
        RATE_LIMIT_POLICIES.STEPUP_REAUTH.prefix,
        `${ipHash}:${session.adminId}`
      ),
      RATE_LIMIT_POLICIES.STEPUP_REAUTH.max,
      RATE_LIMIT_POLICIES.STEPUP_REAUTH.windowSec
    );
    if (!bucket.allowed) {
      await recordAuditEvent({
        adminId: session.adminId,
        action: "AUTH_RATE_LIMITED",
        resourceType: "SensitiveActionGrant",
        summary: "Step-up reauthentication blocked by rate limit.",
        metadata: { retryAfterSeconds: bucket.retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(
        bucket.retryAfterSeconds,
        "Too many reauthentication attempts. Please wait before trying again."
      );
    }

    const parsed = reauthSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid reauthentication request payload." },
        { status: 400 }
      );
    }

    const { action, resourceKey, password, code, recoveryCode } = parsed.data;
    const admin = await db.admin.findUnique({
      where: { id: session.adminId },
      select: {
        id: true,
        passwordHash: true,
        totpEnabled: true,
        totpSecretEnc: true,
      },
    });

    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!admin.totpEnabled || !admin.totpSecretEnc) {
      await recordAuditEvent({
        adminId: admin.id,
        action: "STEPUP_REJECTED",
        resourceType: "SensitiveActionGrant",
        summary: `Rejected step-up request for ${action}: two-factor authentication not enrolled.`,
        metadata: { action, reason: "mfa_not_enrolled" },
        request,
        success: false,
      });
      return NextResponse.json(
        {
          error:
            "Two-factor authentication must be enrolled in the Security Center before confirming sensitive actions.",
          code: "MFA_ENROLLMENT_REQUIRED",
        },
        { status: 403 }
      );
    }

    const passwordOk = await bcrypt.compare(password, admin.passwordHash);
    if (!passwordOk) {
      await recordAuditEvent({
        adminId: admin.id,
        action: "STEPUP_REJECTED",
        resourceType: "SensitiveActionGrant",
        summary: `Rejected step-up reauthentication for ${action}: invalid password.`,
        metadata: { action, reason: "invalid_password" },
        request,
        success: false,
      });
      return NextResponse.json(
        { error: "Current password is incorrect.", code: "INVALID_CREDENTIALS" },
        { status: 401 }
      );
    }

    if (Boolean(code?.trim()) === Boolean(recoveryCode?.trim())) {
      await recordAuditEvent({
        adminId: admin.id,
        action: "STEPUP_REJECTED",
        resourceType: "SensitiveActionGrant",
        summary: `Rejected step-up reauthentication for ${action}: missing second factor.`,
        metadata: { action, reason: "missing_2fa" },
        request,
        success: false,
      });
      return NextResponse.json(
        {
          error: "Enter a 6-digit authenticator code (or a recovery code) to confirm.",
          code: "MFA_CODE_REQUIRED",
        },
        { status: 400 }
      );
    }

    const factorOutcome = await db.$transaction(async (tx) => {
      const factor = await claimAdminSecondFactorTx(tx, {
        adminId: admin.id,
        totpSecretEnc: admin.totpSecretEnc,
        otpCode: code,
        recoveryCode,
        allowRecovery: action !== "MFA_REPLACE",
      });

      if (!factor.ok) {
        await recordAuditEvent(
          {
            adminId: admin.id,
            action:
              factor.code === "OTP_REPLAY_BLOCKED"
                ? "AUTH_OTP_REPLAY_BLOCKED"
                : "STEPUP_REJECTED",
            resourceType: "SensitiveActionGrant",
            summary:
              factor.code === "OTP_REPLAY_BLOCKED"
                ? `Blocked replayed TOTP code during step-up for ${action}.`
                : `Rejected invalid second factor during step-up for ${action}.`,
            metadata: { action, reason: factor.code.toLowerCase() },
            request,
            success: false,
          },
          { tx, throwOnError: true }
        );
        return factor;
      }

      if (factor.method === "recovery") {
        await recordAuditEvent(
          {
            adminId: admin.id,
            action: "AUTH_RECOVERY_USED",
            resourceType: "Admin",
            resourceId: admin.id,
            summary: `Used single-use recovery code during step-up for ${action}.`,
            metadata: {
              action,
              remainingRecoveryCodes: factor.remainingRecoveryCodes ?? 0,
            },
            request,
            success: true,
          },
          { tx, throwOnError: true }
        );
      }

      return factor;
    });

    if (!factorOutcome.ok) {
      return NextResponse.json(
        { error: factorOutcome.message, code: factorOutcome.code },
        {
          status: 401,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    const grant = await issueSensitiveActionGrant({
      adminId: session.adminId,
      sessionId: session.sessionId,
      action,
      resourceKey,
      request,
    });

    return NextResponse.json(
      {
        grantToken: grant.grantToken,
        action: grant.action,
        resourceKey: grant.resourceKey,
        expiresAt: grant.expiresAt.toISOString(),
        ...(factorOutcome.remainingRecoveryCodes !== undefined
          ? { remainingRecoveryCodes: factorOutcome.remainingRecoveryCodes }
          : {}),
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

    console.error("Step-up reauthentication error:", error);
    return NextResponse.json(
      { error: "Unable to complete reauthentication." },
      { status: 500 }
    );
  }
}
