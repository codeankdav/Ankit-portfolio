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
import { skillCategoryPatchSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;
    const data = await parseValidatedCmsBody(request, skillCategoryPatchSchema, {
      session,
    });
    const { expectedVersion, ...updates } = data;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.skillCategory.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Skill category not found.", "NOT_FOUND", 404);
      }

      const res = await tx.skillCategory.updateMany({
        where: { id, version: expectedVersion, deletedInDraft: false },
        data: {
          ...updates,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw new VersionConflictError();
      }

      const row = await tx.skillCategory.findUniqueOrThrow({ where: { id } });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Updated draft skill category "${row.label}" (v${row.version}).`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillCategory",
          resourceId: id,
          summary: `Updated draft skill category "${row.label}" to v${row.version}.`,
          metadata: { layerKey: row.layerKey, version: row.version },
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
      { category: updated },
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
      const existing = await tx.skillCategory.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Skill category not found.", "NOT_FOUND", 404);
      }

      if (existing.isPublished) {
        await tx.skillCategory.update({
          where: { id },
          data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
        });
        await tx.skillItem.updateMany({
          where: { categoryId: id, deletedInDraft: false },
          data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
        });
      } else {
        await tx.skillCategory.delete({ where: { id } });
      }

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Removed skill category "${existing.label}" from draft.`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillCategory",
          resourceId: id,
          summary: existing.isPublished
            ? `Marked published skill category "${existing.label}" for removal upon next publish.`
            : `Deleted unpublished draft skill category "${existing.label}".`,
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
