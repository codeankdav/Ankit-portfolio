import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { getTrustedClientIpHash } from "@/lib/request-security";

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|cookie|authorization|totp|recovery|csrf|nonce|hash|credential|signature|privatekey|otp|qr|grant/i;

type AuditDbClient = Prisma.TransactionClient | PrismaClient;

export type SecurityAuditAction =
  | "AUTH_LOGIN_SUCCESS"
  | "AUTH_LOGIN_FAILURE"
  | "AUTH_2FA_CHALLENGE_ISSUED"
  | "AUTH_2FA_VERIFY_SUCCESS"
  | "AUTH_2FA_VERIFY_FAILURE"
  | "AUTH_OTP_REPLAY_BLOCKED"
  | "AUTH_RECOVERY_USED"
  | "AUTH_RATE_LIMITED"
  | "AUTH_LOGOUT"
  | "AUTH_UNAUTHORIZED_ATTEMPT"
  | "AUTH_CSRF_BLOCKED"
  | "MFA_ENROLL_STARTED"
  | "MFA_ENROLL_COMPLETED"
  | "MFA_REPLACED"
  | "MFA_DISABLED"
  | "RECOVERY_CODES_REGENERATED"
  | "STEPUP_GRANTED"
  | "STEPUP_REJECTED"
  | "PASSWORD_CHANGED"
  | "SESSION_REVOKE"
  | "SESSION_REVOKE_OTHERS"
  | "SESSION_REVOKE_ALL"
  | "PROJECT_CREATED"
  | "PROJECT_UPDATED"
  | "PROJECT_DELETED"
  | "ACHIEVEMENT_CREATED"
  | "ACHIEVEMENT_UPDATED"
  | "ACHIEVEMENT_DELETED"
  | "MESSAGE_UPDATED"
  | "MESSAGE_DELETED"
  | "MEDIA_UPLOADED"
  | "RESUME_REPLACED"
  | "RESUME_VERSION_DRAFT_UPLOADED"
  | "RESUME_VERSION_PUBLISHED"
  | "RESUME_VERSION_RESTORED"
  | "RESUME_DRAFT_DELETED"
  | "CMS_DRAFT_CREATED"
  | "CMS_DRAFT_UPDATED"
  | "CMS_PUBLISHED"
  | "CMS_UNPUBLISHED"
  | "CMS_REVISION_RESTORED"
  | "CMS_PROTECTED_FIELD_BLOCKED"
  | "CMS_SKILL_CHANGED"
  | "CMS_EDUCATION_CHANGED"
  | "CMS_EXPERIENCE_CHANGED"
  | "CMS_PHOTO_UPDATED"
  | "CMS_SETTINGS_UPDATED"
  | "CMS_INITIAL_MIGRATION";

/**
 * Strips any secret-like keys and bounds metadata values before persisting AuditLog rows.
 */
export function sanitizeAuditMetadata(
  raw?: Record<string, unknown> | null
): Prisma.InputJsonObject | undefined {
  if (!raw) return undefined;

  const cleaned: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!key || SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (val === undefined) continue;

    if (typeof val === "string") {
      cleaned[key] = val.slice(0, 160);
    } else if (typeof val === "number" || typeof val === "boolean" || val === null) {
      cleaned[key] = val;
    } else if (Array.isArray(val)) {
      cleaned[key] = val
        .slice(0, 15)
        .filter((item): item is string | number | boolean =>
          typeof item === "string" || typeof item === "number" || typeof item === "boolean"
        )
        .map((item) => (typeof item === "string" ? item.slice(0, 60) : item));
    }
  }

  return Object.keys(cleaned).length > 0 ? (cleaned as Prisma.InputJsonObject) : undefined;
}

export async function recordAuditEvent(
  params: {
    adminId?: string | null;
    action: SecurityAuditAction | string;
    resourceType?: string | null;
    resourceId?: string | null;
    summary: string;
    metadata?: Record<string, unknown> | null;
    request?: Request | null;
    success?: boolean;
  },
  opts?: {
    tx?: AuditDbClient;
    throwOnError?: boolean;
  }
): Promise<void> {
  const client: AuditDbClient = opts?.tx ?? db;
  const safeMetadata = sanitizeAuditMetadata(params.metadata);

  try {
    await client.auditLog.create({
      data: {
        adminId: params.adminId ?? null,
        action: params.action,
        resourceType: params.resourceType ?? null,
        resourceId: params.resourceId ?? null,
        summary: params.summary.slice(0, 280),
        ...(safeMetadata !== undefined ? { metadata: safeMetadata } : {}),
        ipHash: getTrustedClientIpHash(params.request),
        success: params.success ?? true,
      },
    });
  } catch (err) {
    if (opts?.throwOnError) {
      throw err;
    }
    console.warn("[audit] Non-blocking audit record write failed:", err);
  }
}
