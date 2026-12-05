import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import {
  consumeSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import {
  CmsValidationError,
  VersionConflictError,
  buildAdminProfileDto,
  handleCmsApiError,
  parseValidatedCmsBody,
  recordPortfolioRevisionTx,
} from "@/lib/cms-service";
import { cmsProfileContentSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";
import { invalidatePublicCmsCache } from "@/lib/public-cms";

const publishProfileBodySchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsedBody = await parseValidatedCmsBody(request, publishProfileBodySchema, {
      session,
    });

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "CMS_PROFILE_PUBLISH",
      resourceKey: null,
      requireMfaEnrolled: true,
    });

    const now = new Date();
    const published = await db.$transaction(async (tx) => {
      const existing = await tx.portfolioProfile.findUnique({
        where: { id: "primary" },
      });

      if (!existing) {
        throw new CmsValidationError(
          "CMS profile is not initialized.",
          "CMS_UNINITIALIZED",
          404
        );
      }

      if (
        parsedBody.expectedDraftVersion !== undefined &&
        existing.draftVersion !== parsedBody.expectedDraftVersion
      ) {
        throw new VersionConflictError();
      }

      const validatedSnapshot = cmsProfileContentSchema.parse(existing.draftJson);

      const updatedRes = await tx.portfolioProfile.updateMany({
        where: {
          id: "primary",
          draftVersion: existing.draftVersion,
        },
        data: {
          publishedJson: validatedSnapshot,
          publishedVersion: { increment: 1 },
          isPublished: true,
          publishedAt: now,
          lastEditedById: session.adminId,
        },
      });

      if (updatedRes.count !== 1) {
        throw new VersionConflictError();
      }

      const row = await tx.portfolioProfile.findUniqueOrThrow({
        where: { id: "primary" },
      });

      await recordPortfolioRevisionTx(tx, {
        entityType: "PROFILE",
        entityId: "primary",
        changeType: "PUBLISHED",
        summary: `Published profile & homepage snapshot (publishedVersion ${row.publishedVersion}).`,
        snapshotJson: validatedSnapshot,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_PUBLISHED",
          resourceType: "PortfolioProfile",
          resourceId: "primary",
          summary: `Published CMS profile & homepage content (publishedVersion ${row.publishedVersion}).`,
          metadata: {
            draftVersion: row.draftVersion,
            publishedVersion: row.publishedVersion,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return row;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    invalidatePublicCmsCache();

    return NextResponse.json(
      {
        success: true,
        profile: buildAdminProfileDto(published),
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
