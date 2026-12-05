import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { unstable_rethrow } from "next/navigation";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import {
  decryptTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from "@/lib/totp";
import {
  CsrfError,
  assertSameOriginRequest,
  getTrustedClientIpHash,
  isCsrfError,
  summarizeUserAgent,
} from "@/lib/request-security";

export const SESSION_COOKIE_NAME = "ankit_admin_session";
export const CSRF_COOKIE_NAME = "ankit_admin_csrf";
export const CHALLENGE_COOKIE_NAME = "ankit_2fa_challenge";
export const STEP_UP_TOKEN_HEADER = "x-step-up-token";
export const STEP_UP_SETTINGS_HEADER = "x-settings-step-up-token";

const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours absolute expiration
const CHALLENGE_TTL_SECONDS = 60 * 5; // 5 minutes for two-step MFA challenge
const STEPUP_GRANT_TTL_SECONDS = 60 * 5; // 5 minutes single-use sensitive-action grant
const MAX_CHALLENGE_ATTEMPTS = 5;
const LAST_SEEN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const SENSITIVE_ACTION_TYPES = [
  "MFA_REPLACE",
  "MFA_DISABLE",
  "RECOVERY_REGENERATE",
  "PASSWORD_CHANGE",
  "SESSIONS_REVOKE_OTHER",
  "SESSIONS_REVOKE_ALL",
  "RESUME_REPLACE",
  "RESUME_PUBLISH",
  "RESUME_RESTORE",
  "CMS_PROFILE_PUBLISH",
  "CMS_SETTINGS_PUBLISH",
  "CMS_UNPUBLISH",
  "CMS_REVISION_RESTORE",
] as const;

export type SensitiveActionType = (typeof SENSITIVE_ACTION_TYPES)[number];

export class StepUpRequiredError extends Error {
  readonly code: "STEPUP_REQUIRED" | "STEPUP_INVALID" | "MFA_ENROLLMENT_REQUIRED";
  readonly status: number;

  constructor(
    message: string,
    code: "STEPUP_REQUIRED" | "STEPUP_INVALID" | "MFA_ENROLLMENT_REQUIRED" = "STEPUP_REQUIRED",
    status = 428
  ) {
    super(message);
    this.name = "StepUpRequiredError";
    this.code = code;
    this.status = status;
  }
}

export class AuthChallengeError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = "CHALLENGE_INVALID", status = 401) {
    super(message);
    this.name = "AuthChallengeError";
    this.code = code;
    this.status = status;
  }
}

export function isStepUpError(error: unknown): error is StepUpRequiredError {
  return error instanceof StepUpRequiredError;
}

export interface AuthenticatedAdminSession {
  adminId: string;
  sessionId: string;
  sessionVersion: number;
  csrfTokenHash: string;
  expiresAt: Date;
}

function getSecretString(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters");
  }
  return secret;
}

function getJwtSecretBytes(): Uint8Array {
  return new TextEncoder().encode(getSecretString());
}

