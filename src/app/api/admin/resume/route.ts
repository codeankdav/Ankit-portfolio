import { NextRequest, NextResponse } from "next/server";
import {
  consumeSensitiveActionGrant,
  requireAdmin,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import {
  getAdminResumeOverview,
  handleResumeApiError,
} from "@/lib/resume-service";
import { validateUploadFile } from "@/lib/storage";

export async function GET() {
  try {
    await requireAdmin();
    const overview = await getAdminResumeOverview();
    return NextResponse.json(overview, {
      status: 200,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    return handleResumeApiError(error);
  }
}

/**
 * Legacy direct active-resume replacement path is intentionally disabled in
 * favor of private draft upload -> step-up publish workflow.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    await consumeSensitiveActionGrant({
      request,
      session,
      action: "RESUME_REPLACE",
      resourceKey: null,
      requireMfaEnrolled: true,
    });

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a PDF file." },
        { status: 400 }
      );
    }

    await validateUploadFile(file, "RESUME");

    await recordAuditEvent({
      adminId: session.adminId,
      action: "STEPUP_REJECTED",
      resourceType: "Resume",
      summary:
        "Blocked legacy direct resume replacement request; versioned draft->publish workflow required.",
      request,
      success: false,
    });

    return NextResponse.json(
      {
        error:
          "Direct resume replacement is disabled. Upload PDFs as private drafts via /api/admin/resume/versions and publish with step-up verification.",
        code: "LEGACY_RESUME_REPLACE_DISABLED",
      },
      {
        status: 410,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}
