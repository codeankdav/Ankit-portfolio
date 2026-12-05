import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminSecurityError,
  requireProtectedAdminMutation,
  revokeSingleSession,
} from "@/lib/auth";

type Context = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const result = await revokeSingleSession(
      session.adminId,
      id,
      session.sessionId,
      request
    );

    if (!result.found) {
      return NextResponse.json(
        { error: "Session not found or already revoked." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        revokedCurrent: result.revokedCurrent,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("Revoke single session error:", error);
    return NextResponse.json(
      { error: "Unable to revoke session." },
      { status: 500 }
    );
  }
}