function generateUnpredictableId(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function hashOpaqueSecret(domain: string, token: string): string {
  return crypto
    .createHmac("sha256", getSecretString())
    .update(`portfolio:${domain}:${token}`)
    .digest("hex");
}

export function hashCsrfToken(token: string): string {
  return hashOpaqueSecret("csrf:v1", token);
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function setAuthCookies(
  jwtToken: string,
  csrfToken: string,
  maxAge: number
): Promise<void> {
  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === "production";

  cookieStore.set(SESSION_COOKIE_NAME, jwtToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge,
  });

  cookieStore.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export async function clearChallengeCookie(): Promise<void> {
  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === "production";

  cookieStore.set(CHALLENGE_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function clearAuthCookies(): Promise<void> {
  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === "production";

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  cookieStore.set(CSRF_COOKIE_NAME, "", {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  await clearChallengeCookie();
}

export async function mintAdminSessionTx(
  tx: Prisma.TransactionClient,
  adminId: string,
  opts?: { request?: Request | null; auditAction?: string; auditSummary?: string }
): Promise<{
  sessionId: string;
  sessionVersion: number;
  csrfToken: string;
  expiresAt: Date;
}> {
  const sessionId = generateUnpredictableId();
  const csrfToken = generateUnpredictableId();
  const csrfTokenHash = hashCsrfToken(csrfToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
  const ipHash = getTrustedClientIpHash(opts?.request);
  const userAgentSummary = summarizeUserAgent(opts?.request);

  const updatedAdmin = await tx.admin.update({
    where: { id: adminId },
    data: {
      failedLoginCount: 0,
      lockedUntil: null,
    },
    select: { id: true, sessionVersion: true },
  });

  await tx.adminSession.create({
    data: {
      id: sessionId,
      adminId: updatedAdmin.id,
      sessionVersion: updatedAdmin.sessionVersion,
      csrfTokenHash,
      ipHash,
      userAgentSummary,
      lastSeenAt: now,
      expiresAt,
    },
  });

  await recordAuditEvent(
    {
      adminId: updatedAdmin.id,
      action: opts?.auditAction ?? "AUTH_LOGIN_SUCCESS",
      resourceType: "AdminSession",
      resourceId: sessionId,
      summary:
        opts?.auditSummary ??
        "Administrator authenticated and created revocable session.",
      metadata: { sessionIdPrefix: sessionId.slice(0, 8) },
      request: opts?.request,
      success: true,
    },
    { tx, throwOnError: true }
  );

  return {
    sessionId,
    sessionVersion: updatedAdmin.sessionVersion,
    csrfToken,
    expiresAt,
  };
}

async function issueSessionCookiesForRecord(params: {
  adminId: string;
  sessionId: string;
  sessionVersion: number;
  csrfToken: string;
}): Promise<void> {
  const jwtToken = await new SignJWT({
    sub: params.adminId,
    sid: params.sessionId,
    ver: params.sessionVersion,
    role: "admin",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecretBytes());

  await setAuthCookies(jwtToken, params.csrfToken, SESSION_TTL_SECONDS);
}

/**
 * Mints an unpredictable database-backed AdminSession, resets transient login lockouts,
 * logs AUTH_LOGIN_SUCCESS atomically, and issues the HTTP-only JWT + session-bound CSRF cookie.
 */
export async function createSession(
  adminId: string,
  opts?: { request?: Request | null }
): Promise<{ sessionId: string; expiresAt: Date }> {
  const created = await db.$transaction(
    (tx) => mintAdminSessionTx(tx, adminId, { request: opts?.request }),
    { maxWait: 10000, timeout: 20000 }
  );

  await issueSessionCookiesForRecord({
    adminId,
    sessionId: created.sessionId,
    sessionVersion: created.sessionVersion,
    csrfToken: created.csrfToken,
  });

  return { sessionId: created.sessionId, expiresAt: created.expiresAt };
}

/**
 * Verifies BOTH the signed JWT cookie AND the active non-revoked PostgreSQL AdminSession record.
 * Fails closed on invalid/stateless/expired/revoked/version-mismatched tokens or DB unavailability.
 */
export async function getSession(): Promise<AuthenticatedAdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());

    if (
      payload.role !== "admin" ||
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      typeof payload.ver !== "number" ||
      !Number.isInteger(payload.ver)
    ) {
      return null;
    }

    const sessionRecord = await db.adminSession.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        adminId: true,
        sessionVersion: true,
        csrfTokenHash: true,
        lastSeenAt: true,
        expiresAt: true,
        revokedAt: true,
        admin: {
          select: {
            id: true,
            sessionVersion: true,
          },
        },
      },
    });

    const now = new Date();
    if (
      !sessionRecord ||
      sessionRecord.revokedAt !== null ||
      sessionRecord.expiresAt <= now ||
      sessionRecord.adminId !== payload.sub ||
      sessionRecord.sessionVersion !== payload.ver ||
      sessionRecord.admin.sessionVersion !== payload.ver
    ) {
      return null;
    }

    if (now.getTime() - sessionRecord.lastSeenAt.getTime() > LAST_SEEN_TOUCH_INTERVAL_MS) {
      void db.adminSession
        .updateMany({
          where: { id: sessionRecord.id, revokedAt: null },
          data: { lastSeenAt: now },
        })
        .catch(() => {});
    }

    return {
      adminId: sessionRecord.adminId,
      sessionId: sessionRecord.id,
      sessionVersion: sessionRecord.sessionVersion,
      csrfTokenHash: sessionRecord.csrfTokenHash,
      expiresAt: sessionRecord.expiresAt,
    };
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

export async function requireAdmin(): Promise<AuthenticatedAdminSession> {
  const session = await getSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}

/**
 * Enforces same-origin/Fetch-Metadata CSRF rules, validates the live PostgreSQL AdminSession,
 * and verifies the session-bound X-CSRF-Token header BEFORE executing state-changing operations.
 */
export async function requireProtectedAdminMutation(
  request: Request
): Promise<AuthenticatedAdminSession> {
  try {
    assertSameOriginRequest(request);
  } catch (error) {
    if (isCsrfError(error)) {
      await recordAuditEvent({
        action: "AUTH_CSRF_BLOCKED",
        resourceType: "HttpRequest",
        summary: `Blocked state-changing request: ${error.message}`,
        metadata: { method: request.method },
        request,
        success: false,
      });
    }
    throw error;
  }

  const session = await getSession();
  if (!session) {
    await recordAuditEvent({
      action: "AUTH_UNAUTHORIZED_ATTEMPT",
      resourceType: "HttpRequest",
      summary: `Rejected unauthorized ${request.method} admin mutation.`,
      metadata: { method: request.method },
      request,
      success: false,
    });
    throw new Error("UNAUTHORIZED");
  }

  const providedCsrf = request.headers.get("x-csrf-token")?.trim();
  if (!providedCsrf) {
    await recordAuditEvent({
      adminId: session.adminId,
      action: "AUTH_CSRF_BLOCKED",
      resourceType: "AdminSession",
      resourceId: session.sessionId,
      summary: "Blocked authenticated mutation missing X-CSRF-Token header.",
      metadata: { method: request.method },
      request,
      success: false,
    });
    throw new CsrfError("Missing CSRF verification token.");
  }

  const candidateHash = hashCsrfToken(providedCsrf);
  if (!timingSafeHexEqual(candidateHash, session.csrfTokenHash)) {
    await recordAuditEvent({
      adminId: session.adminId,
      action: "AUTH_CSRF_BLOCKED",
      resourceType: "AdminSession",
      resourceId: session.sessionId,
      summary: "Blocked authenticated mutation with invalid X-CSRF-Token header.",
      metadata: { method: request.method },
      request,
      success: false,
    });
    throw new CsrfError("Invalid CSRF verification token.");
  }

  return session;
}

/**
 * Revokes the current database session BEFORE clearing cookies on logout.
 */
export async function destroySession(request?: Request | null): Promise<void> {
  const current = await getSession();

  if (current) {
    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.adminSession.updateMany({
        where: { id: current.sessionId, adminId: current.adminId, revokedAt: null },
        data: { revokedAt: now, revokedReason: "USER_LOGOUT" },
      });

      await recordAuditEvent(
        {
          adminId: current.adminId,
          action: "AUTH_LOGOUT",
          resourceType: "AdminSession",
          resourceId: current.sessionId,
          summary: "Administrator logged out and revoked session.",
          metadata: { sessionIdPrefix: current.sessionId.slice(0, 8) },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    });
  }

  await clearAuthCookies();
}

export async function listAdminSessions(
  adminId: string,
  currentSessionId: string
) {
  const now = new Date();
  const rows = await db.adminSession.findMany({
    where: {
      adminId,
      expiresAt: { gt: now },
      revokedAt: null,
    },
    orderBy: [{ lastSeenAt: "desc" }, { createdAt: "desc" }],
    take: 25,
    select: {
      id: true,
      ipHash: true,
      userAgentSummary: true,
      lastSeenAt: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    isCurrent: row.id === currentSessionId,
    ipHash: row.ipHash,
    userAgentSummary: row.userAgentSummary,
    lastSeenAt: row.lastSeenAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function revokeSingleSession(
  adminId: string,
  targetSessionId: string,
  currentSessionId: string,
  request?: Request | null
): Promise<{ found: boolean; revokedCurrent: boolean }> {
  const now = new Date();

  const updatedCount = await db.$transaction(async (tx) => {
    const res = await tx.adminSession.updateMany({
      where: {
        id: targetSessionId,
        adminId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: "MANUAL_SESSION_REVOKE",
      },
    });

    if (res.count > 0) {
      await recordAuditEvent(
        {
          adminId,
          action: "SESSION_REVOKE",
          resourceType: "AdminSession",
          resourceId: targetSessionId,
          summary: "Administrator revoked an active session.",
          metadata: {
            targetSessionPrefix: targetSessionId.slice(0, 8),
            revokedSelf: targetSessionId === currentSessionId,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    }

    return res.count;
  });

  const revokedCurrent = updatedCount > 0 && targetSessionId === currentSessionId;
  if (revokedCurrent) {
    await clearAuthCookies();
  }

  return { found: updatedCount > 0, revokedCurrent };
}

export async function revokeOtherSessions(
  adminId: string,
  currentSessionId: string,
  request?: Request | null
): Promise<number> {
  const now = new Date();

  return db.$transaction(async (tx) => {
    const res = await tx.adminSession.updateMany({
      where: {
        adminId,
        id: { not: currentSessionId },
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: "REVOKE_OTHER_SESSIONS",
      },
    });

    await recordAuditEvent(
      {
        adminId,
        action: "SESSION_REVOKE_OTHERS",
        resourceType: "Admin",
        resourceId: adminId,
        summary: `Revoked ${res.count} other active admin session(s).`,
        metadata: { revokedCount: res.count },
        request,
        success: true,
      },
      { tx, throwOnError: true }
    );

    return res.count;
  });
}

export async function revokeAllSessions(
  adminId: string,
  request?: Request | null
): Promise<number> {
  const now = new Date();

  const revokedCount = await db.$transaction(async (tx) => {
    await tx.admin.update({
      where: { id: adminId },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });

    const res = await tx.adminSession.updateMany({
      where: {
        adminId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: "REVOKE_ALL_SESSIONS",
      },
    });

    await recordAuditEvent(
      {
        adminId,
        action: "SESSION_REVOKE_ALL",
        resourceType: "Admin",
        resourceId: adminId,
        summary: `Revoked all ${res.count} active session(s) and incremented sessionVersion.`,
        metadata: { revokedCount: res.count },
        request,
        success: true,
      },
      { tx, throwOnError: true }
    );

    return res.count;
  });

  await clearAuthCookies();
  return revokedCount;
}

export async function createAuthChallenge(
  adminId: string,
  request?: Request | null
): Promise<{ challengeId: string; expiresAt: Date }> {
  const challengeId = generateUnpredictableId();
  const nonce = generateUnpredictableId();
  const nonceHash = hashOpaqueSecret("2fa-challenge:v1", nonce);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_SECONDS * 1000);

  await db.$transaction(async (tx) => {
    await tx.authChallenge.create({
      data: {
        id: challengeId,
        adminId,
        nonceHash,
        expiresAt,
      },
    });

    await recordAuditEvent(
      {
        adminId,
        action: "AUTH_2FA_CHALLENGE_ISSUED",
        resourceType: "AuthChallenge",
        resourceId: challengeId,
        summary: "Issued time-limited two-factor authentication login challenge.",
        metadata: { challengeIdPrefix: challengeId.slice(0, 8) },
        request,
        success: true,
      },
      { tx, throwOnError: true }
    );
  });

  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === "production";
  cookieStore.set(CHALLENGE_COOKIE_NAME, `${challengeId}.${nonce}`, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: CHALLENGE_TTL_SECONDS,
  });

  return { challengeId, expiresAt };
}

export async function claimAdminSecondFactorTx(
  tx: Prisma.TransactionClient,
  params: {
    adminId: string;
    totpSecretEnc: string | null;
    otpCode?: string | null;
    recoveryCode?: string | null;
    allowRecovery?: boolean;
    now?: Date;
  }
): Promise<
  | {
      ok: true;
      method: "totp" | "recovery";
      matchedStep?: number;
      remainingRecoveryCodes?: number;
    }
  | {
      ok: false;
      code: "INVALID_2FA_CODE" | "OTP_REPLAY_BLOCKED" | "MFA_NOT_CONFIGURED";
      message: string;
    }
> {
  const now = params.now ?? new Date();
  const otp = params.otpCode?.trim() || "";
  const recovery = params.recoveryCode?.trim() || "";

  if (!otp && !recovery) {
    return {
      ok: false,
      code: "INVALID_2FA_CODE",
      message: "Enter a 6-digit authenticator code or a recovery code.",
    };
  }

  if (recovery) {
    if (params.allowRecovery === false) {
      return {
        ok: false,
        code: "INVALID_2FA_CODE",
        message: "A live 6-digit authenticator code is required for this action.",
      };
    }
    let codeHash: string;
    try {
      codeHash = hashRecoveryCode(recovery);
    } catch {
      return {
        ok: false,
        code: "INVALID_2FA_CODE",
        message: "Invalid recovery code format.",
      };
    }

    const recClaim = await tx.recoveryCode.updateMany({
      where: {
        adminId: params.adminId,
        codeHash,
        usedAt: null,
      },
      data: { usedAt: now },
    });

    if (recClaim.count !== 1) {
      return {
        ok: false,
        code: "INVALID_2FA_CODE",
        message: "Recovery code is invalid or has already been used.",
      };
    }

    const remainingRecoveryCodes = await tx.recoveryCode.count({
      where: { adminId: params.adminId, usedAt: null },
    });

    return { ok: true, method: "recovery", remainingRecoveryCodes };
  }

  if (!params.totpSecretEnc) {
    return {
      ok: false,
      code: "MFA_NOT_CONFIGURED",
      message: "Two-factor authenticator is not configured on this account.",
    };
  }

  const secret = decryptTotpSecret(params.totpSecretEnc);
  const check = verifyTotpCode(secret, otp, now.getTime());
  if (!check.valid || check.matchedStep === null) {
    return {
      ok: false,
      code: "INVALID_2FA_CODE",
      message: "Invalid or expired 6-digit verification code.",
    };
  }

  const stepClaim = await tx.admin.updateMany({
    where: {
      id: params.adminId,
      OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: check.matchedStep } }],
    },
    data: { lastTotpStep: check.matchedStep },
  });

  if (stepClaim.count !== 1) {
    return {
      ok: false,
      code: "OTP_REPLAY_BLOCKED",
      message: "This authenticator code has already been used. Wait for the next code.",
    };
  }

  return { ok: true, method: "totp", matchedStep: check.matchedStep };
}

export async function verifyAndConsumeAuthChallenge(params: {
  otpCode?: string | null;
  recoveryCode?: string | null;
  request?: Request | null;
}): Promise<{
  sessionId: string;
  expiresAt: Date;
  method: "totp" | "recovery";
  remainingRecoveryCodes?: number;
}> {
  const cookieStore = await cookies();
  const rawChallenge = cookieStore.get(CHALLENGE_COOKIE_NAME)?.value?.trim() || "";
  const dotIdx = rawChallenge.indexOf(".");
  if (!rawChallenge || dotIdx <= 0 || dotIdx === rawChallenge.length - 1) {
    await clearChallengeCookie();
    throw new AuthChallengeError(
      "Two-factor verification challenge is missing or invalid. Please sign in again.",
      "CHALLENGE_INVALID",
      401
    );
  }

  const challengeId = rawChallenge.slice(0, dotIdx);
  const nonce = rawChallenge.slice(dotIdx + 1);
  const presentedNonceHash = hashOpaqueSecret("2fa-challenge:v1", nonce);
  const now = new Date();

  const existing = await db.authChallenge.findUnique({
    where: { id: challengeId },
    select: {
      id: true,
      adminId: true,
      nonceHash: true,
      attempts: true,
      expiresAt: true,
      consumedAt: true,
      admin: {
        select: {
          id: true,
          totpEnabled: true,
          totpSecretEnc: true,
        },
      },
    },
  });

  if (
    !existing ||
    existing.consumedAt !== null ||
    existing.expiresAt <= now ||
    existing.attempts >= MAX_CHALLENGE_ATTEMPTS ||
    !timingSafeHexEqual(presentedNonceHash, existing.nonceHash) ||
    !existing.admin.totpEnabled ||
    !existing.admin.totpSecretEnc
  ) {
    if (existing && (existing.expiresAt <= now || existing.attempts >= MAX_CHALLENGE_ATTEMPTS)) {
      await clearChallengeCookie();
    }
    throw new AuthChallengeError(
      "Two-factor login challenge has expired or is invalid. Please sign in again.",
      "CHALLENGE_EXPIRED_OR_INVALID",
      401
    );
  }

  const outcome = await db.$transaction(async (tx) => {
    const attemptBump = await tx.authChallenge.updateMany({
      where: {
        id: existing.id,
        adminId: existing.adminId,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: MAX_CHALLENGE_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });

    if (attemptBump.count !== 1) {
      return {
        ok: false as const,
        code: "CHALLENGE_EXPIRED_OR_INVALID",
        message: "Two-factor challenge is no longer valid. Please sign in again.",
        clearCookie: true,
      };
    }

    const factor = await claimAdminSecondFactorTx(tx, {
      adminId: existing.adminId,
      totpSecretEnc: existing.admin.totpSecretEnc,
      otpCode: params.otpCode,
      recoveryCode: params.recoveryCode,
      allowRecovery: true,
      now,
    });

    if (!factor.ok) {
      const updated = await tx.authChallenge.findUnique({
        where: { id: existing.id },
        select: { attempts: true },
      });
      const exhausted = (updated?.attempts ?? MAX_CHALLENGE_ATTEMPTS) >= MAX_CHALLENGE_ATTEMPTS;
      if (exhausted) {
        await tx.authChallenge.updateMany({
          where: { id: existing.id, consumedAt: null },
          data: { consumedAt: now },
        });
      }

      await recordAuditEvent(
        {
          adminId: existing.adminId,
          action:
            factor.code === "OTP_REPLAY_BLOCKED"
              ? "AUTH_OTP_REPLAY_BLOCKED"
              : "AUTH_2FA_VERIFY_FAILURE",
          resourceType: "AuthChallenge",
          resourceId: existing.id,
          summary:
            factor.code === "OTP_REPLAY_BLOCKED"
              ? "Blocked reused TOTP code during two-factor login verification."
              : "Failed two-factor login verification attempt.",
          metadata: { exhausted },
          request: params.request,
          success: false,
        },
        { tx, throwOnError: true }
      );

      return {
        ok: false as const,
        code: factor.code,
        message: factor.message,
        clearCookie: exhausted,
      };
    }

    const consumeRes = await tx.authChallenge.updateMany({
      where: {
        id: existing.id,
        adminId: existing.adminId,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (consumeRes.count !== 1) {
      return {
        ok: false as const,
        code: "CHALLENGE_EXPIRED_OR_INVALID",
        message: "Two-factor challenge was already consumed.",
        clearCookie: true,
      };
    }

    if (factor.method === "recovery") {
      await recordAuditEvent(
        {
          adminId: existing.adminId,
          action: "AUTH_RECOVERY_USED",
          resourceType: "Admin",
          resourceId: existing.adminId,
          summary: "Administrator signed in using a single-use recovery code.",
          metadata: { remainingRecoveryCodes: factor.remainingRecoveryCodes ?? 0 },
          request: params.request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    }

    await recordAuditEvent(
      {
        adminId: existing.adminId,
        action: "AUTH_2FA_VERIFY_SUCCESS",
        resourceType: "AuthChallenge",
        resourceId: existing.id,
        summary: `Two-factor authentication succeeded using ${factor.method}.`,
        metadata: { method: factor.method },
        request: params.request,
        success: true,
      },
      { tx, throwOnError: true }
    );

    const session = await mintAdminSessionTx(tx, existing.adminId, {
      request: params.request,
      auditSummary: `Administrator completed 2FA (${factor.method}) and created revocable session.`,
    });

    return {
      ok: true as const,
      session,
      method: factor.method,
      remainingRecoveryCodes: factor.remainingRecoveryCodes,
    };
  },
  { maxWait: 10000, timeout: 20000 }
  );

  if (!outcome.ok) {
    if (outcome.clearCookie) {
      await clearChallengeCookie();
    }
    throw new AuthChallengeError(outcome.message, outcome.code, 401);
  }

  await clearChallengeCookie();
  await issueSessionCookiesForRecord({
    adminId: existing.adminId,
    sessionId: outcome.session.sessionId,
    sessionVersion: outcome.session.sessionVersion,
    csrfToken: outcome.session.csrfToken,
  });

  return {
    sessionId: outcome.session.sessionId,
    expiresAt: outcome.session.expiresAt,
    method: outcome.method,
    remainingRecoveryCodes: outcome.remainingRecoveryCodes,
  };
}

export async function issueSensitiveActionGrant(params: {
  adminId: string;
  sessionId: string;
  action: SensitiveActionType;
  resourceKey?: string | null;
  request?: Request | null;
}): Promise<{
  grantToken: string;
  action: SensitiveActionType;
  resourceKey: string | null;
  expiresAt: Date;
}> {
  const id = generateUnpredictableId();
  const secret = generateUnpredictableId();
  const grantHash = hashOpaqueSecret("stepup-grant:v1", secret);
  const expiresAt = new Date(Date.now() + STEPUP_GRANT_TTL_SECONDS * 1000);
  const resourceKey = params.resourceKey?.trim() || null;

  await db.$transaction(async (tx) => {
    await tx.sensitiveActionGrant.create({
      data: {
        id,
        adminId: params.adminId,
        sessionId: params.sessionId,
        grantHash,
        action: params.action,
        resourceKey,
        expiresAt,
      },
    });

    await recordAuditEvent(
      {
        adminId: params.adminId,
        action: "STEPUP_GRANTED",
        resourceType: "SensitiveActionGrant",
        resourceId: id,
        summary: `Issued single-use step-up confirmation for ${params.action}.`,
        metadata: {
          action: params.action,
          ...(resourceKey ? { resourceKey } : {}),
        },
        request: params.request,
        success: true,
      },
      { tx, throwOnError: true }
    );
  });

  return {
    grantToken: `${id}.${secret}`,
    action: params.action,
    resourceKey,
    expiresAt,
  };
}

export async function consumeSensitiveActionGrant(params: {
  request: Request;
  session: AuthenticatedAdminSession;
  action: SensitiveActionType;
  resourceKey?: string | null;
  requireMfaEnrolled?: boolean;
  headerName?: string;
  tx?: Prisma.TransactionClient;
}): Promise<string> {
  const client = params.tx ?? db;
  const requireMfa = params.requireMfaEnrolled ?? true;
  const headerName = params.headerName ?? STEP_UP_TOKEN_HEADER;

  if (requireMfa) {
    const admin = await client.admin.findUnique({
      where: { id: params.session.adminId },
      select: { totpEnabled: true },
    });
    if (!admin?.totpEnabled) {
      await recordAuditEvent({
        adminId: params.session.adminId,
        action: "STEPUP_REJECTED",
        resourceType: "SensitiveActionGrant",
        summary: `Blocked ${params.action} because two-factor authentication is not enrolled.`,
        metadata: { action: params.action, reason: "mfa_not_enrolled" },
        request: params.request,
        success: false,
      });
      throw new StepUpRequiredError(
        "Enable two-factor authentication in the Security Center before performing this sensitive action.",
        "MFA_ENROLLMENT_REQUIRED",
        403
      );
    }
  }

  const rawHeader = params.request.headers.get(headerName)?.trim() || "";
  if (!rawHeader) {
    await recordAuditEvent({
      adminId: params.session.adminId,
      action: "STEPUP_REJECTED",
      resourceType: "SensitiveActionGrant",
      summary: `Blocked ${params.action}: missing step-up confirmation.`,
      metadata: { action: params.action, reason: "missing_header" },
      request: params.request,
      success: false,
    });
    throw new StepUpRequiredError(
      "Fresh identity confirmation is required before executing this sensitive action.",
      "STEPUP_REQUIRED",
      428
    );
  }

  const dotIdx = rawHeader.indexOf(".");
  if (dotIdx <= 0 || dotIdx === rawHeader.length - 1) {
    await recordAuditEvent({
      adminId: params.session.adminId,
      action: "STEPUP_REJECTED",
      resourceType: "SensitiveActionGrant",
      summary: `Blocked ${params.action}: malformed step-up confirmation.`,
      metadata: { action: params.action, reason: "malformed_grant" },
      request: params.request,
      success: false,
    });
    throw new StepUpRequiredError(
      "Invalid step-up confirmation format.",
      "STEPUP_INVALID",
      403
    );
  }

  const id = rawHeader.slice(0, dotIdx);
  const secret = rawHeader.slice(dotIdx + 1);
  const grantHash = hashOpaqueSecret("stepup-grant:v1", secret);
  const now = new Date();
  const expectedResourceKey = params.resourceKey?.trim() || null;

  const claimed = await client.sensitiveActionGrant.updateMany({
    where: {
      id,
      adminId: params.session.adminId,
      sessionId: params.session.sessionId,
      grantHash,
      action: params.action,
      resourceKey: expectedResourceKey,
      consumedAt: null,
      expiresAt: { gt: now },
      session: {
        revokedAt: null,
        expiresAt: { gt: now },
      },
    },
    data: { consumedAt: now },
  });

  if (claimed.count !== 1) {
    await recordAuditEvent({
      adminId: params.session.adminId,
      action: "STEPUP_REJECTED",
      resourceType: "SensitiveActionGrant",
      resourceId: id,
      summary: `Rejected step-up confirmation for ${params.action} (invalid, expired, consumed, or mismatched scope).`,
      metadata: { action: params.action, reason: "claim_failed" },
      request: params.request,
      success: false,
    });
    throw new StepUpRequiredError(
      "Step-up confirmation is expired, already used, or does not match this action or session.",
      "STEPUP_INVALID",
      403
    );
  }

  return id;
}

/**
 * Shared response mapper for CSRF (403), Step-Up (428/403), 2FA challenge (401),
 * and Authorization (401) failures across admin/auth routes.
 */
export function handleAdminSecurityError(error: unknown): NextResponse | null {
  if (isCsrfError(error)) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 403 }
    );
  }
  if (isStepUpError(error)) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof AuthChallengeError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }
  return null;
}
