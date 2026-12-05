import { NextRequest, NextResponse } from "next/server";
import {
  consumeSensitiveActionGrant,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
  revokeAllSessions,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    await consumeSensitiveActionGrant({
      request,
      session,
      action: "SESSIONS_REVOKE_ALL",
      resourceKey: null,
      requireMfaEnrolled: true,
    });
    const revokedCount = await revokeAllSessions(session.adminId, request);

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

    console.error("Revoke all sessions error:", error);
    return NextResponse.json(
      { error: "Unable to revoke all sessions." },
      { status: 500 }
    );
  }
}
