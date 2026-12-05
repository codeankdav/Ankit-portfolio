import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import {
  consumeSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { db } from "@/lib/db";
import {
  ResumeError,
  getAdminResumeOverview,
  handleResumeApiError,
  serializeResumeVersionDto,
} from "@/lib/resume-service";

type Context = {
  params: Promise<{ id: string }>;
};

const restoreVersionSchema = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

/**
 * Restores a historical resume version strictly into a NEW private DRAFT version.
 * Leaves the current active public /api/resume unchanged until explicitly published.
 */
export async function POST(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => ({}));
    const body = restoreVersionSchema.parse(rawBody ?? {});

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "RESUME_RESTORE",
      resourceKey: id,
      requireMfaEnrolled: true,
    });

    const restoredDraft = await db.$transaction(
      async (tx) => {
        const source = await tx.resumeVersion.findUnique({ where: { id } });
        if (!source) {
          throw new ResumeError("Source resume version not found.", "NOT_FOUND", 404);
        }

        if (
          body.expectedVersion !== undefined &&
          source.version !== body.expectedVersion
        ) {
          throw new ResumeError(
            "Source resume version changed before restore. Refresh and try again.",
            "VERSION_CONFLICT",
            409
          );
        }

        if (source.status === "DRAFT") {
          throw new ResumeError(
            "This resume version is already a draft.",
            "ALREADY_DRAFT",
            400
          );
        }

        const latest = await tx.resumeVersion.findFirst({
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true },
        });
        const nextNumber = (latest?.versionNumber ?? 0) + 1;

        const draft = await tx.resumeVersion.create({
          data: {
            versionNumber: nextNumber,
            url: source.url,
            filename: source.filename,
            sizeBytes: source.sizeBytes,
            checksumSha256: source.checksumSha256,
            mimeType: source.mimeType,
            status: "DRAFT",
            isActive: false,
            uploadedById: session.adminId,
            restoredFromId: source.id,
          },
        });

        await recordAuditEvent(
          {
            adminId: session.adminId,
            action: "RESUME_VERSION_RESTORED",
            resourceType: "ResumeVersion",
            resourceId: draft.id,
            summary: `Restored archived resume v${source.versionNumber} into new private draft v${draft.versionNumber} (${source.filename}).`,
            metadata: {
              sourceVersionId: source.id,
              sourceVersionNumber: source.versionNumber,
              draftVersionNumber: draft.versionNumber,
            },
            request,
            success: true,
          },
          { tx, throwOnError: true }
        );

        return draft;
      },
      { maxWait: 10000, timeout: 25000 }
    );

    const overview = await getAdminResumeOverview();
    return NextResponse.json(
      {
        success: true,
        restoredIntoDraft: true,
        publishedUnchanged: true,
        draftVersion: serializeResumeVersionDto(restoredDraft),
        ...overview,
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
