import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  handleAdminSecurityError,
  listAdminSessions,
  requireAdmin,
} from "@/lib/auth";
import { isTotpEncryptionKeyConfigured } from "@/lib/totp";

export async function GET() {
  try {
    const session = await requireAdmin();

    const [admin, remainingRecoveryCodes, sessions] = await Promise.all([
      db.admin.findUnique({
        where: { id: session.adminId },
        select: {
          id: true,
          email: true,
          totpEnabled: true,
          totpPendingMode: true,
          totpPendingExpiresAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      db.recoveryCode.count({
        where: {
          adminId: session.adminId,
          usedAt: null,
        },
      }),
      listAdminSessions(session.adminId, session.sessionId),
    ]);

    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const now = new Date();
    const pendingSetupActive = Boolean(
      admin.totpPendingExpiresAt && admin.totpPendingExpiresAt > now
    );

    return NextResponse.json(
      {
        account: {
          id: admin.id,
          email: admin.email,
          totpEnabled: admin.totpEnabled,
          updatedAt: admin.updatedAt.toISOString(),
          pendingSetupMode: pendingSetupActive ? admin.totpPendingMode : null,
          pendingSetupExpiresAt: pendingSetupActive
            ? admin.totpPendingExpiresAt?.toISOString() ?? null
            : null,
          remainingRecoveryCodes,
          restrictedOnboarding: !admin.totpEnabled,
        },
        configuration: {
          totpKeyConfigured: isTotpEncryptionKeyConfigured(),
          auditSaltConfigured:
            (process.env.AUDIT_LOG_SALT?.trim() || "").length >= 16,
        },
        sessions,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("Admin security GET error:", error);
    return NextResponse.json(
      { error: "Unable to load security status." },
      { status: 500 }
    );
  }
}
