import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import {
  STEP_UP_SETTINGS_HEADER,
  consumeSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import {
  handleCmsApiError,
  parseValidatedCmsBody,
  publishCollectionEntitySetTx,
  recordPortfolioRevisionTx,
} from "@/lib/cms-service";
import {
  cmsProfileContentSchema,
  cmsSiteSettingsContentSchema,
} from "@/lib/cms-validators";
import { db } from "@/lib/db";
import { invalidatePublicCmsCache } from "@/lib/public-cms";

const publishBodySchema = z
  .object({
    scope: z.enum(["collections", "all"]).default("collections"),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const parsed = await parseValidatedCmsBody(request, publishBodySchema, {
      session,
    });

    const now = new Date();
    const summary = await db.$transaction(async (tx) => {
      if (parsed.scope === "all") {
        await consumeSensitiveActionGrant({
          request,
          session,
          action: "CMS_PROFILE_PUBLISH",
          resourceKey: null,
          requireMfaEnrolled: true,
          tx,
        });
        await consumeSensitiveActionGrant({
          request,
          session,
          action: "CMS_SETTINGS_PUBLISH",
          resourceKey: null,
          requireMfaEnrolled: true,
          headerName: STEP_UP_SETTINGS_HEADER,
          tx,
        });
      }

      const { snapshots: collectionSnapshots, ...collectionCounts } =
        await publishCollectionEntitySetTx(tx, now);

      let profilePublishedVersion: number | null = null;
      let settingsPublishedVersion: number | null = null;

      if (parsed.scope === "all") {
        const [prof, sets] = await Promise.all([
          tx.portfolioProfile.findUnique({ where: { id: "primary" } }),
          tx.siteSettings.findUnique({ where: { id: "primary" } }),
        ]);

        const [updatedProf, updatedSets] = await Promise.all([
          prof
            ? tx.portfolioProfile.update({
                where: { id: "primary" },
                data: {
                  publishedJson: cmsProfileContentSchema.parse(prof.draftJson),
                  publishedVersion: { increment: 1 },
                  isPublished: true,
                  publishedAt: now,
                  lastEditedById: session.adminId,
                },
              })
            : Promise.resolve(null),
          sets
            ? tx.siteSettings.update({
                where: { id: "primary" },
                data: {
                  publishedJson: cmsSiteSettingsContentSchema.parse(sets.draftJson),
                  publishedVersion: { increment: 1 },
                  isPublished: true,
                  publishedAt: now,
                  lastEditedById: session.adminId,
                },
              })
            : Promise.resolve(null),
        ]);

        profilePublishedVersion = updatedProf?.publishedVersion ?? null;
        settingsPublishedVersion = updatedSets?.publishedVersion ?? null;
      }

      await recordPortfolioRevisionTx(tx, {
        entityType: "FULL_SNAPSHOT",
        entityId: "primary",
        changeType: "PUBLISHED",
        summary: `Published CMS ${parsed.scope} (${collectionCounts.publishedCategories} categories, ${collectionCounts.publishedSkills} skills, ${collectionCounts.publishedEducation} education, ${collectionCounts.publishedExperience} experience).`,
        snapshotJson: {
          scope: parsed.scope,
          ...collectionCounts,
          profilePublishedVersion,
          settingsPublishedVersion,
          skills: collectionSnapshots.skills,
          education: collectionSnapshots.education,
          experience: collectionSnapshots.experience,
        },
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_PUBLISHED",
          resourceType: "PortfolioCms",
          resourceId: "primary",
          summary: `Published CMS scope "${parsed.scope}" to public portfolio.`,
          metadata: {
            scope: parsed.scope,
            ...collectionCounts,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return {
        scope: parsed.scope,
        ...collectionCounts,
        profilePublishedVersion,
        settingsPublishedVersion,
      };
    },
    { maxWait: 10000, timeout: 25000 }
  );

    invalidatePublicCmsCache();

    return NextResponse.json(
      {
        success: true,
        ...summary,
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
