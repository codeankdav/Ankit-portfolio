import { NextRequest, NextResponse } from "next/server";
import {
  clearAuthCookies,
  destroySession,
  getSession,
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { assertSameOriginRequest } from "@/lib/request-security";

export async function POST(request: NextRequest) {
  try {
    const activeSession = await getSession();
    if (activeSession) {
      await requireProtectedAdminMutation(request);
      await destroySession(request);
    } else {
      assertSameOriginRequest(request);
      await clearAuthCookies();
    }

    return NextResponse.json(
      {
        success: true,
        message: "Logged out",
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("ADMIN LOGOUT ERROR:", error);
    return NextResponse.json({ error: "Unable to log out." }, { status: 500 });
  }
}
