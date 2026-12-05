import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import {
  CmsValidationError,
  MAX_SKILLS_PER_CATEGORY,
  VersionConflictError,
  captureCollectionDraftSnapshotTx,
  handleCmsApiError,
  parseValidatedCmsBody,
} from "@/lib/cms-service";
import { skillItemPatchSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const { id } = await context.params;
    const data = await parseValidatedCmsBody(request, skillItemPatchSchema, {
      session,
      allowSkillNameField: true,
    });
    const { expectedVersion, ...updates } = data;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.skillItem.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Skill item not found.", "NOT_FOUND", 404);
      }

      if (updates.categoryId && updates.categoryId !== existing.categoryId) {
        const destCat = await tx.skillCategory.findUnique({
          where: { id: updates.categoryId },
        });
        if (!destCat || destCat.deletedInDraft) {
          throw new CmsValidationError("Destination skill category not found.", "NOT_FOUND", 404);
        }
        const destCount = await tx.skillItem.count({
          where: { categoryId: updates.categoryId, deletedInDraft: false },
        });
        if (destCount >= MAX_SKILLS_PER_CATEGORY) {
          throw new CmsValidationError(
            `Destination category cannot exceed ${MAX_SKILLS_PER_CATEGORY} items.`,
            "SKILL_CATEGORY_CAPACITY_EXCEEDED",
            400
          );
        }
      }

      const res = await tx.skillItem.updateMany({
        where: { id, version: expectedVersion, deletedInDraft: false },
        data: {
          ...updates,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw new VersionConflictError();
      }

      const row = await tx.skillItem.findUniqueOrThrow({ where: { id } });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Updated draft skill "${row.name}" (v${row.version}).`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillItem",
          resourceId: id,
          summary: `Updated draft skill "${row.name}" to v${row.version}.`,
          metadata: { iconKey: row.iconKey, version: row.version },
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
      { item: updated },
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
      const existing = await tx.skillItem.findUnique({ where: { id } });
      if (!existing || existing.deletedInDraft) {
        throw new CmsValidationError("Skill item not found.", "NOT_FOUND", 404);
      }

      if (existing.isPublished) {
        await tx.skillItem.update({
          where: { id },
          data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
        });
      } else {
        await tx.skillItem.delete({ where: { id } });
      }

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Removed skill "${existing.name}" from draft.`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillItem",
          resourceId: id,
          summary: existing.isPublished
            ? `Marked published skill "${existing.name}" for removal upon next publish.`
            : `Deleted unpublished draft skill "${existing.name}".`,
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
