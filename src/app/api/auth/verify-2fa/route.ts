import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleAdminSecurityError,
  verifyAndConsumeAuthChallenge,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import {
  RATE_LIMIT_POLICIES,
  buildRateLimitResponse,
  buildScopedRateLimitKey,
  consumeRateLimitBucket,
} from "@/lib/rate-limit";
import {
  assertSameOriginRequest,
  getTrustedClientIpHash,
  isCsrfError,
} from "@/lib/request-security";

const verify2faSchema = z
  .object({
    code: z.string().trim().max(24).optional(),
    recoveryCode: z.string().trim().max(64).optional(),
  })
  .refine(
    (data) => Boolean(data.code?.trim()) !== Boolean(data.recoveryCode?.trim()),
    { message: "Provide either a 6-digit authenticator code or a recovery code." }
  );

export async function POST(request: NextRequest) {
  try {
    try {
      assertSameOriginRequest(request);
    } catch (csrfErr) {
      if (isCsrfError(csrfErr)) {
        await recordAuditEvent({
          action: "AUTH_CSRF_BLOCKED",
          resourceType: "AuthVerify2FA",
          summary: `Blocked 2FA verification request: ${csrfErr.message}`,
          request,
          success: false,
        });
        return NextResponse.json(
          { error: csrfErr.message, code: csrfErr.code },
          { status: 403 }
        );
      }
      throw csrfErr;
    }

    const ipIdentifier = getTrustedClientIpHash(request) || "local";
    const rateBucket = await consumeRateLimitBucket(
      buildScopedRateLimitKey(RATE_LIMIT_POLICIES.OTP_VERIFY.prefix, ipIdentifier),
      RATE_LIMIT_POLICIES.OTP_VERIFY.max,
      RATE_LIMIT_POLICIES.OTP_VERIFY.windowSec
    );
    if (!rateBucket.allowed) {
      await recordAuditEvent({
        action: "AUTH_RATE_LIMITED",
        resourceType: "AuthVerify2FA",
        summary: "Blocked 2FA verification attempt by rate limit.",
        metadata: { retryAfterSeconds: rateBucket.retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(
        rateBucket.retryAfterSeconds,
        "Too many two-factor verification attempts. Please try again shortly."
      );
    }

    const parsed = verify2faSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Provide either a 6-digit authenticator code or a recovery code.",
        },
        { status: 400 }
      );
    }

    const result = await verifyAndConsumeAuthChallenge({
      otpCode: parsed.data.code,
      recoveryCode: parsed.data.recoveryCode,
      request,
    });

    return NextResponse.json(
      {
        success: true,
        method: result.method,
        ...(result.remainingRecoveryCodes !== undefined
          ? { remainingRecoveryCodes: result.remainingRecoveryCodes }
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

    console.error("Verify 2FA error:", error);
    return NextResponse.json(
      { error: "Unable to verify two-factor authentication." },
      { status: 500 }
    );
  }
}
