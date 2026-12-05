import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getCollectionVersionSumsTx, handleCmsApiError } from "@/lib/cms-service";
import { db } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();

    const sp = request.nextUrl.searchParams;
    const entityType = sp.get("entityType")?.trim() || "";
    const entityId = sp.get("entityId")?.trim() || "";
    const rawPage = Number.parseInt(sp.get("page") || "1", 10);
    const rawLimit = Number.parseInt(sp.get("limit") || "25", 10);

    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 25;

    const where = {
      ...(entityType && entityType !== "ALL" ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
    };

    const [total, revisions, profileRow, settingsRow, collectionSums] =
      await Promise.all([
        db.portfolioRevision.count({ where }),
        db.portfolioRevision.findMany({
          where,
          orderBy: [{ createdAt: "desc" }],
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true,
            entityType: true,
            entityId: true,
            revisionNumber: true,
            changeType: true,
            summary: true,
            snapshotJson: true,
            createdAt: true,
          },
        }),
        db.portfolioProfile.findUnique({
          where: { id: "primary" },
          select: { draftVersion: true },
        }),
        db.siteSettings.findUnique({
          where: { id: "primary" },
          select: { draftVersion: true },
        }),
        getCollectionVersionSumsTx(db),
      ]);

    return NextResponse.json(
      {
        revisions,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        currentDraftVersions: {
          profileDraftVersion: profileRow?.draftVersion ?? 0,
          settingsDraftVersion: settingsRow?.draftVersion ?? 0,
          ...collectionSums,
          fullSnapshotVersionSum:
            collectionSums.skillsVersionSum +
            collectionSums.educationVersionSum +
            collectionSums.experienceVersionSum,
        },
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
