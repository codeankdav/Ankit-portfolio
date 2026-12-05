import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireProtectedAdminMutation } from "@/lib/auth";
import {
  captureCollectionDraftSnapshotTx,
  handleCmsApiError,
  parseValidatedCmsBody,
} from "@/lib/cms-service";
import { skillCategoryCreateSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const data = await parseValidatedCmsBody(request, skillCategoryCreateSchema, {
      session,
    });

    const created = await db.$transaction(async (tx) => {
      const category = await tx.skillCategory.create({
        data: {
          layerKey: data.layerKey,
          label: data.label,
          shortLabel: data.shortLabel,
          iconKey: data.iconKey,
          accentHex: data.accentHex,
          displayOrder: data.displayOrder,
          isVisibleInDraft: data.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "SKILLS",
        changeType: "DRAFT_SAVED",
        summary: `Added draft skill category "${category.label}".`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SKILL_CHANGED",
          resourceType: "SkillCategory",
          resourceId: category.id,
          summary: `Created draft skill category "${category.label}" (${category.layerKey}).`,
          metadata: { layerKey: category.layerKey, version: category.version },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return category;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      { category: created },
      {
        status: 201,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
