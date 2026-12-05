import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireAdmin, requireProtectedAdminMutation } from "@/lib/auth";
import { captureCollectionDraftSnapshotTx, handleCmsApiError, parseValidatedCmsBody } from "@/lib/cms-service";
import { educationCreateSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const education = await db.education.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });

    return NextResponse.json(
      { education },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const data = await parseValidatedCmsBody(request, educationCreateSchema, {
      session,
    });

    const created = await db.$transaction(async (tx) => {
      const entry = await tx.education.create({
        data: {
          institution: data.institution,
          degree: data.degree,
          fieldOfStudy: data.fieldOfStudy,
          period: data.period,
          isCurrent: data.isCurrent,
          description: data.description,
          focusAreas: data.focusAreas,
          displayOrder: data.displayOrder,
          isVisibleInDraft: data.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "EDUCATION",
        changeType: "DRAFT_SAVED",
        summary: `Added draft education entry "${entry.degree}".`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_EDUCATION_CHANGED",
          resourceType: "Education",
          resourceId: entry.id,
          summary: `Created draft education entry "${entry.degree}" at ${entry.institution}.`,
          metadata: { period: entry.period },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return entry;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      { entry: created },
      {
        status: 201,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
