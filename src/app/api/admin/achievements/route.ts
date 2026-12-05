import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import {
  handleAdminSecurityError,
  requireAdmin,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { classifyStorageError } from "@/lib/storage";
import {
  achievementCreateSchema,
  isUnauthorizedError,
  normalizeNullableDate,
  normalizeOptionalString,
} from "@/lib/validators";
import { resolveVerifiedAchievementCertificate } from "@/lib/media-cleanup";

export async function GET() {
  try {
    await requireAdmin();

    const achievements = await withDbRetry(() =>
      db.achievement.findMany({
        orderBy: [
          { displayOrder: "asc" },
          { featured: "desc" },
          { issueDate: "desc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      })
    );

    return NextResponse.json(achievements);
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    console.error("Admin achievements GET error:", error);

    return NextResponse.json(
      { error: "Unable to load achievements" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const body = await request.json();
    const parsed = achievementCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid achievement details",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const verifiedCert = await resolveVerifiedAchievementCertificate(
      data.certificateUrl,
      data.category
    );

    const achievement = await db.achievement.create({
      data: {
        title: data.title,
        category: data.category,
        issuingOrganization: normalizeOptionalString(data.issuingOrganization) ?? null,
        issueDate: normalizeNullableDate(data.issueDate) ?? null,
        credentialId: normalizeOptionalString(data.credentialId) ?? null,
        verificationUrl: normalizeOptionalString(data.verificationUrl) ?? null,
        certificateUrl: verifiedCert.certificateUrl,
        certificateMime: verifiedCert.certificateMime,
        description: normalizeOptionalString(data.description) ?? null,
        featured: data.featured,
        published: data.published,
        displayOrder: data.displayOrder,
      },
    });

    await recordAuditEvent({
      adminId: session.adminId,
      action: "ACHIEVEMENT_CREATED",
      resourceType: "Achievement",
      resourceId: achievement.id,
      summary: `Created achievement "${achievement.title}" (${achievement.category}, published=${achievement.published}).`,
      metadata: { category: achievement.category, published: achievement.published },
      request,
    });

    return NextResponse.json(achievement, { status: 201 });
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    const storageClassified = classifyStorageError(error);
    if (storageClassified.code !== "STORAGE_INTERNAL_ERROR") {
      return NextResponse.json(
        { error: storageClassified.message, code: storageClassified.code },
        { status: storageClassified.status }
      );
    }

    console.error("Admin achievements POST error:", error);

    return NextResponse.json(
      { error: "Unable to create achievement" },
      { status: 500 }
    );
  }
}
