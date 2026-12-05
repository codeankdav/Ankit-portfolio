import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import {
  consumeSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import {
  handleCmsApiError,
  parseValidatedCmsBody,
  recordPortfolioRevisionTx,
} from "@/lib/cms-service";
import { db } from "@/lib/db";
import { invalidatePublicCmsCache } from "@/lib/public-cms";

const unpublishSchema = z
  .object({
    target: z.enum(["profile", "settings", "collections", "all"]).default("profile"),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsed = await parseValidatedCmsBody(request, unpublishSchema, {
      session,
    });

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "CMS_UNPUBLISH",
      resourceKey: parsed.target,
      requireMfaEnrolled: true,
    });

    await db.$transaction(async (tx) => {
      if (parsed.target === "profile" || parsed.target === "all") {
        await tx.portfolioProfile.updateMany({
          where: { id: "primary" },
          data: {
            isPublished: false,
            publishedJson: Prisma.JsonNull,
            lastEditedById: session.adminId,
          },
        });
      }

      if (parsed.target === "settings" || parsed.target === "all") {
        await tx.siteSettings.updateMany({
          where: { id: "primary" },
          data: {
            isPublished: false,
            publishedJson: Prisma.JsonNull,
            lastEditedById: session.adminId,
          },
        });
      }

      if (parsed.target === "collections" || parsed.target === "all") {
        await tx.skillItem.updateMany({
          data: { isPublished: false, publishedSnapshot: Prisma.JsonNull },
        });
        await tx.skillCategory.updateMany({
          data: { isPublished: false, publishedSnapshot: Prisma.JsonNull },
        });
        await tx.education.updateMany({
          data: { isPublished: false, publishedSnapshot: Prisma.JsonNull },
        });
        await tx.experienceEntry.updateMany({
          data: { isPublished: false, publishedSnapshot: Prisma.JsonNull },
        });
      }

      await recordPortfolioRevisionTx(tx, {
        entityType:
          parsed.target === "profile"
            ? "PROFILE"
            : parsed.target === "settings"
            ? "SETTINGS"
            : "FULL_SNAPSHOT",
        entityId: "primary",
        changeType: "UNPUBLISHED",
        summary: `Unpublished CMS target "${parsed.target}" while preserving draft records.`,
        snapshotJson: { target: parsed.target },
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_UNPUBLISHED",
          resourceType: "PortfolioCms",
          resourceId: "primary",
          summary: `Unpublished CMS target "${parsed.target}" from public API while preserving drafts.`,
          metadata: { target: parsed.target },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );
    },
    { maxWait: 10000, timeout: 20000 }
    );

    invalidatePublicCmsCache();

    return NextResponse.json(
      {
        success: true,
        unpublishedTarget: parsed.target,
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
