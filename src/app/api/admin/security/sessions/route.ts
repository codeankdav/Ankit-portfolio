import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import {
  handleAdminSecurityError,
  listAdminSessions,
  requireAdmin,
} from "@/lib/auth";

export async function GET() {
  try {
    const session = await requireAdmin();
    const sessions = await listAdminSessions(session.adminId, session.sessionId);

    return NextResponse.json(
      { sessions },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("Admin sessions GET error:", error);
    return NextResponse.json(
      { error: "Unable to load active sessions." },
      { status: 500 }
    );
  }
}
