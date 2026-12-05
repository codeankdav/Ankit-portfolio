import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const RATE_LIMIT_POLICIES = {
  LOGIN_IP: { prefix: "login:ip", max: 15, windowSec: 15 * 60 },
  LOGIN_ACCOUNT: { prefix: "login:acct", max: 8, windowSec: 15 * 60 },
  OTP_VERIFY: { prefix: "otp:verify", max: 6, windowSec: 10 * 60 },
  STEPUP_REAUTH: { prefix: "stepup:auth", max: 6, windowSec: 10 * 60 },
  CONTACT_IP: { prefix: "contact:ip", max: 5, windowSec: 15 * 60 },
} as const;

export interface RateLimitCheckResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: Date;
}

export function buildScopedRateLimitKey(prefix: string, rawIdentifier: string): string {
  const secret = process.env.AUDIT_LOG_SALT?.trim() || process.env.JWT_SECRET?.trim() || "rl-fallback";
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${prefix}:${rawIdentifier.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
  return `${prefix}:${digest}`;
}

/**
 * Executes an atomic PostgreSQL fixed-window counter increment safe across
 * concurrent Vercel serverless invocations.
 */
export async function consumeRateLimitBucket(
  key: string,
  maxAttempts: number,
  windowSeconds: number
): Promise<RateLimitCheckResult> {
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowSeconds * 1000);

  const rows = await db.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "resetAt", "updatedAt")
    VALUES (${key}, 1, ${now}, ${nextReset}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${now}
        ELSE "RateLimitBucket"."windowStart"
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${nextReset}
        ELSE "RateLimitBucket"."resetAt"
      END,
      "updatedAt" = ${now}
    RETURNING "count", "resetAt"
  `;

  const row = rows[0];
  const count = Number(row?.count ?? 1);
  const resetAt = row?.resetAt ? new Date(row.resetAt) : nextReset;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((resetAt.getTime() - now.getTime()) / 1000)
  );

  return {
    allowed: count <= maxAttempts,
    count,
    remaining: Math.max(0, maxAttempts - count),
    retryAfterSeconds,
    resetAt,
  };
}

export function buildRateLimitResponse(
  retryAfterSeconds: number,
  message = "Too many attempts. Please try again later."
) {
  return NextResponse.json(
    {
      error: message,
      code: "RATE_LIMITED",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "Cache-Control": "private, no-store, max-age=0",
      },
    }
  );
}
