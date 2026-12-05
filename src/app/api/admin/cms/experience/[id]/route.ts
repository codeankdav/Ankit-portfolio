import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import {
  CmsValidationError,
  VersionConflictError,
  captureCollectionDraftSnapshotTx,
  handleCmsApiError,
  parseValidatedCmsBody,
} from "@/lib/cms-service";
import { experiencePatchSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;
    const data = await parseValidatedCmsBody(request, experiencePatchSchema, {
      session,
      allowExperienceRoleField: true,
    });
    const { expectedVersion, ...updates } = data;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.experienceEntry.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Experience entry not found.", "NOT_FOUND", 404);
      }

      const res = await tx.experienceEntry.updateMany({
        where: { id, version: expectedVersion, deletedInDraft: false },
        data: {
          ...updates,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw new VersionConflictError();
      }

      const row = await tx.experienceEntry.findUniqueOrThrow({ where: { id } });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "EXPERIENCE",
        changeType: "DRAFT_SAVED",
        summary: `Updated draft experience "${row.role}" (v${row.version}).`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_EXPERIENCE_CHANGED",
          resourceType: "ExperienceEntry",
          resourceId: id,
          summary: `Updated draft experience "${row.role}" to v${row.version}.`,
          metadata: { employmentType: row.employmentType, version: row.version },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return row;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      { entry: updated },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;

    const outcome = await db.$transaction(async (tx) => {
      const existing = await tx.experienceEntry.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Experience entry not found.", "NOT_FOUND", 404);
      }

      if (existing.isPublished) {
        await tx.experienceEntry.update({
          where: { id },
          data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
        });
      } else {
        await tx.experienceEntry.delete({ where: { id } });
      }

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "EXPERIENCE",
        changeType: "DRAFT_SAVED",
        summary: `Removed experience "${existing.role}" from draft.`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_EXPERIENCE_CHANGED",
          resourceType: "ExperienceEntry",
          resourceId: id,
          summary: existing.isPublished
            ? `Marked published experience "${existing.role}" for removal upon publish.`
            : `Deleted draft experience "${existing.role}".`,
          metadata: { deferredUntilPublish: existing.isPublished },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return { deferredUntilPublish: existing.isPublished };
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      { success: true, ...outcome },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
