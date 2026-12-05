import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import {
  requireAdmin,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { db } from "@/lib/db";
import {
  ResumeError,
  computeSha256Hex,
  getAdminResumeOverview,
  handleResumeApiError,
  serializeResumeVersionDto,
} from "@/lib/resume-service";
import {
  deleteManagedBlobAssets,
  uploadPrivateBlobAsset,
  validateUploadFile,
} from "@/lib/storage";

export async function GET() {
  try {
    await requireAdmin();
    const overview = await getAdminResumeOverview();
    return NextResponse.json(
      { versions: overview.versions, overview },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}

/**
 * Uploads a new PDF strictly as a private DRAFT ResumeVersion.
 * Does not touch the active public /api/resume endpoint.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new ResumeError("Please select a valid PDF file.", "RESUME_FILE_REQUIRED", 400);
    }

    const validated = await validateUploadFile(file, "RESUME");
    const checksumSha256 = computeSha256Hex(validated.buffer);
    const uploaded = await uploadPrivateBlobAsset(validated, "RESUME");

    let createdVersion;
    try {
      createdVersion = await db.$transaction(
        async (tx) => {
          const latest = await tx.resumeVersion.findFirst({
            orderBy: { versionNumber: "desc" },
            select: { versionNumber: true },
          });
          const nextNumber = (latest?.versionNumber ?? 0) + 1;

          const rv = await tx.resumeVersion.create({
            data: {
              versionNumber: nextNumber,
              url: uploaded.assetRef,
              filename: validated.originalFilename,
              sizeBytes: validated.size,
              checksumSha256,
              mimeType: validated.mimeType,
              status: "DRAFT",
              isActive: false,
              uploadedById: session.adminId,
            },
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "RESUME_VERSION_DRAFT_UPLOADED",
              resourceType: "ResumeVersion",
              resourceId: rv.id,
              summary: `Uploaded private draft resume v${rv.versionNumber} (${rv.filename}, ${validated.size} bytes).`,
              metadata: {
                versionNumber: rv.versionNumber,
                filename: rv.filename,
                sizeBytes: validated.size,
                checksumPrefix: checksumSha256.slice(0, 12),
              },
              request,
              success: true,
            },
            { tx, throwOnError: true }
          );

          return rv;
        },
        { maxWait: 10000, timeout: 25000 }
      );
    } catch (dbError) {
      await deleteManagedBlobAssets(uploaded.assetRef).catch((cleanupErr) => {
        console.error("Failed to clean up orphan draft resume blob:", cleanupErr);
      });
      throw dbError;
    }

    return NextResponse.json(
      {
        version: serializeResumeVersionDto(createdVersion),
      },
      {
        status: 201,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}
