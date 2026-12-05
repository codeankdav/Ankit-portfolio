import { Prisma } from "@prisma/client";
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

const publishVersionSchema = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

/**
 * Atomically publishes a DRAFT resume version as the single active public resume.
 * Previous active versions are archived in place and their Blob files are never deleted.
 */
export async function POST(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => ({}));
    const body = publishVersionSchema.parse(rawBody ?? {});

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "RESUME_PUBLISH",
      resourceKey: id,
      requireMfaEnrolled: true,
    });

    const now = new Date();
    const publishedVersion = await db.$transaction(
      async (tx) => {
        const target = await tx.resumeVersion.findUnique({ where: { id } });
        if (!target) {
          throw new ResumeError("Resume version not found.", "NOT_FOUND", 404);
        }

        if (
          body.expectedVersion !== undefined &&
          target.version !== body.expectedVersion
        ) {
          throw new ResumeError(
            "Resume version changed before publication. Refresh and try again.",
            "VERSION_CONFLICT",
            409
          );
        }

        if (target.status !== "DRAFT" || target.isActive) {
          throw new ResumeError(
            "Only draft resume versions can be published cleanly. Restore an archived version to draft first.",
            "VERSION_CONFLICT",
            409
          );
        }

        const previousActive = await tx.resumeVersion.findMany({
          where: { isActive: true, id: { not: target.id } },
          select: { id: true, versionNumber: true },
        });

        if (previousActive.length > 0) {
          await tx.resumeVersion.updateMany({
            where: { id: { in: previousActive.map((p) => p.id) }, isActive: true },
            data: {
              isActive: false,
              status: "ARCHIVED",
              archivedAt: now,
              version: { increment: 1 },
            },
          });
        }

        const promotedRes = await tx.resumeVersion.updateMany({
          where: {
            id: target.id,
            status: "DRAFT",
            isActive: false,
            version: target.version,
          },
          data: {
            status: "ACTIVE",
            isActive: true,
            publishedAt: now,
            publishedById: session.adminId,
            archivedAt: null,
            version: { increment: 1 },
          },
        });

        if (promotedRes.count !== 1) {
          throw new ResumeError(
            "Concurrent resume publication detected. Refresh and try again.",
            "VERSION_CONFLICT",
            409
          );
        }

        const promoted = await tx.resumeVersion.findUniqueOrThrow({
          where: { id: target.id },
        });

        const existingPublicResume = await tx.resume.findFirst({
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });

        if (existingPublicResume) {
          await tx.resume.update({
            where: { id: existingPublicResume.id },
            data: {
              url: promoted.url,
              filename: promoted.filename,
              activeVersionId: promoted.id,
            },
          });
        } else {
          await tx.resume.create({
            data: {
              url: promoted.url,
              filename: promoted.filename,
              activeVersionId: promoted.id,
            },
          });
        }

        await recordAuditEvent(
          {
            adminId: session.adminId,
            action: "RESUME_VERSION_PUBLISHED",
            resourceType: "ResumeVersion",
            resourceId: promoted.id,
            summary: `Published resume v${promoted.versionNumber} (${promoted.filename}) as active public resume.`,
            metadata: {
              versionNumber: promoted.versionNumber,
              archivedCount: previousActive.length,
              checksumPrefix: promoted.checksumSha256?.slice(0, 12) ?? null,
            },
            request,
            success: true,
          },
          { tx, throwOnError: true }
        );

        return promoted;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10000,
        timeout: 25000,
      }
    );

    const overview = await getAdminResumeOverview();
    return NextResponse.json(
      {
        success: true,
        publishedVersion: serializeResumeVersionDto(publishedVersion),
        ...overview,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}
