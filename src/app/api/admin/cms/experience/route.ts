import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireAdmin, requireProtectedAdminMutation } from "@/lib/auth";
import { captureCollectionDraftSnapshotTx, handleCmsApiError, parseValidatedCmsBody } from "@/lib/cms-service";
import { experienceCreateSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const experience = await db.experienceEntry.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });

    return NextResponse.json(
      { experience },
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
    const data = await parseValidatedCmsBody(request, experienceCreateSchema, {
      session,
      allowExperienceRoleField: true,
    });

    const created = await db.$transaction(async (tx) => {
      const entry = await tx.experienceEntry.create({
        data: {
          organization: data.organization,
          role: data.role,
          employmentType: data.employmentType,
          startPeriod: data.startPeriod,
          endPeriod: data.endPeriod,
          isCurrent: data.isCurrent,
          location: data.location,
          description: data.description,
          highlights: data.highlights,
          displayOrder: data.displayOrder,
          isVisibleInDraft: data.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });

      await captureCollectionDraftSnapshotTx(tx, {
        entityType: "EXPERIENCE",
        changeType: "DRAFT_SAVED",
        summary: `Added draft experience "${entry.role}" at ${entry.organization}.`,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_EXPERIENCE_CHANGED",
          resourceType: "ExperienceEntry",
          resourceId: entry.id,
          summary: `Created draft experience "${entry.role}" at ${entry.organization} (${entry.employmentType}).`,
          metadata: { employmentType: entry.employmentType },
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
