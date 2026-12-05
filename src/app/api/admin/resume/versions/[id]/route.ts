import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import { db } from "@/lib/db";
import { ResumeError, handleResumeApiError } from "@/lib/resume-service";
import { deleteManagedBlobAssets } from "@/lib/storage";

type Context = {
  params: Promise<{ id: string }>;
};

/**
 * Only unpublished DRAFT resume versions may be discarded.
 * Active and archived versions (and their Blob assets) are never automatically deleted.
 */
export async function DELETE(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const deleted = await db.$transaction(
      async (tx) => {
        const target = await tx.resumeVersion.findUnique({ where: { id } });
        if (!target) {
          throw new ResumeError("Resume version not found.", "NOT_FOUND", 404);
        }
        if (target.isActive || target.status !== "DRAFT") {
          throw new ResumeError(
            "Only unpublished draft resume versions can be discarded; active and archived versions are retained.",
            "RESUME_VERSION_PROTECTED",
            400
          );
        }

        const otherRefs = await tx.resumeVersion.count({
          where: { id: { not: target.id }, url: target.url },
        });
        const activeResumeRefs = await tx.resume.count({
          where: { url: target.url },
        });

        await tx.resumeVersion.delete({ where: { id: target.id } });

        await recordAuditEvent(
          {
            adminId: session.adminId,
            action: "RESUME_DRAFT_DELETED",
            resourceType: "ResumeVersion",
            resourceId: target.id,
            summary: `Discarded unpublished draft resume v${target.versionNumber} (${target.filename}).`,
            metadata: {
              versionNumber: target.versionNumber,
              sharedAssetPreserved: otherRefs + activeResumeRefs > 0,
            },
            request,
            success: true,
          },
          { tx, throwOnError: true }
        );

        return {
          url: target.url,
          canDeleteBlob: otherRefs === 0 && activeResumeRefs === 0,
        };
      },
      { maxWait: 10000, timeout: 25000 }
    );

    if (deleted.canDeleteBlob) {
      await deleteManagedBlobAssets(deleted.url).catch((err) => {
        console.warn("Draft resume Blob cleanup warning:", err);
      });
    }

    return NextResponse.json(
      { success: true },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}
