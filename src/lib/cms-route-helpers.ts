import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import { CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION } from "@/lib/cms-identity";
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
import {
  deleteUnusedScopedAssets,
  resolveVerifiedProfilePhoto,
} from "@/lib/media-cleanup";
import { PROFILE_MEDIA_PREFIXES } from "@/lib/storage";

export async function handleProfileDraftPatch(
  request: NextRequest,
  patchSchema: z.ZodType<{ expectedDraftVersion: number } & Record<string, unknown>>
) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const body = await parseValidatedCmsBody(request, patchSchema, { session });
    const { expectedDraftVersion, ...updates } = body;

    let resolvedPhotoRef: string | null | undefined = undefined;
    if ("profilePhotoRef" in updates) {
      const rawRef = updates.profilePhotoRef as string | null | undefined;
      resolvedPhotoRef = await resolveVerifiedProfilePhoto(rawRef);
    }

    let previousPhotoRef: string | null = null;
    const result = await db.$transaction(async (tx) => {
      const existing = await tx.portfolioProfile.findUnique({
        where: { id: "primary" },
      });

      if (!existing) {
        throw new CmsValidationError(
          "CMS profile is not initialized. Run initial migration first.",
          "CMS_UNINITIALIZED",
          404
        );
      }

      if (existing.draftVersion !== expectedDraftVersion) {
        throw new VersionConflictError();
      }

      const currentDraft = cmsProfileContentSchema.parse(existing.draftJson);
      previousPhotoRef = currentDraft.profilePhotoRef;

      const nextDraft = cmsProfileContentSchema.parse({
        ...currentDraft,
        ...updates,
        ...(resolvedPhotoRef !== undefined
          ? { profilePhotoRef: resolvedPhotoRef }
          : {}),
      });

      const updatedCount = await tx.portfolioProfile.updateMany({
        where: {
          id: "primary",
          draftVersion: expectedDraftVersion,
        },
        data: {
          draftJson: nextDraft,
          draftVersion: { increment: 1 },
          lastEditedById: session.adminId,
        },
      });

      if (updatedCount.count !== 1) {
        throw new VersionConflictError();
      }

      const updated = await tx.portfolioProfile.findUniqueOrThrow({
        where: { id: "primary" },
      });

      const changedKeys = Object.keys(updates).filter((k) => k !== "expectedDraftVersion");
      await recordPortfolioRevisionTx(tx, {
        entityType: "PROFILE",
        entityId: "primary",
        changeType: "DRAFT_SAVED",
        summary: `Saved draft profile fields (${changedKeys.join(", ")}) -> v${updated.draftVersion}.`,
        snapshotJson: nextDraft,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action:
            resolvedPhotoRef !== undefined ? "CMS_PHOTO_UPDATED" : "CMS_DRAFT_UPDATED",
          resourceType: "PortfolioProfile",
          resourceId: "primary",
          summary: `Updated CMS profile draft (${changedKeys.join(", ")}) to draftVersion ${updated.draftVersion}.`,
          metadata: {
            fieldsUpdated: changedKeys,
            draftVersion: updated.draftVersion,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return updated;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    if (
      resolvedPhotoRef !== undefined &&
      previousPhotoRef &&
      previousPhotoRef !== resolvedPhotoRef
    ) {
      await deleteUnusedScopedAssets([previousPhotoRef], PROFILE_MEDIA_PREFIXES);
    }

    return NextResponse.json(
      {
        profile: buildAdminProfileDto(result),
        unsupportedControls: CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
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
