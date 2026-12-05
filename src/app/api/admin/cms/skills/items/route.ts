import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import {
  CmsValidationError,
  MAX_SKILLS_PER_CATEGORY,
  MAX_TOTAL_SKILLS,
  captureCollectionDraftSnapshotTx,
  handleCmsApiError,
  parseValidatedCmsBody,
} from "@/lib/cms-service";
import { skillItemCreateSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const data = await parseValidatedCmsBody(request, skillItemCreateSchema, {
      session,
      allowSkillNameField: true,
    });

    const created = await db.$transaction(async (tx) => {
      const cat = await tx.skillCategory.findUnique({
        where: { id: data.categoryId },
      });
      if (!cat || cat.deletedInDraft) {
        throw new CmsValidationError("Target skill category not found.", "NOT_FOUND", 404);
      }

      const [catCount, totalCount] = await Promise.all([
        tx.skillItem.count({
          where: { categoryId: data.categoryId, deletedInDraft: false },
        }),
        tx.skillItem.count({
          where: { deletedInDraft: false },
        }),
      ]);

      if (catCount >= MAX_SKILLS_PER_CATEGORY) {
        throw new CmsValidationError(
          `A single 3D arsenal category cannot exceed ${MAX_SKILLS_PER_CATEGORY} items.`,
          "SKILL_CATEGORY_CAPACITY_EXCEEDED",
          400
        );
      }
      if (totalCount >= MAX_TOTAL_SKILLS) {
        throw new CmsValidationError(
          `Technical Arsenal cannot exceed ${MAX_TOTAL_SKILLS} total skills.`,
          "SKILL_TOTAL_CAPACITY_EXCEEDED",
          400
        );
      }

      const item = await tx.skillItem.create({
        data: {
          categoryId: data.categoryId,
          name: data.name,
          iconKey: data.iconKey,
          featured: data.featured,
          displayOrder: data.displayOrder,
          isVisibleInDraft: data.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Added draft skill "${item.name}" (${cat.layerKey}).`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillItem",
          resourceId: item.id,
          summary: `Added draft skill "${item.name}" (${item.iconKey}) under ${cat.layerKey}.`,
          metadata: { iconKey: item.iconKey, featured: item.featured },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return item;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      { item: created },
      {
        status: 201,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
