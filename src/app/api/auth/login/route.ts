import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, withDbRetry } from "@/lib/db";
import { createAuthChallenge, createSession } from "@/lib/auth";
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

// Precomputed valid bcrypt cost-12 hash used when account lookup misses or is locked
// so password verification duration stays consistent across valid and unknown emails.
const DUMMY_BCRYPT_HASH =
  "$2b$12$qmXhpz0Q6asyw4WqTEnE1uQICXycJLgL9EmMtEuZMqGz8ZLhWHr1S";

const ACCOUNT_LOCK_THRESHOLD = 5;
const ACCOUNT_LOCK_DURATION_MS = 15 * 60 * 1000;

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    try {
      assertSameOriginRequest(request);
    } catch (csrfErr) {
      if (isCsrfError(csrfErr)) {
        await recordAuditEvent({
          action: "AUTH_CSRF_BLOCKED",
          resourceType: "AuthLogin",
          summary: `Blocked login attempt: ${csrfErr.message}`,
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

    const body = loginSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
    }

    const normalizedEmail = body.data.email.trim().toLowerCase();
    const ipIdentifier = getTrustedClientIpHash(request) || "local";

    const ipBucket = await consumeRateLimitBucket(
      buildScopedRateLimitKey(RATE_LIMIT_POLICIES.LOGIN_IP.prefix, ipIdentifier),
      RATE_LIMIT_POLICIES.LOGIN_IP.max,
      RATE_LIMIT_POLICIES.LOGIN_IP.windowSec
    );
    if (!ipBucket.allowed) {
      await recordAuditEvent({
        action: "AUTH_RATE_LIMITED",
        resourceType: "AuthLogin",
        summary: "Login blocked by IP rate limit.",
        metadata: { scope: "ip", retryAfterSeconds: ipBucket.retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(ipBucket.retryAfterSeconds);
    }

    const acctBucket = await consumeRateLimitBucket(
      buildScopedRateLimitKey(RATE_LIMIT_POLICIES.LOGIN_ACCOUNT.prefix, normalizedEmail),
      RATE_LIMIT_POLICIES.LOGIN_ACCOUNT.max,
      RATE_LIMIT_POLICIES.LOGIN_ACCOUNT.windowSec
    );
    if (!acctBucket.allowed) {
      await recordAuditEvent({
        action: "AUTH_RATE_LIMITED",
        resourceType: "AuthLogin",
        summary: "Login blocked by per-account attempt rate limit.",
        metadata: { scope: "account", retryAfterSeconds: acctBucket.retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(acctBucket.retryAfterSeconds);
    }

    const admin = await withDbRetry(() =>
      db.admin.findFirst({
        where: {
          email: { equals: normalizedEmail, mode: "insensitive" },
        },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          failedLoginCount: true,
          lockedUntil: true,
          totpEnabled: true,
        },
      })
    );

    const now = new Date();
    const isTemporarilyLocked = Boolean(admin?.lockedUntil && admin.lockedUntil > now);

    // Equalize bcrypt work whether account exists, is temporarily locked, or mismatches
    const passwordMatches = await bcrypt.compare(
      body.data.password,
      admin?.passwordHash ?? DUMMY_BCRYPT_HASH
    );

    if (isTemporarilyLocked && admin?.lockedUntil) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((admin.lockedUntil.getTime() - now.getTime()) / 1000)
      );
      await recordAuditEvent({
        adminId: admin.id,
        action: "AUTH_RATE_LIMITED",
        resourceType: "Admin",
        resourceId: admin.id,
        summary: "Login rejected during temporary account cooldown.",
        metadata: { retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(retryAfterSeconds);
    }

    if (!admin || !passwordMatches) {
      if (admin) {
        const nextCount = admin.failedLoginCount + 1;
        const shouldLock = nextCount >= ACCOUNT_LOCK_THRESHOLD;
        await db.admin.update({
          where: { id: admin.id },
          data: {
            failedLoginCount: nextCount,
            ...(shouldLock
              ? { lockedUntil: new Date(now.getTime() + ACCOUNT_LOCK_DURATION_MS) }
              : {}),
          },
        });
      }

      await recordAuditEvent({
        adminId: admin?.id ?? null,
        action: "AUTH_LOGIN_FAILURE",
        resourceType: "AuthLogin",
        resourceId: admin?.id ?? null,
        summary: "Rejected invalid administrator login credentials.",
        metadata: { accountMatched: Boolean(admin) },
        request,
        success: false,
      });

      return NextResponse.json(
        { error: "Invalid credentials" },
        {
          status: 401,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    if (admin.totpEnabled) {
      await createAuthChallenge(admin.id, request);

      return NextResponse.json(
        {
          success: true,
          requires2FA: true,
          challengeExpiresIn: 300,
          message: "Two-factor authentication required.",
        },
        {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    await createSession(admin.id, { request });

    return NextResponse.json(
      {
        success: true,
        requires2FA: false,
        requires2FAEnrollment: true,
        message: "Login successful",
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    console.error("ADMIN LOGIN ERROR:", error);

    return NextResponse.json(
      { error: "Unable to log in. Check server logs." },
      { status: 500 }
    );
  }
}
