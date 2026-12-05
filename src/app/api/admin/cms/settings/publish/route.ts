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
  buildAdminSettingsDto,
  handleCmsApiError,
  parseValidatedCmsBody,
  recordPortfolioRevisionTx,
} from "@/lib/cms-service";
import { cmsSiteSettingsContentSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";
import { invalidatePublicCmsCache } from "@/lib/public-cms";

const publishSettingsBodySchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsedBody = await parseValidatedCmsBody(request, publishSettingsBodySchema, {
      session,
    });

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "CMS_SETTINGS_PUBLISH",
      resourceKey: null,
      requireMfaEnrolled: true,
    });

    const now = new Date();
    const published = await db.$transaction(async (tx) => {
      const existing = await tx.siteSettings.findUnique({
        where: { id: "primary" },
      });

      if (!existing) {
        throw new CmsValidationError(
          "Site settings are not initialized.",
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

      const validatedSnapshot = cmsSiteSettingsContentSchema.parse(existing.draftJson);

      const updatedRes = await tx.siteSettings.updateMany({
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

      const row = await tx.siteSettings.findUniqueOrThrow({
        where: { id: "primary" },
      });

      await recordPortfolioRevisionTx(tx, {
        entityType: "SETTINGS",
        entityId: "primary",
        changeType: "PUBLISHED",
        summary: `Published website settings snapshot (publishedVersion ${row.publishedVersion}).`,
        snapshotJson: validatedSnapshot,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_PUBLISHED",
          resourceType: "SiteSettings",
          resourceId: "primary",
          summary: `Published CMS website settings (publishedVersion ${row.publishedVersion}).`,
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
        settings: buildAdminSettingsDto(published),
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
