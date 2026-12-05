import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import {
  consumeSensitiveActionGrant,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { assertNoProtectedOrReservedFields } from "@/lib/cms-identity";
import {
  CmsValidationError,
  VersionConflictError,
  buildAdminProfileDto,
  buildAdminSettingsDto,
  captureCollectionDraftSnapshotTx,
  getCollectionVersionSumsTx,
  handleCmsApiError,
  recordPortfolioRevisionTx,
  restoreEducationCollectionToDraftTx,
  restoreExperienceCollectionToDraftTx,
  restoreSkillsCollectionToDraftTx,
} from "@/lib/cms-service";
import {
  cmsProfileContentSchema,
  cmsRevisionRestoreBodySchema,
  cmsSiteSettingsContentSchema,
  educationCollectionSnapshotSchema,
  experienceCollectionSnapshotSchema,
  fullCmsCollectionSnapshotSchema,
  skillsCollectionSnapshotSchema,
} from "@/lib/cms-validators";
import { db } from "@/lib/db";

type Context = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => ({}));
    const body = cmsRevisionRestoreBodySchema.parse(rawBody ?? {});

    await consumeSensitiveActionGrant({
      request,
      session,
      action: "CMS_REVISION_RESTORE",
      resourceKey: id,
      requireMfaEnrolled: true,
    });

    const revision = await db.portfolioRevision.findUnique({
      where: { id },
    });

    if (!revision) {
      throw new CmsValidationError("Revision not found.", "NOT_FOUND", 404);
    }

    if (revision.entityType === "PROFILE") {
      assertNoProtectedOrReservedFields(revision.snapshotJson);
      const validDraft = cmsProfileContentSchema.parse(revision.snapshotJson);
      const updatedProfile = await db.$transaction(
        async (tx) => {
          const current = await tx.portfolioProfile.findUnique({
            where: { id: "primary" },
            select: { draftVersion: true },
          });
          if (!current) {
            throw new CmsValidationError("Profile is not initialized.", "CMS_UNINITIALIZED", 404);
          }
          if (
            body.expectedDraftVersion !== undefined &&
            current.draftVersion !== body.expectedDraftVersion
          ) {
            throw new VersionConflictError();
          }

          const updRes = await tx.portfolioProfile.updateMany({
            where: { id: "primary", draftVersion: current.draftVersion },
            data: {
              draftJson: validDraft,
              draftVersion: { increment: 1 },
              lastEditedById: session.adminId,
            },
          });
          if (updRes.count !== 1) {
            throw new VersionConflictError();
          }

          const updated = await tx.portfolioProfile.findUniqueOrThrow({
            where: { id: "primary" },
          });

          await recordPortfolioRevisionTx(tx, {
            entityType: "PROFILE",
            entityId: "primary",
            changeType: "RESTORED",
            summary: `Restored profile revision #${revision.revisionNumber} into draft (v${updated.draftVersion}).`,
            snapshotJson: validDraft,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored profile revision #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: revision.entityType,
                restoredRevisionNumber: revision.revisionNumber,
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

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "PROFILE",
          profile: buildAdminProfileDto(updatedProfile),
        },
        {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    if (revision.entityType === "SETTINGS") {
      assertNoProtectedOrReservedFields(revision.snapshotJson);
      const validSettings = cmsSiteSettingsContentSchema.parse(revision.snapshotJson);
      const updatedSettings = await db.$transaction(
        async (tx) => {
          const current = await tx.siteSettings.findUnique({
            where: { id: "primary" },
            select: { draftVersion: true },
          });
          if (!current) {
            throw new CmsValidationError("Settings are not initialized.", "CMS_UNINITIALIZED", 404);
          }
          if (
            body.expectedDraftVersion !== undefined &&
            current.draftVersion !== body.expectedDraftVersion
          ) {
            throw new VersionConflictError();
          }

          const updRes = await tx.siteSettings.updateMany({
            where: { id: "primary", draftVersion: current.draftVersion },
            data: {
              draftJson: validSettings,
              draftVersion: { increment: 1 },
              lastEditedById: session.adminId,
            },
          });
          if (updRes.count !== 1) {
            throw new VersionConflictError();
          }

          const updated = await tx.siteSettings.findUniqueOrThrow({
            where: { id: "primary" },
          });

          await recordPortfolioRevisionTx(tx, {
            entityType: "SETTINGS",
            entityId: "primary",
            changeType: "RESTORED",
            summary: `Restored settings revision #${revision.revisionNumber} into draft (v${updated.draftVersion}).`,
            snapshotJson: validSettings,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored settings revision #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: revision.entityType,
                restoredRevisionNumber: revision.revisionNumber,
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

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "SETTINGS",
          settings: buildAdminSettingsDto(updatedSettings),
        },
        {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    if (revision.entityType === "SKILLS") {
      assertNoProtectedOrReservedFields(revision.snapshotJson, { allowSkillNameField: true });
      const validSkills = skillsCollectionSnapshotSchema.parse(revision.snapshotJson);
      const outcome = await db.$transaction(
        async (tx) => {
          const sums = await getCollectionVersionSumsTx(tx);
          if (
            body.expectedCollectionVersionSum !== undefined &&
            sums.skillsVersionSum !== body.expectedCollectionVersionSum
          ) {
            throw new VersionConflictError();
          }

          const stats = await restoreSkillsCollectionToDraftTx(tx, validSkills);
          await captureCollectionDraftSnapshotTx(tx, {
            entityType: "SKILLS",
            changeType: "RESTORED",
            summary: `Restored skills revision #${revision.revisionNumber} (${stats.restoredCategories} categories, ${stats.restoredItems} skills) into draft.`,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored skills revision #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: "SKILLS",
                restoredRevisionNumber: revision.revisionNumber,
                ...stats,
              },
              request,
              success: true,
            },
            { tx, throwOnError: true }
          );

          return stats;
        },
        { maxWait: 10000, timeout: 25000 }
      );

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "SKILLS",
          ...outcome,
        },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    if (revision.entityType === "EDUCATION") {
      assertNoProtectedOrReservedFields(revision.snapshotJson);
      const validEdu = educationCollectionSnapshotSchema.parse(revision.snapshotJson);
      const outcome = await db.$transaction(
        async (tx) => {
          const sums = await getCollectionVersionSumsTx(tx);
          if (
            body.expectedCollectionVersionSum !== undefined &&
            sums.educationVersionSum !== body.expectedCollectionVersionSum
          ) {
            throw new VersionConflictError();
          }

          const stats = await restoreEducationCollectionToDraftTx(tx, validEdu);
          await captureCollectionDraftSnapshotTx(tx, {
            entityType: "EDUCATION",
            changeType: "RESTORED",
            summary: `Restored education revision #${revision.revisionNumber} (${stats.restoredEntries} entries) into draft.`,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored education revision #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: "EDUCATION",
                restoredRevisionNumber: revision.revisionNumber,
                ...stats,
              },
              request,
              success: true,
            },
            { tx, throwOnError: true }
          );

          return stats;
        },
        { maxWait: 10000, timeout: 25000 }
      );

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "EDUCATION",
          ...outcome,
        },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    if (revision.entityType === "EXPERIENCE") {
      assertNoProtectedOrReservedFields(revision.snapshotJson, {
        allowExperienceRoleField: true,
      });
      const validExp = experienceCollectionSnapshotSchema.parse(revision.snapshotJson);
      const outcome = await db.$transaction(
        async (tx) => {
          const sums = await getCollectionVersionSumsTx(tx);
          if (
            body.expectedCollectionVersionSum !== undefined &&
            sums.experienceVersionSum !== body.expectedCollectionVersionSum
          ) {
            throw new VersionConflictError();
          }

          const stats = await restoreExperienceCollectionToDraftTx(tx, validExp);
          await captureCollectionDraftSnapshotTx(tx, {
            entityType: "EXPERIENCE",
            changeType: "RESTORED",
            summary: `Restored experience revision #${revision.revisionNumber} (${stats.restoredEntries} entries) into draft.`,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored experience revision #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: "EXPERIENCE",
                restoredRevisionNumber: revision.revisionNumber,
                ...stats,
              },
              request,
              success: true,
            },
            { tx, throwOnError: true }
          );

          return stats;
        },
        { maxWait: 10000, timeout: 25000 }
      );

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "EXPERIENCE",
          ...outcome,
        },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    if (revision.entityType === "FULL_SNAPSHOT") {
      assertNoProtectedOrReservedFields(revision.snapshotJson, {
        allowSkillNameField: true,
        allowExperienceRoleField: true,
      });
      const parsedFull = fullCmsCollectionSnapshotSchema.parse(revision.snapshotJson);
      if (!parsedFull.skills && !parsedFull.education && !parsedFull.experience) {
        throw new CmsValidationError(
          "This legacy full-publish summary does not contain collection snapshots to restore.",
          "UNSUPPORTED_REVISION_RESTORE",
          400
        );
      }

      const outcome = await db.$transaction(
        async (tx) => {
          const sums = await getCollectionVersionSumsTx(tx);
          const fullSum =
            sums.skillsVersionSum + sums.educationVersionSum + sums.experienceVersionSum;
          if (
            body.expectedCollectionVersionSum !== undefined &&
            fullSum !== body.expectedCollectionVersionSum
          ) {
            throw new VersionConflictError();
          }

          const details: Record<string, unknown> = {};
          if (parsedFull.skills) {
            details.skills = await restoreSkillsCollectionToDraftTx(tx, parsedFull.skills);
          }
          if (parsedFull.education) {
            details.education = await restoreEducationCollectionToDraftTx(
              tx,
              parsedFull.education
            );
          }
          if (parsedFull.experience) {
            details.experience = await restoreExperienceCollectionToDraftTx(
              tx,
              parsedFull.experience
            );
          }

          await recordPortfolioRevisionTx(tx, {
            entityType: "FULL_SNAPSHOT",
            entityId: "primary",
            changeType: "RESTORED",
            summary: `Restored full collection snapshot #${revision.revisionNumber} into draft only.`,
            snapshotJson: parsedFull as unknown as Prisma.InputJsonValue,
            createdById: session.adminId,
          });

          await recordAuditEvent(
            {
              adminId: session.adminId,
              action: "CMS_REVISION_RESTORED",
              resourceType: "PortfolioRevision",
              resourceId: revision.id,
              summary: `Restored full collection snapshot #${revision.revisionNumber} into draft without publishing.`,
              metadata: {
                entityType: "FULL_SNAPSHOT",
                restoredRevisionNumber: revision.revisionNumber,
              },
              request,
              success: true,
            },
            { tx, throwOnError: true }
          );

          return details;
        },
        { maxWait: 10000, timeout: 25000 }
      );

      return NextResponse.json(
        {
          success: true,
          restoredIntoDraft: true,
          publishedUnchanged: true,
          entityType: "FULL_SNAPSHOT",
          ...outcome,
        },
        { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    throw new CmsValidationError(
      `Revisions of type "${revision.entityType}" cannot be restored automatically into draft.`,
      "UNSUPPORTED_REVISION_RESTORE",
      400
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
