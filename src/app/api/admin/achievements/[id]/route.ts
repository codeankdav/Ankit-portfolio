import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { isPrismaError } from "@/lib/prisma-errors";
import { classifyStorageError } from "@/lib/storage";
import {
  achievementUpdateSchema,
  normalizeNullableDate,
  normalizeOptionalString,
} from "@/lib/validators";
import {
  deleteUnusedAchievementAssets,
  resolveVerifiedAchievementCertificate,
} from "@/lib/media-cleanup";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;
    const body = await request.json();
    const parsed = achievementUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid achievement data" },
        { status: 400 }
      );
    }

    const existing = await db.achievement.findUnique({
      where: { id },
      select: { category: true, certificateUrl: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Achievement not found" },
        { status: 404 }
      );
    }

    const data = parsed.data;
    const effectiveCategory = data.category ?? existing.category;
    const targetCertificateRef =
      data.certificateUrl !== undefined
        ? data.certificateUrl
        : data.category !== undefined && data.category !== existing.category
          ? existing.certificateUrl
          : undefined;

    const verifiedCert =
      targetCertificateRef !== undefined
        ? await resolveVerifiedAchievementCertificate(
            targetCertificateRef,
            effectiveCategory
          )
        : undefined;

    const achievement = await db.achievement.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.issuingOrganization !== undefined && {
          issuingOrganization: normalizeOptionalString(data.issuingOrganization) ?? null,
        }),
        ...(data.issueDate !== undefined && {
          issueDate: normalizeNullableDate(data.issueDate) ?? null,
        }),
        ...(data.credentialId !== undefined && {
          credentialId: normalizeOptionalString(data.credentialId) ?? null,
        }),
        ...(data.verificationUrl !== undefined && {
          verificationUrl: normalizeOptionalString(data.verificationUrl) ?? null,
        }),
        ...(verifiedCert !== undefined && {
          certificateUrl: verifiedCert.certificateUrl,
          certificateMime: verifiedCert.certificateMime,
        }),
        ...(data.description !== undefined && {
          description: normalizeOptionalString(data.description) ?? null,
        }),
        ...(data.featured !== undefined && { featured: data.featured }),
        ...(data.published !== undefined && { published: data.published }),
        ...(data.displayOrder !== undefined && { displayOrder: data.displayOrder }),
      },
    });

    if (
      verifiedCert !== undefined &&
      existing.certificateUrl &&
      existing.certificateUrl !== verifiedCert.certificateUrl
    ) {
      await deleteUnusedAchievementAssets([existing.certificateUrl]);
    }

    await recordAuditEvent({
      adminId: session.adminId,
      action: "ACHIEVEMENT_UPDATED",
      resourceType: "Achievement",
      resourceId: achievement.id,
      summary: `Updated achievement "${achievement.title}" (${achievement.category}, published=${achievement.published}).`,
      metadata: { category: achievement.category, published: achievement.published },
      request,
    });

    return NextResponse.json(achievement);
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Achievement not found" },
        { status: 404 }
      );
    }

    const storageClassified = classifyStorageError(error);
    if (storageClassified.code !== "STORAGE_INTERNAL_ERROR") {
      return NextResponse.json(
        { error: storageClassified.message, code: storageClassified.code },
        { status: storageClassified.status }
      );
    }

    console.error("Achievement PATCH error:", error);

    return NextResponse.json(
      { error: "Unable to update achievement" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;
    const existing = await db.achievement.findUnique({
      where: { id },
      select: { title: true, certificateUrl: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Achievement not found" },
        { status: 404 }
      );
    }

    await db.achievement.delete({
      where: { id },
    });

    if (existing.certificateUrl) {
      await deleteUnusedAchievementAssets([existing.certificateUrl]);
    }

    await recordAuditEvent({
      adminId: session.adminId,
      action: "ACHIEVEMENT_DELETED",
      resourceType: "Achievement",
      resourceId: id,
      summary: `Deleted achievement "${existing.title}".`,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Achievement deleted successfully",
    });
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Achievement not found" },
        { status: 404 }
      );
    }

    console.error("Achievement DELETE error:", error);

    return NextResponse.json(
      { error: "Unable to delete achievement" },
      { status: 500 }
    );
  }
}
