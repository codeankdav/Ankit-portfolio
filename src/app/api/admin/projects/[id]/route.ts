import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  handleAdminSecurityError,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { isPrismaError } from "@/lib/prisma-errors";
import { classifyStorageError } from "@/lib/storage";
import { projectUpdateSchema } from "@/lib/validators";
import {
  deleteUnusedProjectAssets,
  resolveVerifiedProjectGallery,
  resolveVerifiedProjectMedia,
} from "@/lib/media-cleanup";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;
    const body = await request.json();
    const parsed = projectUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid project data" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const existing = await db.project.findUnique({
      where: { id },
      select: { image: true, screenshots: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    const nextImage =
      data.image !== undefined
        ? await resolveVerifiedProjectMedia(data.image)
        : undefined;

    const nextScreenshots =
      data.screenshots !== undefined
        ? await resolveVerifiedProjectGallery(data.screenshots)
        : undefined;

    const project = await db.project.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.slug !== undefined && { slug: data.slug }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.technologies !== undefined && { technologies: data.technologies }),
        ...(nextImage !== undefined && { image: nextImage }),
        ...(nextScreenshots !== undefined && { screenshots: nextScreenshots }),
        ...(data.githubUrl !== undefined && {
          githubUrl: data.githubUrl || null,
        }),
        ...(data.liveUrl !== undefined && {
          liveUrl: data.liveUrl || null,
        }),
        ...(data.featured !== undefined && { featured: data.featured }),
        ...(data.published !== undefined && { published: data.published }),
        ...(data.displayOrder !== undefined && { displayOrder: data.displayOrder }),
      },
    });

    const removedCandidates: (string | null | undefined)[] = [];
    if (nextImage !== undefined && existing.image && existing.image !== nextImage) {
      removedCandidates.push(existing.image);
    }
    if (nextScreenshots !== undefined) {
      const nextSet = new Set(nextScreenshots);
      for (const oldShot of existing.screenshots) {
        if (!nextSet.has(oldShot)) {
          removedCandidates.push(oldShot);
        }
      }
    }

    if (removedCandidates.length > 0) {
      await deleteUnusedProjectAssets(removedCandidates);
    }

    await recordAuditEvent({
      adminId: session.adminId,
      action: "PROJECT_UPDATED",
      resourceType: "Project",
      resourceId: project.id,
      summary: `Updated project "${project.title}" (published=${project.published}).`,
      metadata: { published: project.published, featured: project.featured },
      request,
    });

    return NextResponse.json(project);
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    if (isPrismaError(error, "P2002")) {
      return NextResponse.json(
        { error: "This project slug already exists." },
        { status: 409 }
      );
    }

    const storageClassified = classifyStorageError(error);
    if (storageClassified.code !== "STORAGE_INTERNAL_ERROR") {
      return NextResponse.json(
        { error: storageClassified.message, code: storageClassified.code },
        { status: storageClassified.status }
      );
    }

    console.error("Project PATCH error:", error);

    return NextResponse.json(
      { error: "Unable to update project" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;
    const existing = await db.project.findUnique({
      where: { id },
      select: { title: true, image: true, screenshots: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    await db.project.delete({
      where: { id },
    });

    await deleteUnusedProjectAssets([
      existing.image,
      ...(existing.screenshots || []),
    ]);

    await recordAuditEvent({
      adminId: session.adminId,
      action: "PROJECT_DELETED",
      resourceType: "Project",
      resourceId: id,
      summary: `Deleted project "${existing.title}".`,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    console.error("Project DELETE error:", error);

    return NextResponse.json(
      { error: "Unable to delete project" },
      { status: 500 }
    );
  }
}
