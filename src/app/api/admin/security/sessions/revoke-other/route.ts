import { NextRequest, NextResponse } from "next/server";
import {
  consumeSensitiveActionGrant,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
  revokeOtherSessions,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    await consumeSensitiveActionGrant({
      request,
      session,
      action: "SESSIONS_REVOKE_OTHER",
      resourceKey: null,
      requireMfaEnrolled: true,
    });
    const revokedCount = await revokeOtherSessions(
      session.adminId,
      session.sessionId,
      request
    );

    return NextResponse.json(
      {
        success: true,
        revokedCount,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("Revoke other sessions error:", error);
    return NextResponse.json(
      { error: "Unable to revoke other sessions." },
      { status: 500 }
    );
  }
}
